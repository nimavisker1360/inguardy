import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { historicalFrameMs } from "@/lib/historical-csv";
import { day, iso, referenceId, symbols, type Entry, type Frame } from "@/lib/market-history";
import type { Settings } from "@/lib/ai-backtest/rules";
import { readProvider } from "@/server/market-intelligence/provider-transport";
import { aggregate, quality, pages, type Window } from "./history-quality";
import { authorize } from "./policy";
import type { Candle } from "./market-data-service";
export type Progress = (stage: string) => Promise<void>;
export type Capabilities = {
  private: boolean;
  download: boolean;
  coverage: boolean;
  storage: boolean;
  charts: boolean;
  rawExport: boolean;
};
export interface HistoricalProvider {
  getHistoricalCandles(w: Window, active: Progress): Promise<Candle[]>;
  getLatestCandle?(w: Window): Promise<Candle | null>;
  getAvailableSymbols?(): string[];
  getSymbolSpecifications?(): Settings["instrument"];
  getAvailableTimeframes?(): readonly Frame[];
  getHistoricalCoverage?(frame: Frame): Promise<{ first: Date | null; last: Date | null }>;
  getTradingSessions?(): Settings["customMarketHours"][];
  getDataQuality?(bars: Candle[], w: Window): ReturnType<typeof quality>;
  getProviderStatus?(): Promise<string>;
  getCapabilities(): Capabilities;
}
type Access = Awaited<ReturnType<typeof authorize>>;
const intervals = { M1: "1min", M5: "5min", M15: "15min", M30: "30min", H1: "1h", H4: "4h", D1: "1day", W1: "1week" };
const stamp = (n: number) => iso(n).slice(0, 19).replace("T", " ");
const numeric = z
  .string()
  .regex(/^\d+(\.\d+)?$/)
  .transform(Number);
const response = z.object({
  meta: z.object({ symbol: z.string(), interval: z.string() }),
  values: z
    .array(
      z.object({
        datetime: z.string(),
        open: numeric,
        high: numeric,
        low: numeric,
        close: numeric,
        volume: numeric.nullish(),
      }),
    )
    .max(5000),
});
export function normalize(raw: unknown, e: Entry, w: Window) {
  const r = response.parse(raw);
  if (r.meta.symbol !== symbols[e.symbol] || r.meta.interval !== intervals[w.frame])
    throw Error("Inconsistent provider instrument or interval.");
  const bars = r.values.map(({ datetime, volume, ...prices }) => {
    const time = iso(Date.parse(datetime.replace(" ", "T") + "Z"));
    if (stamp(Date.parse(time)) !== datetime) throw Error("Invalid UTC time.");
    return { ...prices, time, ...(volume != null ? { volume } : {}) };
  });
  quality(bars, w, e);
  return bars;
}
class Feed {
  constructor(readonly access: Access) {}
  get e() {
    return this.access.e;
  }
  getAvailableSymbols() {
    return [this.e.symbol];
  }
  getAvailableTimeframes() {
    return this.e.frames;
  }
  getSymbolSpecifications() {
    return this.e.profile.instrument;
  }
  getTradingSessions() {
    return [this.e.profile.customMarketHours, ...(this.e.profile.extraHours ?? [])];
  }
  getDataQuality(bars: Candle[], w: Window) {
    return quality(bars, w, this.e);
  }
  getCapabilities() {
    const r = this.access.c[this.e.provider];
    return {
      private: false,
      download: this.e.provider === "twelve",
      coverage: true,
      storage: r.storage,
      charts: r.charts && r.redistribution,
      rawExport: r.rawExport && r.redistribution,
    };
  }
}
export class InternalHistoricalDataProvider extends Feed implements HistoricalProvider {
  base(frame: Frame) {
    return this.e.symbol === "BTCUSD" || frame === "M1" ? "M1" : "M5";
  }
  where(frame: Frame) {
    return { dataset: referenceId(this.e.symbol), symbol: this.e.symbol, timeframe: this.base(frame) };
  }
  async getHistoricalCoverage(frame: Frame) {
    const row = await prisma.replayReferenceCandle.aggregate({
      where: this.where(frame),
      _min: { time: true },
      _max: { time: true },
    });
    return { first: row._min.time, last: row._max.time };
  }
  async getProviderStatus() {
    return (await this.getHistoricalCoverage("M5")).first ? "Archive installed" : "Unavailable";
  }
  async getLatestCandle(w: Window) {
    return (await this.getHistoricalCandles(w)).at(-1) ?? null;
  }
  async getHistoricalCandles(w: Window) {
    const frame = this.base(w.frame);
    const rows = await prisma.replayReferenceCandle.findMany({
      where: { ...this.where(frame), time: { gte: new Date(w.start), lt: new Date(w.end) } },
      orderBy: { time: "asc" },
      select: { time: true, open: true, high: true, low: true, close: true, volume: true },
    });
    const bars = rows.map(({ time, volume, ...b }) => ({
      ...b,
      time: time.toISOString(),
      ...(volume !== null ? { volume } : {}),
    }));
    quality(bars, { ...w, frame }, this.e);
    return aggregate(bars, frame, w.frame, this.e);
  }
}
const inFlight = new Map<string, Promise<Candle[]>>();
export class TwelveDataProvider extends Feed implements HistoricalProvider {
  async getProviderStatus() {
    const { providerReport } = await import("@/server/market-intelligence/provider-transport");
    const r = await providerReport();
    return r.retryAt ? "Provider Limit Reached" : r.lastSuccess ? "Last request succeeded" : "Unchecked";
  }
  async getHistoricalCoverage(frame: Frame) {
    const row = await prisma.historicalCandle.aggregate({
      where: this.where(frame),
      _min: { timestamp: true },
      _max: { timestamp: true },
    });
    return { first: row._min.timestamp, last: row._max.timestamp };
  }
  async getLatestCandle(w: Window) {
    return (await this.cached(w)).at(-1) ?? null;
  }
  where(frame: Frame) {
    return {
      providerId: "twelve",
      instrumentId: this.e.symbol,
      timeframe: frame,
      dataVersion: this.access.version,
      isComplete: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    };
  }
  async cached(w: Window, db: Prisma.TransactionClient = prisma) {
    if (!this.access.c.twelve.storage && (!this.access.c.twelve.temporary || !this.access.c.twelve.ttl)) return [];
    const rows = await db.historicalCandle.findMany({
      where: { ...this.where(w.frame), timestamp: { gte: new Date(w.start), lt: new Date(w.end) } },
      orderBy: { timestamp: "asc" },
    });
    return rows.map((r) => ({
      time: r.timestamp.toISOString(),
      open: +r.open,
      high: +r.high,
      low: +r.low,
      close: +r.close,
      ...(r.volume != null ? { volume: +r.volume } : {}),
    }));
  }
  async download(w: Window, active: Progress) {
    for (let attempt = 0; ; attempt++) {
      await active("downloading");
      const res = await readProvider(
        "backtesting",
        "time_series",
        {
          symbol: symbols[this.e.symbol],
          interval: intervals[w.frame],
          start_date: stamp(w.start),
          end_date: stamp(w.end - 1000),
          timezone: "UTC",
          order: "asc",
          outputsize: "5000",
        },
        (raw) => normalize(raw, this.e, w),
        0,
      );
      if (res.data) return res.data;
      if (res.issue !== "unavailable" || attempt >= 2)
        throw Error(
          ["quota", "budget"].includes(res.issue)
            ? "Provider Limit Reached. Retry after the quota resets."
            : "Twelve Data · " + res.issue,
        );
      await active("retrying");
      await sleep(15500 * 2 ** attempt);
    }
  }
  async store(tx: Prisma.TransactionClient, w: Window, bars: Candle[]) {
    const r = this.access.c.twelve;
    if ((!r.storage && (!r.temporary || !r.ttl)) || !bars.length) return;
    const expires = r.storage
      ? r.retentionDays
        ? new Date(Date.now() + day * r.retentionDays)
        : null
      : new Date(Date.now() + 1000 * r.ttl);
    for (let i = 0; i < bars.length; i += 500) {
      const values = bars
        .slice(i, i + 500)
        .map(
          (b) =>
            Prisma.sql`(gen_random_uuid()::text,'twelve',${this.e.symbol},${w.frame},${new Date(b.time)},${b.open},${b.high},${b.low},${b.close},${b.volume ?? null}::numeric,${this.e.profile.priceBasis},true,${symbols[this.e.symbol]},${this.access.version},${expires},NOW())`,
        );
      await tx.$executeRaw`INSERT INTO "HistoricalCandle" (id,"providerId","instrumentId",timeframe,timestamp,open,high,low,close,volume,"priceBasis","isComplete",source,"dataVersion","expiresAt","updatedAt") VALUES ${Prisma.join(values)}
 ON CONFLICT ("providerId","instrumentId",timeframe,timestamp) DO UPDATE SET open=EXCLUDED.open,high=EXCLUDED.high,low=EXCLUDED.low,close=EXCLUDED.close,volume=EXCLUDED.volume,"priceBasis"=EXCLUDED."priceBasis","isComplete"=true,"dataVersion"=EXCLUDED."dataVersion","expiresAt"=EXCLUDED."expiresAt","updatedAt"=NOW()`;
    }
  }
  async getHistoricalCandles(w: Window, active: Progress) {
    const key = [this.access.version, this.e.symbol, w.frame, w.start, w.end].join("/");
    const pending = inFlight.get(key);
    if (pending) return pending;
    const read = this.load(w, active);
    inFlight.set(key, read);
    try {
      return await read;
    } finally {
      inFlight.delete(key);
    }
  }
  private async load(w: Window, active: Progress) {
    const all: Candle[] = [];
    for (const page of pages(w)) {
      await active("connecting");
      const original = await this.cached(page);
      if (!quality(original, page, this.e).missing) {
        all.push(...original);
        continue;
      }
      // Serialize overlapping repairs across worker processes. Each waiter re-reads after commit.
      const rows = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"ohlc:" + this.e.symbol + w.frame},0))`;
          const local: Candle[] = await this.cached(page, tx);
          // Reuse lower closed bars on the same licensed feed when the entire slot is available.
          if (!local.length && page.frame !== "M1") {
            for (const frame of ["M5", "M1"] as const) {
              if (
                !this.e.frames.includes(frame) ||
                historicalFrameMs[frame] >= historicalFrameMs[page.frame] ||
                (page.end - page.start) / historicalFrameMs[frame] > 32000
              )
                continue;
              const lower = await this.cached({ ...page, frame }, tx);
              if (lower.length && !quality(lower, { ...page, frame }, this.e).missing) {
                const grouped = aggregate(lower, frame, page.frame, this.e);
                if (!quality(grouped, page, this.e).missing) {
                  local.push(...grouped);
                  break;
                }
              }
            }
          }
          for (const gap of quality(local, page, this.e).gaps) {
            const piece = { ...page, ...gap };
            const fresh = await this.download(piece, active);
            await active("validating");
            await this.store(tx, piece, fresh);
            local.push(...fresh);
          }
          return local.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
        },
        { timeout: 85000, maxWait: 10000 },
      );
      all.push(...rows);
    }
    return all;
  }
}
