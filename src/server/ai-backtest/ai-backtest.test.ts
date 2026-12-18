import { parseHistoricalCsv } from "@/lib/historical-csv";
import { matchingSymbols } from "@/lib/ai-backtest/options";
import { definitions, featureValues, type Feature, type Zone } from "@/lib/ai-backtest/features";
import { validateStrategy, bootstrap } from "@/lib/ai-backtest/validation";
import assert from "node:assert/strict";
import { test } from "node:test";
import { localClock } from "@/lib/ai-backtest/calendar";
import { buildIndicatorSeries, runBacktest } from "@/lib/ai-backtest/engine";
import {
  normalizeStrategyNumbers,
  responseLanguageSchema,
  rulesSchema,
  type Instrument,
  type Rules,
} from "@/lib/ai-backtest/rules";
import { resolveBrokerSymbol, responseLanguageCodes, symbolGroups } from "@/lib/ai-backtest/options";
import { canRunExtraction } from "./jobs";
import { calendarFor, verifyCoverage } from "./history";
import { validateExtraction } from "./interpret";

const hour = 3_600_000;
const base = Date.parse("2024-06-01T00:00:00Z");
const instrument: Instrument = {
  contractSize: 10,
  tickSize: 1,
  pointSize: 0.1,
  pipSize: 0.01,
  volumeMin: 1,
  volumeMax: 10,
  volumeStep: 1,
  quoteCurrency: "USD",
};
const rules: Rules = {
  schemaVersion: 1,
  market: "crypto",
  symbol: "BTC-USD",
  timeframe: "H1",
  startDate: "2024-06-01",
  endDate: "2024-06-01",
  outOfSample: null,
  dataSource: { kind: "csv", filename: "fixture.csv", offsetMinutes: 0 },
  instrument,
  initialCapital: 1000,
  accountCurrency: "USD",
  priceBasis: "mid",
  quoteToAccountRate: null,
  commission: 1,
  spread: 2,
  slippage: 1,
  originalText: "Cross above 101",
  detectedLanguage: "English",
  timezone: "UTC",
  session: null,
  customMarketHours: null,
  marketClosures: [],
  indicators: [],
  longEntry: [[{ left: { type: "close" }, operator: "crossesAbove", right: { type: "value", value: 101 } }]],
  shortEntry: [],
  exitRules: { long: [], short: [] },
  stopLoss: { unit: "tick", value: 4 },
  takeProfit: { unit: "R", value: 2 },
  positionSizing: { type: "fixedLots", value: 2 },
  entryTiming: "nextOpenAfterClose",
  orderType: "market",
  maxTradesPerDay: 10,
  maxConcurrentPositions: 1,
  allowSameOpenReentry: true,
  assumptions: [],
  unresolvedQuestions: [],
  unsupportedConcepts: [],
};

function bar(
  index: number,
  open: number,
  close = open,
  high = Math.max(open, close),
  low = Math.min(open, close),
  interval = hour,
) {
  const openTime = base + index * interval;
  return { time: new Date(openTime).toISOString(), open, high, low, close };
}

const sample = [bar(0, 100), bar(1, 100, 102), bar(2, 102, 104, 105, 102), bar(3, 104, 108, 108, 103)];

test("entry follows the signal bar; fill, cost, lots and profit agree with manual arithmetic", () => {
  const result = runBacktest(sample, rules, instrument, 1, base, base + 4 * hour);
  const [trade] = result.trades;
  assert.equal(trade.signal.time, sample[2].time);
  assert.equal(trade.entryBar, sample[2].time);
  assert.equal(trade.entry, 104);
  assert.equal(trade.exit, 106);
  assert.equal(trade.stop, 100);
  assert.equal(trade.target, 112);
  assert.equal(trade.lots, 2);
  assert.equal(trade.gross, 120);
  assert.equal(trade.net, 36);
  assert.equal(trade.commission, 4);
  assert.equal(trade.spreadCost, 40);
  assert.equal(trade.slippageAndRounding, 40);
  assert.equal(trade.risk, 104);
  assert.equal(result.metrics.expectancy, 36);
  assert.equal(result.metrics.profitFactor, null);
  assert.deepEqual(runBacktest(sample, rules, instrument, 1, base, base + 4 * hour), result);
});

test("future prices cannot change an earlier signal or fill; stop wins an ambiguous bar", () => {
  const normal = runBacktest(sample, rules, instrument, 1, base, base + 4 * hour);
  const conflict = runBacktest(
    [...sample.slice(0, 3), bar(3, 104, 106, 120, 95)],
    rules,
    instrument,
    1,
    base,
    base + 4 * hour,
  );
  assert.deepEqual(normal.trades[0].signal, conflict.trades[0].signal);
  assert.equal(normal.trades[0].entry, conflict.trades[0].entry);
  assert.equal(conflict.ambiguous, 1);
  assert.equal(conflict.trades[0].reason, "stop");
  assert.equal(conflict.trades[0].exitPrecision, "withinBar");
});

test("a sub-minimum risk allocation is skipped and noncomputable metrics stay null", () => {
  const result = runBacktest(
    sample,
    { ...rules, positionSizing: { type: "percentRisk", value: 1, basis: "equity" } },
    instrument,
    1,
    base,
    base + 4 * hour,
  );
  assert.equal(result.skipped[0].reason, "belowMinimumLot");
  assert.equal(result.metrics.count, 0);
  assert.equal(result.metrics.winRate, null);
  assert.equal(result.metrics.expectancy, null);
  assert.equal(result.metrics.averageWin, null);
});

test("an exit and opposite entry can either reverse or wait for a fresh signal", () => {
  const short = [[{ ...rules.longEntry[0][0], operator: "crossesBelow" as const }]];
  const candles = [...sample.slice(0, 2), bar(2, 102, 100), bar(3, 100), bar(4, 100)];
  const configured: Rules = {
    ...rules,
    stopLoss: { unit: "tick", value: 9 },
    takeProfit: null,
    shortEntry: short,
    exitRules: { long: short, short: [] },
  };
  const reverse = runBacktest(candles, configured, instrument, 1, base, base + 5 * hour);
  assert.deepEqual(
    reverse.trades.map((trade) => [trade.signal.side, trade.entryBar, trade.reason]),
    [
      ["long", candles[2].time, "exitRule"],
      ["short", candles[3].time, "periodEnd"],
    ],
  );
  const wait = runBacktest(
    candles,
    { ...configured, allowSameOpenReentry: false },
    instrument,
    1,
    base,
    base + 5 * hour,
  );
  assert.equal(wait.trades.length, 1);
  assert.ok(wait.skipped.some((skip) => skip.reason === "sameOpenReentryDisabled"));
});

test("an hourly SMA is visible on 15-minute candles only when its hourly candle closes", () => {
  const span = hour / 4;
  const bars = Array.from({ length: 25 }, (_, i) => ({
    ...bar(i, 10 + i, 10 + i, 10 + i, 10 + i, span),
    openTime: base + i * span,
    closeTime: base + (i + 1) * span,
  }));
  const higher: Rules = {
    ...rules,
    timeframe: "M15",
    indicators: [{ id: "slow", kind: "SMA", period: 2, timeframe: "H1" }],
  };
  const series = buildIndicatorSeries(bars, higher, base + 4 * hour).get("slow")!;
  assert.equal(series[16], 23);
  assert.equal(series[18], 23);
  assert.equal(series[19], 27);
  const altered = bars.map((item, i) => (i === 19 ? { ...item, close: 100 } : item));
  assert.deepEqual(
    buildIndicatorSeries(altered, higher, base + 4 * hour)
      .get("slow")!
      .slice(0, 19),
    series.slice(0, 19),
  );
  assert.throws(() => buildIndicatorSeries(bars, higher, base + 3 * hour), /warm-up/);
});

test("coverage distinguishes Forex weekend closure and DST from missing fully open slots", () => {
  const forex: Rules = { ...rules, market: "forex" };
  const friday = Date.parse("2024-06-07T00:00:00Z");
  const sunday = Date.parse("2024-06-10T00:00:00Z");
  const open = calendarFor(forex);
  const candles = Array.from({ length: 72 }, (_, i) => bar((friday - base) / hour + i, 100)).filter((item) =>
    open(Date.parse(item.time)),
  );
  assert.equal(verifyCoverage(candles, forex, friday, sunday, friday).testBars, 24);
  assert.throws(() => verifyCoverage(candles.slice(1), forex, friday, sunday, friday), /Missing 1/);
  assert.throws(() => verifyCoverage([...candles, candles[0]], forex, friday, sunday, friday), /duplicate/);
  const london = localClock("Europe/London");
  assert.equal(london(Date.parse("2024-06-03T07:00:00Z")).clock, "08:00");
  assert.equal(london(Date.parse("2024-01-03T07:00:00Z")).clock, "07:00");
});

test("rules reject unsupported operators, unresolved drafts, unknown indicator references and missing symbol specs", () => {
  assert.ok(rulesSchema.safeParse(rules).success);
  assert.equal(rulesSchema.safeParse({ ...rules, instrument: null }).success, false);
  assert.equal(
    rulesSchema.safeParse({ ...rules, unresolvedQuestions: [{ prompt: "Which stop?", options: [] }] }).success,
    false,
  );
  assert.equal(
    rulesSchema.safeParse({ ...rules, longEntry: [[{ ...rules.longEntry[0][0], operator: "runCode" }]] }).success,
    false,
  );
  assert.equal(
    rulesSchema.safeParse({ ...rules, stopLoss: { unit: "atr", indicator: "missing", value: 2 } }).success,
    false,
  );
});

test("multilingual extraction contract validates equivalent model responses and blocks unsupported concepts", () => {
  const examples = [
    ["fa", "وقتی قیمت از ۱۰۱ عبور کرد خرید بزن"],
    ["en", "Buy when price crosses above 101"],
    ["tr", "Fiyat 101 seviyesini yukarı kestiğinde al"],
    ["ru", "Покупай при пересечении цены выше 101"],
  ];
  const {
    longEntry,
    shortEntry,
    exitRules,
    stopLoss,
    takeProfit,
    positionSizing,
    timezone,
    session,
    maxTradesPerDay,
    indicators,
  } = rules;
  const response = {
    longEntry,
    shortEntry,
    exitRules,
    stopLoss,
    takeProfit,
    positionSizing,
    timezone,
    session,
    maxTradesPerDay,
    indicators,
    assumptions: [],
    unresolvedQuestions: [],
    unsupportedConcepts: [],
    detectedLanguage: "en",
  };
  for (const [detectedLanguage, text] of examples) {
    assert.match(normalizeStrategyNumbers(text), /101/);
    const result = validateExtraction(JSON.stringify({ ...response, detectedLanguage }));
    assert.deepEqual(result.longEntry, rules.longEntry);
    assert.ok(canRunExtraction(result));
  }
  assert.equal(normalizeStrategyNumbers("۱٫۵ درصد، ١٬٥٠٠"), "1.5 درصد، 1500");
  assert.equal(
    canRunExtraction(validateExtraction(JSON.stringify({ ...response, unsupportedConcepts: ["FVG"] }))),
    false,
  );
  assert.equal(
    canRunExtraction(
      validateExtraction(
        JSON.stringify({ ...response, unresolvedQuestions: [{ prompt: "Fill timing?", options: [] }] }),
      ),
    ),
    false,
  );
  assert.throws(
    () => validateExtraction(JSON.stringify({ ...response, code: "anything" })),
    /outside the supported schema/,
  );
});

test("the response language contract accepts seven choices and automatic detection", () => {
  assert.deepEqual(responseLanguageCodes, ["en", "fa", "ar", "tr", "es", "ru", "zh"]);
  for (const code of ["auto", ...responseLanguageCodes]) assert.equal(responseLanguageSchema.parse(code), code);
  assert.equal(responseLanguageSchema.safeParse("unsupported").success, false);
});

test("popular presets prefer an exact or unique broker symbol without guessing ambiguous aliases", () => {
  const indexes = symbolGroups.find((group) => group.title === "Indices")!;
  const nasdaq = indexes.symbols.find((preset) => preset.symbol === "NAS100")!;
  assert.equal(resolveBrokerSymbol(nasdaq, ["USTEC.pro", "Nas100"]), "NAS100");
  assert.equal(resolveBrokerSymbol(nasdaq, ["USTEC.pro", "EURUSD"]), "USTEC.pro");
  assert.equal(resolveBrokerSymbol(nasdaq, ["USTEC.pro", "US100.cash"]), "NAS100");
  const crypto = symbolGroups.find((group) => group.market === "crypto")!;
  assert.equal(resolveBrokerSymbol(crypto.symbols[0], ["BTC-USD"]), "BTC-USD");
});

test("M1 resolves target before stop only when every minute reproduces the parent candle", () => {
  const conflict = [...sample.slice(0, 3), bar(3, 104, 106, 120, 95)];
  const lower = Array.from({ length: 60 }, (_, i) =>
    bar(180 + i, 104, i === 59 ? 106 : 104, i === 1 ? 120 : 106, i === 45 ? 95 : 104, 60000),
  );
  const run = () => runBacktest(conflict, rules, instrument, 1, base, base + 4 * hour, { [conflict[3].time]: lower });
  assert.equal(run().trades[0].reason, "target");
  assert.equal(run().ambiguous, 0);
  lower.pop();
  assert.equal(run().ambiguous, 1);
});
test("short stop triggers on ask, using only previously closed spread", () => {
  const bid = sample.map((bar) => ({ ...bar, spreadPoints: 20 }));
  const setup: Rules = {
    ...rules,
    priceBasis: "bid",
    spreadMode: "historical",
    longEntry: [],
    shortEntry: rules.longEntry,
    slippage: 0,
  };
  bid[2].spreadPoints = 0;
  const result = runBacktest(bid, setup, instrument, 1, base, base + 4 * hour);
  assert.equal(result.trades[0].exit, 106);
  assert.equal(result.trades[0].exitBar, bid[2].time);
  assert.equal(result.trades[0].net, -84);
  assert.equal(result.trades[0].spreadCost, 40);
  assert.equal(
    runBacktest(bid, { ...setup, marginPerLot: 600 }, instrument, 1, base, base + 4 * hour).skipped[0].reason,
    "insufficientMargin",
  );
});
test("session limits entry at the next open, keeps the trade after hours and applies signed swap", () => {
  const session = { start: "02:00", end: "03:00", closeAtEnd: false };
  const config = { ...rules, session, swap: { long: -2, short: 1, rollover: "03:00", timezone: "UTC", tripleDay: 3 } };
  const monday = sample.map((b) => ({ ...b, time: b.time.replace("06-01", "06-03") }));
  const result = runBacktest(monday, config, instrument, 1, base + 48 * hour, base + 52 * hour);
  assert.equal(result.trades[0].exitBar, monday[3].time);
  assert.equal(result.trades[0].swap, -4);
  assert.equal(result.trades[0].net, 32);
  assert.equal(
    runBacktest(
      sample,
      { ...config, session: { ...session, start: "01:00", end: "02:00" } },
      instrument,
      1,
      base,
      base + 4 * hour,
    ).metrics.count,
    0,
  );
});
test("gold trades Sunday evening to Friday with daily breaks around NY DST", () => {
  const open = calendarFor({
    ...rules,
    market: "other",
    customMarketHours: { timezone: "America/New_York", days: [0, 1, 2, 3, 4], start: "18:00", end: "17:00" },
  });
  assert.equal(open(Date.parse("2024-06-02T22:00Z")), true);
  assert.equal(open(Date.parse("2024-06-03T21:00Z")), false);
  assert.equal(open(Date.parse("2024-01-07T22:00Z")), false);
  assert.equal(open(Date.parse("2024-01-07T23:00Z")), true);
  assert.equal(open(Date.parse("2024-06-07T23:00Z")), false);
});

test("all feature series preserve the past and bounded values when future candles change", () => {
  const inputs = Array.from({ length: 100 }, (_, i) => {
    const v = 100 + Math.sin(i / 3) * 6 + i / 4;
    return {
      ...bar(i, v, v + 1, v + 2, v - 1),
      volume: 100,
      openTime: base + i * hour,
      closeTime: base + (i + 1) * hour,
    };
  });
  const cfg = { ...rules, session: { start: "08:00", end: "16:00", closeAtEnd: false } };
  for (const kind of Object.keys(definitions) as Feature[]) {
    const full = featureValues(inputs, kind, 5, cfg, 1);
    assert.deepEqual(full.slice(0, 70), featureValues(inputs.slice(0, 70), kind, 5, cfg, 1), kind);
    assert.ok(
      full.every((v) => v === null || Number.isFinite(v)),
      kind,
    );
  }
  const up = inputs.map((v, i) => ({ ...v, open: 10 + i, high: 12 + i, low: 10 + i, close: 11 + i }));
  const calc = (kind: Feature) => featureValues(up, kind, 3, cfg, 1).at(-1);
  assert.equal(calc("ADX"), 100);
  assert.equal(calc("Stochastic"), 75);
  assert.equal(calc("VWAP"), 109);
  assert.equal(calc("MACD"), 1);
  assert.equal(calc("resistance"), 110);
  assert.equal(calc("support"), 106);
  assert.equal(calc("upperBand"), 109 + 2 * Math.sqrt(2 / 3));
});
test("zones appear only after confirmation and record invalidation, mitigation is single-use", () => {
  const bars = [bar(0, 101, 100), bar(1, 100, 99), bar(2, 102, 104), bar(3, 102, 103, 103, 100), bar(4, 103, 98)].map(
    (b, i) => ({ ...b, openTime: base + i * hour, closeTime: base + (i + 1) * hour }),
  );
  const zones: Zone[] = [];
  assert.deepEqual(featureValues(bars, "orderBlock", 2, rules, 1, zones), [null, null, 1, 1, -1]);
  assert.equal(zones[0].formed, bars[1].time);
  assert.equal(zones[0].confirmed, bars[3].time);
  assert.equal(zones[0].invalidated, new Date(base + 5 * hour).toISOString());
  assert.deepEqual(featureValues(bars, "mitigation", 2, rules, 1), [null, null, 0, 1, 0]);
  assert.equal(featureValues(bars, "FVG", 2, rules, 1)[2], 1);
});
test("stress variants, walk-forward and deterministic bootstrap keep the main period immutable", async () => {
  const candles = Array.from({ length: 96 }, (_, i) => ({
    ...sample[i % 4],
    ...(i % 4 === 3 ? { high: 115 } : {}),
    time: new Date(base + i * 6 * hour).toISOString(),
  }));
  const end = base + 96 * 6 * hour;
  const report = runBacktest(candles, rules, instrument, 1, base, end);
  const snapshot = JSON.stringify(report);
  const checks = await validateStrategy(
    { candles, start: base, end, minutes: {} },
    report,
    rules,
    instrument,
    1,
    async () => {},
  );
  assert.equal(checks.stress.length, 4);
  assert.equal(checks.walk.length, 3);
  assert.ok(checks.monteCarlo);
  assert.deepEqual(checks.monteCarlo, bootstrap(report));
  assert.equal(JSON.stringify(report), snapshot);
  assert.equal(report.metrics.final, report.metrics.initial + report.metrics.net);
  assert.equal(report.metrics.wins + report.metrics.losses + report.metrics.breakEven, report.metrics.count);
});

test("broker suffixes never silently select one of several similar instruments", () => {
  assert.deepEqual(
    matchingSymbols({ symbol: "XAUUSD", aliases: ["GOLD"] }, ["XAUUSD", "XAUUSDm", "XAUUSD.a", "GOLD", "EURUSD.pro"]),
    ["XAUUSD", "XAUUSDm", "XAUUSD.a", "GOLD"],
  );
  assert.equal(resolveBrokerSymbol({ symbol: "EURUSD" }, ["EURUSD.pro"]), "EURUSD.pro");
});
test("CSV accepts explicit point spreads but rejects negative, malformed and repeated bars", () => {
  const header = "time,open,high,low,close,spread";
  const lines = Array.from({ length: 50 }, (_, i) => [bar(i, 100).time, 100, 101, 99, 100, 12].join(","));
  const read = (rows: string[]) => parseHistoricalCsv([header, ...rows].join("\n"), "H1");
  assert.equal(read(lines)[0].spreadPoints, 12);
  assert.throws(() => read([lines[0], ...lines]), /unique/);
  assert.throws(() => read([lines[0].replace(/12$/, "-3"), ...lines.slice(1)]), /spread/);
  assert.throws(() => read([lines[0].replace(",101,", ",90,"), ...lines.slice(1)]), /Invalid/);
});
test("stop gaps execute at first tradable price and repeated signals cannot overlap", () => {
  const setup: Rules = {
    ...rules,
    commission: 0,
    spread: 0,
    slippage: 0,
    priceBasis: "bid",
    longEntry: [[{ left: { type: "close" }, operator: "greaterThan", right: { type: "value", value: 1 } }]],
  };
  const result = runBacktest(
    [bar(0, 100), bar(1, 101), bar(2, 102), bar(3, 93, 92), bar(4, 94)],
    setup,
    instrument,
    1,
    base,
    base + 5 * hour,
  );
  assert.equal(result.trades[0].stop, 97);
  assert.equal(result.trades[0].exit, 93);
  assert.ok(result.skipped.some((item) => item.reason === "positionAlreadyOpen"));
  assert.ok(result.trades.every((trade, i) => !i || trade.entryBar > result.trades[i - 1].exitBar));
});
test("post-review execution blocks unresolved management and incomplete price models", () => {
  const {
    longEntry,
    shortEntry,
    exitRules,
    stopLoss,
    takeProfit,
    positionSizing,
    timezone,
    session,
    maxTradesPerDay,
    indicators,
  } = rules;
  const draft = validateExtraction(
    JSON.stringify({
      longEntry,
      shortEntry,
      exitRules,
      stopLoss,
      takeProfit,
      positionSizing,
      timezone,
      session,
      maxTradesPerDay,
      indicators,
      management: { trailingStop: "Follow price", partialTakeProfit: null, breakEven: null },
      assumptions: [],
      unresolvedQuestions: [],
      unsupportedConcepts: [],
      detectedLanguage: "en",
    }),
  );
  assert.equal(canRunExtraction(draft), false);
  assert.equal(
    rulesSchema.safeParse({ ...rules, instrument: { ...instrument, pointSize: null }, spreadMode: "historical" })
      .success,
    false,
  );
  assert.equal(rulesSchema.safeParse({ ...rules, dataSource: { kind: "mt5", accountId: "x" } }).success, false);
});
