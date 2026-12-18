import assert from "node:assert/strict";
import { runBacktest } from "../src/lib/ai-backtest/engine";
import { rulesSchema } from "../src/lib/ai-backtest/rules";
import { verifyCoverage } from "../src/server/ai-backtest/history";

// Controlled, deterministic performance fixture. Never imported by the app or worker.
const start = Date.parse("2024-01-01"),
  size = 24000,
  step = 60000;
const candles = Array.from({ length: size + 120 }, (_, i) => {
  const open = 100 + Math.sin(i / 20),
    close = 100 + Math.sin((i + 1) / 20);
  return {
    time: new Date(start + (i - 120) * step).toISOString(),
    open,
    close,
    high: Math.max(open, close) + 0.02,
    low: Math.min(open, close) - 0.02,
  };
});
const rules = rulesSchema.parse({
  schemaVersion: 1,
  market: "crypto",
  symbol: "TEST",
  timeframe: "M1",
  startDate: "2024-01-01",
  endDate: "2024-01-16",
  dataSource: { kind: "csv", filename: "controlled.csv", offsetMinutes: 0 },
  initialCapital: 10000,
  accountCurrency: "USD",
  priceBasis: "bid",
  commission: 1,
  spread: 2,
  slippage: 1,
  quoteToAccountRate: null,
  outOfSample: null,
  instrument: {
    contractSize: 1,
    tickSize: 0.001,
    pointSize: 0.001,
    pipSize: null,
    volumeMin: 0.01,
    volumeStep: 0.01,
    volumeMax: 100,
    quoteCurrency: "USD",
  },
  marketClosures: [],
  customMarketHours: null,
  originalText: "Controlled benchmark",
  detectedLanguage: "en",
  entryTiming: "nextOpenAfterClose",
  orderType: "market",
  maxConcurrentPositions: 1,
  assumptions: [],
  unresolvedQuestions: [],
  unsupportedConcepts: [],
  indicators: [9, 21].map((period) => ({ id: "ema" + period, period, kind: "EMA", timeframe: null })),
  longEntry: [
    [{ left: { type: "indicator", id: "ema9" }, right: { type: "indicator", id: "ema21" }, operator: "crossesAbove" }],
  ],
  shortEntry: [],
  exitRules: { long: [], short: [] },
  stopLoss: { unit: "price", value: 0.25 },
  takeProfit: { unit: "R", value: 2 },
  positionSizing: { type: "fixedLots", value: 0.1 },
  timezone: "Europe/London",
  session: null,
  maxTradesPerDay: 100,
  allowSameOpenReentry: false,
});
const begin = performance.now(),
  end = start + size * step;
const bars = verifyCoverage(candles, rules, start, end, start - 120 * step);
const checked = performance.now();
const run = () => runBacktest(bars.candles, rules, rules.instrument!, 1, start, end);
const result = run(),
  done = performance.now();
assert.deepEqual(result, run());
assert.equal(bars.testBars, size);
assert.ok(result.metrics.count > 100);
console.log({
  bars: size,
  trades: result.metrics.count,
  coverageMs: checked - begin,
  simulationMs: done - checked,
  reportBytes: Buffer.byteLength(JSON.stringify(result)),
});
