import { prisma } from "@/lib/prisma";
import type { MarketDataSyncJob } from "@prisma/client";
import { historicalFrameMs } from "@/lib/historical-csv";
import { dateOf, day, mappedSymbols, selectOffer, type Config, type Entry, type Frame } from "@/lib/market-history";
import type { Settings } from "@/lib/ai-backtest/rules";
import { checkLicense, marketConfig, revision } from "./policy";
import { MarketDataService } from "./history-service";
import { providerReport } from "@/server/market-intelligence/provider-transport";
import { calendarFor } from "@/lib/market-calendar";

type Purpose = "download" | "repair" | "update" | "validate";
export async function enqueue(e: Entry, frame: Frame, start: number, end: number, purpose: Purpose, auto = false) {
  if (
    !e.frames.some((f) => f === frame) ||
    !(start < end) ||
    end > Date.now() ||
    (end - start) / historicalFrameMs[frame] > 32000
  )
    throw Error("Invalid history range.");
  const key = {
    provider: e.provider,
    symbol: e.symbol,
    timeframe: frame,
    start: new Date(start),
    end: new Date(end),
    purpose,
  };
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(key)},0))`;
    const existing = await tx.marketDataSyncJob.findFirst({ where: { ...key, status: { in: ["queued", "running"] } } });
    return (
      existing ??
      (await tx.marketDataSyncJob.create({
        data: { ...key, priority: (auto ? 0 : 10) + Math.max(0, 4 - mappedSymbols.indexOf(e.symbol)) },
      }))
    );
  });
}
export function syncSettings(c: Config, e: Entry, frame: Frame) {
  return selectOffer(
    { initialCapital: 10000 } as Settings,
    {
      ...e,
      version: revision(e, c),
      limits: {},
      description: "",
      credit: c[e.provider].credit,
      first: "1970-01-01",
      last: dateOf(Date.now() - day),
    },
    frame,
  );
}
let nextMaintenance = 0;
export async function maintainHistory() {
  if (Date.now() < nextMaintenance) return;
  nextMaintenance = Date.now() + 30000;
  await prisma.historicalCandle.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  const c = await marketConfig();
  const auto = c.entries.filter((e) => e.provider === "twelve" && e.autoMinutes && e.frames.length);
  if (!auto.length || (!c.twelve.storage && !(c.twelve.temporary && c.twelve.ttl))) return;
  try {
    await checkLicense(c, "twelve");
  } catch {
    return;
  }
  const report = await providerReport();
  if (report.retryAt || report.totalToday >= report.limits.day || report.minuteLeft === 0) return;
  for (const e of auto)
    for (const frame of e.frames) {
      const step = historicalFrameMs[frame],
        end = Math.floor(Date.now() / step) * step;
      if (!calendarFor({ ...e.profile, timeframe: frame })(end - step)) continue;
      const key = { provider: e.provider, symbol: e.symbol, timeframe: frame };
      const latest = await prisma.marketDataSyncJob.findFirst({
        where: { ...key, purpose: "update" },
        orderBy: { createdAt: "desc" },
      });
      if (
        latest &&
        (["running", "queued"].includes(latest.status) ||
          +latest.createdAt > Date.now() - 60000 * e.autoMinutes ||
          +latest.end >= end)
      )
        continue;
      const start = Math.max(
        end - step * 5000,
        latest?.status === "completed"
          ? +latest.end - step
          : end - Math.max(step, Math.ceil((e.autoMinutes * 60000) / step) * step),
      );
      await enqueue(e, frame, start, end, "update", true);
    }
}
export async function processNextSync() {
  await maintainHistory();
  await prisma.$executeRaw`UPDATE "MarketDataSyncJob" SET status=CASE WHEN attempt<4 THEN 'queued' ELSE 'failed' END,error='Worker interrupted',"updatedAt"=NOW() WHERE status='running' AND "leaseUntil"<NOW()`;
  const [job] = await prisma.$queryRaw<MarketDataSyncJob[]>`
 WITH task AS (SELECT id FROM "MarketDataSyncJob" WHERE status='queued' AND "nextRun"<=NOW() ORDER BY priority DESC,"createdAt",id FOR UPDATE SKIP LOCKED LIMIT 1)
 UPDATE "MarketDataSyncJob" j SET status='running',attempt=attempt+1,"leaseUntil"=NOW()+INTERVAL '110 seconds',"updatedAt"=NOW() FROM task WHERE j.id=task.id RETURNING j.*`;
  if (!job) return false;
  const where = { id: job.id, attempt: job.attempt, status: "running" };
  const heartbeat = async () => {
    const changed = await prisma.marketDataSyncJob.updateMany({
      where,
      data: { leaseUntil: new Date(Date.now() + 110000) },
    });
    if (!changed.count) throw Error("Cancelled");
  };
  try {
    const c = await marketConfig(),
      e = c.entries.find((x) => x.symbol === job.symbol && x.provider === job.provider);
    if (!e) throw Error("Unknown provider");
    const frame = job.timeframe as Frame;
    const service = await MarketDataService.shared(syncSettings(c, e, frame));
    const validate = job.purpose === "validate";
    if (!validate && !service.rights.storage && !(service.rights.temporary && service.rights.ttl))
      throw Error("History caching is disabled.");
    const result = await service.read({ start: +job.start, end: +job.end, frame }, heartbeat, validate);
    if (validate) {
      const key = { provider: job.provider, symbol: job.symbol, timeframe: frame, start: job.start, end: job.end };
      const values = { quality: result.state, count: result.count, missing: result.missing };
      await prisma.historicalDataCoverage.upsert({
        where: { provider_symbol_timeframe_start_end: key },
        create: { ...key, ...values },
        update: values,
      });
    }
    if (result.missing || !result.count) throw Error("Insufficient data. Missing bars · " + result.missing);
    await prisma.marketDataSyncJob.updateMany({ where, data: { status: "completed", leaseUntil: null, error: null } });
  } catch (error) {
    const message =
      error instanceof Error && !error.name.includes("Prisma")
        ? error.message.slice(0, 300)
        : "Database operation failed.";
    const retry = job.attempt < 4 && /unavailable|Provider Limit|Database operation/.test(message);
    await prisma.marketDataSyncJob.updateMany({
      where,
      data: {
        status: retry ? "queued" : "failed",
        leaseUntil: null,
        error: message,
        nextRun: new Date(Date.now() + 60000 * 2 ** (job.attempt - 1)),
      },
    });
  }
  return true;
}
