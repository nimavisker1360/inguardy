import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateHistoricalCandles,
  parseHistoricalCsv,
  readHistoricalCsv,
} from "./historical-csv";

const start = Date.UTC(2024, 0, 1);
const rows = Array.from(
  { length: 60 },
  (_, index) =>
    new Date(start + index * 900_000).toISOString() + ",100,105,98,102,3",
);
const file = (...entries: string[]) =>
  ["time,open,high,low,close,volume", ...entries].join("\n");

test("imports real file values independently of row order and rejects duplicates or the wrong interval", () => {
  const candles = parseHistoricalCsv(file(...rows.slice().reverse()), "M15");
  assert.equal(candles.length, 60);
  assert.equal(candles[0].time, new Date(start).toISOString());
  assert.equal(candles[0].high, 105);
  assert.throws(
    () => parseHistoricalCsv(file(...rows, rows[0]), "M15"),
    /unique/,
  );
  assert.throws(() => parseHistoricalCsv(file(...rows), "M5"), /timeframe/);
});

test("aggregates only the candles that have been revealed", () => {
  const candles = parseHistoricalCsv(file(...rows), "M15");
  const groups = aggregateHistoricalCandles(candles.slice(0, 5), "H1");
  assert.deepEqual(
    groups.map((item) => item.volume),
    [12, 3],
  );
  assert.throws(
    () =>
      parseHistoricalCsv(
        file(...rows, "2024-01-02T16:00:00Z,100,50,98,102,3"),
        "M15",
      ),
    /CSV row/,
  );
});

test("reads MetaTrader 5 exports with separate broker date and time columns", async () => {
  const header =
    "<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>";
  const bars = rows.map((row) => {
    const [stamp, open, high, low, close, volume] = row.split(",");
    return [
      stamp.slice(0, 10).replaceAll("-", "."),
      stamp.slice(11, 19),
      open,
      high,
      low,
      close,
      volume,
      0,
      15,
    ].join("\t");
  });
  const bytes = Buffer.from(
    "\uFEFF" + [header, ...bars].join("\r\n"),
    "utf16le",
  );
  const candles = await readHistoricalCsv(
    new File([bytes], "XAUUSD_M15.csv"),
    "M15",
    { utcOffsetMinutes: 120 },
  );
  assert.equal(candles.length, 60);
  assert.deepEqual(candles[0], {
    time: "2023-12-31T22:00:00.000Z",
    open: 100,
    high: 105,
    low: 98,
    close: 102,
    volume: 3,
    spreadPoints: 15,
  });
  assert.equal(
    parseHistoricalCsv(file(...rows), "M15", { utcOffsetMinutes: 120 })[0].time,
    rows[0].split(",")[0],
  );
});

test("spread is optional, including zero, and invalid MT5 values fail closed", () => {
  const plain = parseHistoricalCsv(file(...rows), "M15");
  assert(!("spreadPoints" in plain[0]));
  const build = (spread: string) =>
    [
      "time,open,high,low,close,volume,spread_points",
      ...rows.map((r) => r + "," + spread),
    ].join("\n");
  assert.equal(parseHistoricalCsv(build("0"), "M15")[0].spreadPoints, 0);
  assert.equal(parseHistoricalCsv(build(""), "M15")[0].spreadPoints, undefined);
  for (const bad of ["-1", "NaN", "Infinity"])
    assert.throws(
      () => parseHistoricalCsv(build(bad), "M15"),
      /Invalid spread/,
    );
});

test("replay can import a larger export and skips only the currently forming bar", () => {
  const interval = 900_000;
  const forming = Math.floor(Date.now() / interval) * interval;
  const recentBars = Array.from(
    { length: 5001 },
    (_, index) =>
      new Date(forming - (5000 - index) * interval).toISOString() +
      ",100,105,98,102,3",
  );
  assert.throws(() => parseHistoricalCsv(file(...recentBars), "M15"), /5,000/);
  const candles = parseHistoricalCsv(file(...recentBars), "M15", {
    maxCandles: 100_000,
    skipFormingCandle: true,
  });
  assert.equal(candles.length, 5000);
  assert.equal(Date.parse(candles.at(-1)!.time), forming - interval);
});
