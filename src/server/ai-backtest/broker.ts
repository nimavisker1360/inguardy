import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { candleSchema, hoursSchema, instrumentSchema, type Rules } from "@/lib/ai-backtest/rules";
import { historicalFrameMs } from "@/lib/historical-csv";
import { Mt5BridgeError, readHistoryBridge } from "@/server/mt5-direct/python-bridge";
import type { Candle } from "@/server/market/market-data-service";

const optional = z.number().nullable();
const probeSchema = z.object({
  symbols: z.array(z.string().max(48)).max(50000),
  clock: z.string().max(80),
  first: z.iso.datetime().nullable().optional(),
  last: z.iso.datetime().nullable().optional(),
  serverTick: z.iso.datetime().nullable().optional(),
  spec: z
    .object({
      contractSize: optional,
      tickSize: optional,
      pointSize: optional,
      volumeMin: optional,
      volumeMax: optional,
      volumeStep: optional,
      tickValue: optional,
      digits: optional,
      calcMode: optional,
      chartMode: optional,
      leverage: optional,
      marginCurrency: z.string().nullable(),
      profitCurrency: z.string(),
      quoteCurrency: z.string(),
      accountCurrency: z.string(),
      baseCurrency: z.string().nullable(),
      spreadPoints: optional,
      swapLong: optional,
      swapShort: optional,
      swapMode: optional,
      tripleDay: optional,
      sessions: z.array(hoursSchema).min(1).max(21).nullable(),
    })
    .nullable(),
});

export type Preview = z.infer<typeof probeSchema> & {
  broker: string;
  commission: number | null;
  problem: string | null;
};
export function brokerProblem(error: unknown) {
  if (!(error instanceof Mt5BridgeError))
    return "MT5 history is unavailable. Check the bridge and symbol configuration.";
  switch (error.code) {
    case "MT5_TERMINAL_CLOSED":
    case "MT5_ACCOUNT_NOT_ACTIVE":
      return "Open MT5 and sign in to this account on the bridge computer.";
    case "MT5_TERMINAL_BUSY":
      return "MT5 is busy. Retry shortly.";
    case "MT5_CLOCK":
      return "Check broker time mapping. Ambiguous timestamps require UTC history.";
    case "MT5_SYMBOL_UNAVAILABLE":
      return "Choose the exact symbol in Market Watch.";
    case "INVALID_INPUT":
      return "Update the MT5 bridge to history version 2.";
    case "MT5_CANDLE_HISTORY_FAILED":
      return "MT5 could not load this period. Check history retention and Max bars in chart.";
    default:
      return "MT5 history could not be verified. Check the authenticated bridge or use CSV.";
  }
}

export async function inspectBroker(
  userId: string,
  accountId: string,
  symbol: string,
  timeframe: Rules["timeframe"],
  start: string,
) {
  const connection = await prisma.mt5DirectConnection.findFirst({
    where: {
      userId,
      accountId,
      enabled: true,
      platform: "MT5",
      credentialEncrypted: { not: null },
      account: { userId },
    },
    select: { id: true, login: true, server: true, account: { select: { broker: true } } },
  });
  if (!connection) throw new Error("Select your active MT5 account.");
  const result = probeSchema.parse(
    await readHistoryBridge(connection, { symbol, timeframe, start: start + "T00:00:00Z" }),
  );
  const spec = result.spec;
  const quote = spec?.profitCurrency;
  const fx = /^(USD|EUR|GBP|CHF|JPY|AUD|CAD|NZD)$/;
  const instrument =
    spec &&
    instrumentSchema.safeParse({
      contractSize: spec.contractSize,
      tickSize: spec.tickSize,
      pointSize: spec.pointSize,
      quoteCurrency: quote,
      pipSize: fx.test(spec.baseCurrency ?? "") && fx.test(quote ?? "") ? (quote === "JPY" ? 0.01 : 0.0001) : null,
      volumeMin: spec.volumeMin,
      volumeMax: spec.volumeMax,
      volumeStep: spec.volumeStep,
    });
  const deals = await prisma.mt5BrokerDeal.findMany({
    where: { accountId, connectionId: connection.id, symbol, volume: { gt: 0 }, dealType: { in: [0, 1] } },
    orderBy: { executedAt: "desc" },
    take: 100,
    select: { commission: true, volume: true, fee: true, entryType: true },
  });
  const rates = deals.map((d) => -(Number(d.commission) + Number(d.fee)) / Number(d.volume));
  const commission =
    rates.length >= 6 &&
    deals.some((d) => d.entryType === 0) &&
    deals.some((d) => d.entryType === 1) &&
    Math.min(...rates) > 0 &&
    Math.max(...rates) / Math.min(...rates) <= 1.02
      ? Number((rates.reduce((a, b) => a + b) / rates.length).toFixed(6))
      : null;
  const problem = !spec
    ? "Choose the exact broker symbol."
    : !instrument?.success
      ? "Incomplete contract or lot specifications. Use CSV with manual specifications."
      : spec.chartMode !== 0 || ![0, 2, 3, 4, 5, 32, 38].includes(spec.calcMode ?? -1)
        ? "Unsupported contract or non-bid chart. Linear bid-priced contracts only."
        : null;
  const preview: Preview = { ...result, broker: connection.account.broker || connection.server, commission, problem };
  return { connection, instrument: instrument?.success ? instrument.data : null, preview };
}

type Broker = Awaited<ReturnType<typeof inspectBroker>>;
export async function collectBars(
  broker: Broker,
  rules: Rules,
  start: number,
  end: number,
  active: (stage: string) => Promise<void>,
) {
  const { connection, preview } = broker;
  const span = historicalFrameMs[rules.timeframe];
  const width = 1536 * span;
  const first = Math.floor(start / width) * width;
  const total = Math.ceil((end - first) / width);
  const raw: Candle[] = [];
  const iso = (time: number) => new Date(time).toISOString();
  await prisma.aiHistoryChunk.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  for (let from = first, index = 1; from < end; from += width, index++) {
    const to = Math.min(end, from + width);
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          2,
          connection.id,
          connection.login,
          connection.server,
          preview.broker,
          preview.clock,
          rules.symbol,
          rules.timeframe,
          from,
          to,
        ]),
      )
      .digest("hex");
    await active("downloading " + index + "/" + total);
    const row = await prisma.aiHistoryChunk.findFirst({
      where: {
        key,
        accountId: rules.dataSource.kind === "mt5" ? rules.dataSource.accountId : "",
        expiresAt: { gt: new Date() },
      },
    });
    let data: unknown = row?.bars;
    if (!row) {
      for (let retry = 0; ; retry++) {
        try {
          const response = await readHistoryBridge(connection, {
            symbol: rules.symbol,
            timeframe: rules.timeframe,
            from: iso(from),
            to: iso(to),
          });
          if (response.clock !== preview.clock) throw new Error("MT5 clock changed during the download.");
          data = response.candles;
          break;
        } catch (error) {
          if (
            !(error instanceof Mt5BridgeError) ||
            retry >= 2 ||
            !["MT5_TIMEOUT", "MT5_TERMINAL_BUSY", "MT5_CANDLE_HISTORY_FAILED", "MT5_BRIDGE_UNAVAILABLE"].includes(
              error.code,
            )
          )
            throw error;
          await pause(600 * (retry + 1));
          await active("retrying " + index + "/" + total);
        }
      }
    }
    const bars = z.array(candleSchema).max(2048).parse(data);
    const times = bars.map((bar) => Date.parse(bar.time));
    if (times.some((t, i) => t < from || t >= to || (i > 0 && t <= times[i - 1])))
      throw new Error("Invalid MT5 candle sequence.");
    if (!row && bars.length && rules.dataSource.kind === "mt5") {
      const record = { bars, expiresAt: new Date(Date.now() + 6 * 3600000) };
      await prisma.aiHistoryChunk.upsert({
        where: { key },
        create: { key, accountId: rules.dataSource.accountId, start: new Date(from), end: new Date(to), ...record },
        update: record,
      });
    }
    raw.push(...bars.filter((bar) => Date.parse(bar.time) >= start));
  }
  return raw;
}
