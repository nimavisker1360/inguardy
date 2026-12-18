import { MarketDataService, MT5Provider, CSVProvider } from "@/server/market/history-service";
import { createHash } from "node:crypto";
import { z } from "zod";
import { historicalFrameMs, parseHistoricalCsv } from "@/lib/historical-csv";
import { brokerProblem, collectBars, inspectBroker } from "./broker";
import { Mt5BridgeError } from "@/server/mt5-direct/python-bridge";
import { calendarFor } from "@/lib/market-calendar";
import { requiredSeedBars } from "@/lib/ai-backtest/engine";
import { candleSchema, type Rules } from "@/lib/ai-backtest/rules";
import type { Candle } from "@/server/market/market-data-service";

const maxBars = 32_000;
const dayMs = 86_400_000;

export { calendarFor } from "@/lib/market-calendar";
export function verifyCoverage(raw: Candle[], rules: Rules, start: number, end: number, warmupStart: number) {
  const checked = z.array(candleSchema).max(maxBars).safeParse(raw);
  if (!checked.success || !checked.data.length)
    throw new Error("No valid OHLC history is available for this symbol and range.");
  const span = historicalFrameMs[rules.timeframe];
  const ordered = checked.data
    .map((candle) => ({ ...candle, time: new Date(candle.time).toISOString() }))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const offsets = ordered.map((candle) => Date.parse(candle.time));
  if (offsets.some((time, i) => i > 0 && time === offsets[i - 1]))
    throw new Error("Candle history has duplicate timestamps.");
  const grid = offsets[0] % span;
  if (
    offsets.some(
      (time, i) =>
        (time % span !== grid && (!ordered[i].closeAt || span <= 3600000)) ||
        (ordered[i].closeAt &&
          ![span, ...(span > 3600000 ? [span - 3600000, span + 3600000] : [])].includes(
            Date.parse(ordered[i].closeAt!) - time,
          )),
    )
  ) {
    throw new Error(
      "The data uses an inconsistent timeframe grid. Use UTC-aligned bars or an import with explicit offsets.",
    );
  }
  const inCalendar = calendarFor(rules);
  const bars = ordered.filter(
    (bar, index) =>
      offsets[index] >= warmupStart && (bar.closeAt ? Date.parse(bar.closeAt) : offsets[index] + span) <= end,
  );
  if (rules.spreadMode === "historical" && bars.some((b) => b.spreadPoints === undefined))
    throw new Error("Historical spread unavailable. Choose fixed spread in Advanced settings.");
  const outside = bars.find((bar) => !inCalendar(Date.parse(bar.time)));
  if (outside)
    throw new Error(
      "Market hours exclude an observed candle at " + outside.time + ". Correct the calendar or timestamp offset.",
    );
  const closeTimes = new Map(
    bars.map((bar) => [Date.parse(bar.time), bar.closeAt ? Date.parse(bar.closeAt) : Date.parse(bar.time) + span]),
  );
  const shifts = new Map(
    bars.slice(1).flatMap((bar, i) => {
      const prev = Date.parse(bars[i].time),
        next = Date.parse(bar.time);
      const drift = (next - prev) % span;
      if (!drift || !bar.closeAt || span <= 3600000) return [];
      const shift = drift > span / 2 ? drift - span : drift;
      if (Math.abs(shift) !== 3600000) throw new Error("Unverified broker clock shift.");
      return [[prev, shift] as const];
    }),
  );
  const available = new Set(bars.map((bar) => Date.parse(bar.time)));
  const checkFrom = Math.min(start, Date.parse(bars[0]?.time ?? new Date(start).toISOString()));
  const firstSlot = Math.ceil((checkFrom - grid) / span) * span + grid;
  let missing = 0;
  let firstMissing: number | null = null;
  let testBars = 0;
  for (let time = firstSlot; (closeTimes.get(time) ?? time + span) <= end; time += span + (shifts.get(time) ?? 0)) {
    if (!inCalendar(time)) continue;
    if (!available.has(time)) {
      firstMissing ??= time;
      missing++;
    } else if (time >= start) testBars++;
  }
  if (missing && firstMissing !== null) {
    throw new Error(
      `Missing ${missing} market candle(s), first at ${new Date(firstMissing).toISOString()}. Check the requested range, symbol coverage and declared market closures.`,
    );
  }
  if (testBars < 2) throw new Error("The requested period contains fewer than two complete market candles.");
  return { candles: bars, testBars, warmupBars: bars.length - testBars };
}

export async function loadBacktestHistory(
  userId: string,
  rules: Rules,
  csv: string | null,
  active: (stage: string) => Promise<void>,
) {
  const source = rules.dataSource;
  const shared = source.kind === "inguardy" ? await MarketDataService.shared(rules, userId) : null;
  const csvSource = source.kind === "csv";
  const broker =
    source.kind === "mt5"
      ? await inspectBroker(userId, source.accountId, rules.symbol, rules.timeframe, rules.startDate).catch((error) => {
          throw new Error(brokerProblem(error));
        })
      : null;
  if (broker?.preview.problem) throw new Error(broker.preview.problem);
  const spec = broker?.preview.spec;
  if (spec && spec.accountCurrency !== rules.accountCurrency) throw new Error("The MT5 account currency has changed.");
  if (rules.calendarMode === "broker") {
    if (
      spec?.sessions &&
      rules.customMarketHours &&
      JSON.stringify([rules.customMarketHours, ...(rules.extraHours ?? [])]) !== JSON.stringify(spec.sessions)
    )
      throw new Error("Broker schedule changed. Refresh and review the market calendar.");
    if (!spec?.sessions) throw new Error("Broker hours unavailable. Confirm the estimated or manual market calendar.");
    rules = { ...rules, customMarketHours: spec.sessions[0], extraHours: spec.sessions.slice(1) };
  }
  const instrument = broker?.instrument ?? rules.instrument;
  if (!instrument) throw new Error("Instrument specifications are required.");
  if (
    [rules.stopLoss, rules.takeProfit].some(
      (level) => (level?.unit === "pip" && !instrument.pipSize) || (level?.unit === "point" && !instrument.pointSize),
    )
  ) {
    throw new Error("A pip or point size is required for this rule. Use the correct unit for the selected instrument.");
  }
  const conversion = instrument.quoteCurrency === rules.accountCurrency ? 1 : rules.quoteToAccountRate;
  if (!conversion)
    throw new Error(
      `Set an explicit ${instrument.quoteCurrency} to ${rules.accountCurrency} exchange rate for this simulation.`,
    );
  if (
    instrument.quoteCurrency === rules.accountCurrency &&
    rules.quoteToAccountRate !== null &&
    rules.quoteToAccountRate !== 1
  ) {
    throw new Error("Same-currency conversion is 1. Clear the supplied exchange rate or enter 1.");
  }
  const imported =
    csvSource && csv !== null
      ? parseHistoricalCsv(csv, rules.timeframe, {
          utcOffsetMinutes: source.offsetMinutes,
          maxCandles: maxBars,
        })
      : null;
  const span = historicalFrameMs[rules.timeframe];
  const warmupLength = Math.max(
    2 * span,
    ...rules.indicators.map(
      (indicator) => requiredSeedBars(indicator) * historicalFrameMs[indicator.timeframe ?? rules.timeframe],
    ),
  );
  async function load(startDate: string, endDate: string) {
    const start = Date.parse(startDate),
      end = Date.parse(endDate) + dayMs;
    const earliest = start - Math.ceil((warmupLength * 2.2) / span) * span - (rules.indicators.length ? 3 * dayMs : 0);
    const warmupStart = Math.max(earliest, end - maxBars * span);
    const window = { start: warmupStart, end, frame: rules.timeframe };
    const provider = broker
      ? new MT5Provider((w, tick) => collectBars(broker, rules, w.start, w.end, tick))
      : new CSVProvider(async () => imported ?? []);
    const raw = shared
      ? (await shared.read(window, active)).bars
      : await new MarketDataService(provider).getHistoricalCandles(window, active).catch((error) => {
          if (error instanceof Mt5BridgeError) throw new Error(brokerProblem(error));
          throw error;
        });
    await active("validating");
    const checked = verifyCoverage(raw ?? [], rules, start, end, warmupStart);
    return { start, end, ...checked, minutes: {} as Record<string, Candle[]> };
  }
  const main = await load(rules.startDate, rules.endDate);
  const evaluation = rules.outOfSample ? await load(rules.outOfSample.startDate, rules.outOfSample.endDate) : null;
  const label = shared
    ? shared.label
    : source.kind === "csv"
      ? `CSV · ${source.filename}`
      : "MT5 · " + broker!.preview.broker;
  const dataVersion = createHash("sha256")
    .update(JSON.stringify({ source, instrument, main, evaluation, label, clock: broker?.preview.clock }))
    .digest("hex");
  return {
    label,
    ...(shared ? { marketProfile: shared.access.version, quality: "Verified", missing: 0 } : {}),
    spec,
    brokerServer: broker?.connection.server,
    clock: broker?.preview.clock,
    dataVersion,
    instrument,
    conversion,
    main,
    evaluation,
    priceModel: rules.priceBasis,
  };
}

export type Dataset = Awaited<ReturnType<typeof loadBacktestHistory>>;
