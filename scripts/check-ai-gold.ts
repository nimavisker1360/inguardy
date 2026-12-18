// Local verification against the licensed Sepaul Research replay archive. No network or user records.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { runBacktest } from "../src/lib/ai-backtest/engine";
import { rulesSchema } from "../src/lib/ai-backtest/rules";
import { loadBacktestHistory } from "../src/server/ai-backtest/history";

async function check() {
  const csv = gunzipSync(readFileSync(process.argv[2]))
    .toString()
    .split(/\r?\n/)
    .filter(
      (line, i) =>
        !i || (line.startsWith("M5,") && line.slice(3, 13) >= "2025-05-29" && line.slice(3, 13) <= "2025-06-13"),
    )
    .map((line) => line.slice(line.indexOf(",") + 1))
    .join("\n");
  const rules = rulesSchema.parse({
    schemaVersion: 1,
    symbol: "XAUUSD",
    timeframe: "M5",
    market: "other",
    startDate: "2025-06-02",
    endDate: "2025-06-13",
    dataSource: { kind: "csv", filename: "reference.csv", offsetMinutes: 0 },
    initialCapital: 10000,
    accountCurrency: "USD",
    priceBasis: "bid",
    commission: 3.5,
    spread: 20,
    slippage: 1,
    quoteToAccountRate: null,
    outOfSample: null,
    instrument: {
      contractSize: 100,
      tickSize: 0.001,
      pointSize: 0.001,
      pipSize: null,
      volumeMin: 0.01,
      volumeStep: 0.01,
      volumeMax: 100,
      quoteCurrency: "USD",
    },
    marketClosures: [],
    customMarketHours: { timezone: "America/New_York", start: "18:00", end: "17:00", days: [1, 2, 3, 4] },
    extraHours: [{ timezone: "America/New_York", start: "18:05", end: "17:00", days: [0] }],
    originalText: "XAUUSD EMA 9/21",
    detectedLanguage: "en",
    entryTiming: "nextOpenAfterClose",
    orderType: "market",
    maxConcurrentPositions: 1,
    assumptions: [],
    unresolvedQuestions: [],
    unsupportedConcepts: [],
    indicators: [9, 21].map((period) => ({ id: "ema" + period, period, kind: "EMA", timeframe: null })),
    longEntry: [
      [
        {
          left: { type: "indicator", id: "ema9" },
          right: { type: "indicator", id: "ema21" },
          operator: "crossesAbove",
        },
      ],
    ],
    shortEntry: [],
    exitRules: { long: [], short: [] },
    stopLoss: { unit: "price", value: 3 },
    takeProfit: { unit: "price", value: 6 },
    positionSizing: { type: "fixedLots", value: 0.1 },
    timezone: "Europe/London",
    session: { start: "08:00", end: "16:00", closeAtEnd: false },
    maxTradesPerDay: 100,
    allowSameOpenReentry: false,
  });
  const data = await loadBacktestHistory("", rules, csv, async () => {});
  const { candles, start, end, testBars } = data.main;
  const simulate = () => runBacktest(candles, rules, data.instrument, 1, start, end);
  const before = performance.now();
  const actual = simulate();
  const elapsed = performance.now() - before;
  assert.deepEqual(simulate(), actual);
  // Independent integer millitick fills. London is UTC+1 throughout this June sample.
  const ema = (n: number) => {
    let mean = 0;
    return candles.map(
      (c, i) => (mean = i < n ? (mean * i + c.close) / (i + 1) : (mean * (n - 1) + 2 * c.close) / (n + 1)),
    );
  };
  const fast = ema(9),
    slow = ema(21);
  let count = 0;
  for (let i = candles.findIndex((c) => Date.parse(c.time) >= start) + 1; i < candles.length; i++) {
    const bar = candles[i],
      hour = Number(bar.time.slice(11, 13));
    if (hour < 7 || hour >= 15 || fast[i - 2] > slow[i - 2] || fast[i - 1] <= slow[i - 1]) continue;
    const entry = Math.round(bar.open * 1000) + 21,
      stop = entry - 3000,
      target = entry + 6000;
    let exit = 0;
    for (; i < candles.length; i++) {
      const c = candles[i];
      if (c.open * 1000 <= stop) exit = Math.round(c.open * 1000);
      else if (c.open * 1000 >= target) exit = target;
      else if (Math.round(c.low * 1000) <= stop) exit = stop;
      else if (Math.round(c.high * 1000) >= target) exit = target;
      else if (i === candles.length - 1) exit = Math.round(c.close * 1000);
      if (exit) break;
    }
    const t = actual.trades[count++];
    assert.equal(t.entryBar, bar.time);
    assert.equal(t.exitBar, candles[i].time);
    assert.equal(t.lots, 0.1);
    assert.deepEqual(
      [t.entry, t.stop, t.target, t.exit].map((x) => Math.round(x! * 1000)),
      [entry, stop, target, exit - 1],
    );
    assert.ok(Math.abs(t.net - ((exit - 1 - entry) / 100 - 0.7)) < 1e-7);
    if (count <= 5) console.log(t.entryBar, t.entry, t.exitTime, t.exit, t.net.toFixed(2));
    // The loop resumes at the open after the exit candle.
  }
  assert.ok(count >= 3);
  assert.equal(actual.metrics.count, count);
  console.log({
    testBars,
    count,
    elapsed,
    ambiguous: actual.ambiguous,
    net: actual.metrics.net,
    hash: data.dataVersion,
  });
}
void check();
