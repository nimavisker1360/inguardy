import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, defaultEntry, iso, selectOffer } from "@/lib/market-history";
import { aggregate, pages, quality } from "./history-quality";
import { checkLimits, rightsPermit } from "./policy";
import { calendarFor } from "@/lib/market-calendar";
import { normalize } from "./central";
import type { Settings } from "@/lib/ai-backtest/rules";
const entry = defaultEntry("BTCUSD", "reference");
const start = Date.parse("2026-07-22");
const w = { frame: "M1" as const, start, end: start + 300000 };
const bars = Array.from({ length: 5 }, (_, i) => ({
  time: iso(start + i * 60000),
  open: 100 + i,
  low: 99 + i,
  high: 103 + i,
  close: 101 + i,
  volume: i,
}));
test("UTC integrity rejects shifted, unordered, duplicated, extreme, open or impossible prices", () => {
  for (const input of [
    [bars[1], bars[0]],
    [bars[1], bars[1]],
    [{ ...bars[0], time: iso(start + 1) }],
    [{ ...bars[0], low: 104 }],
    [{ ...bars[0], low: -1 }],
    [bars[0], { ...bars[1], open: 200, high: 230 }],
  ]) {
    assert.throws(() => quality(input, w, entry));
  }
  assert.throws(() => quality(bars, w, entry, w.end - 1));
  assert.equal(quality(bars.slice(1), w, entry).missing, 1);
  assert.deepEqual(quality(bars, w, entry).gaps, []);
});
test("no invented lower bars, partial aggregation or substituted volume", () => {
  assert.deepEqual(aggregate(bars, "M1", "M5", entry), [
    { time: iso(start), open: 100, high: 107, low: 99, close: 105, volume: 10 },
  ]);
  assert.deepEqual(aggregate(bars.slice(1), "M1", "M5", entry), []);
  assert.throws(() => aggregate(bars, "M5", "M1", entry));
  assert.equal(
    aggregate([{ ...bars[0], volume: undefined }, ...bars.slice(1)], "M1", "M5", entry)[0].volume,
    undefined,
  );
});
test("session follows New York DST, US holiday break and weekend, independent of London entry rules", () => {
  const gold = calendarFor({ ...defaults.entries[0].profile, timeframe: "M5" });
  const fx = calendarFor({ ...defaultEntry("EURUSD", "twelve").profile, timeframe: "M5" });
  assert.equal(gold(Date.parse("2026-07-03T17:05Z")), false);
  assert.equal(gold(Date.parse("2026-07-06T21:30Z")), false);
  assert.equal(gold(Date.parse("2026-01-05T21:30Z")), true);
  assert.equal(fx(Date.parse("2026-07-05T21:00Z")), true);
  assert.equal(fx(Date.parse("2026-01-04T21:00Z")), false);
});
test("Twelve Data pages respect maximum and reject other instruments or invalid datetimes", () => {
  const list = pages({ ...w, end: start + 60000 * 10001 });
  assert.equal(list.length, 3);
  assert.equal(list[0].end, list[1].start);
  const value = { datetime: "2026-07-22 00:00:00", open: "1", close: "1", low: "1", high: "1" };
  const meta = { symbol: "BTC/USD", interval: "1min" };
  assert.equal(normalize({ meta, values: [value] }, entry, w)[0].time, iso(start));
  assert.throws(() => normalize({ meta: { ...meta, symbol: "BTC/USDT" }, values: [value] }, entry, w));
  assert.throws(() => normalize({ meta, values: [{ ...value, datetime: "2026-07-22 24:00:00" }] }, entry, w));
});
test("licensing and plan controls fail closed, permit derived only separately", () => {
  assert.equal(rightsPermit(defaults, "twelve"), false);
  assert.equal(rightsPermit(defaults, "fxArchive"), false);
  const c = structuredClone(defaults);
  c.reference.charts = false;
  assert(rightsPermit(c, "reference"));
  assert(!rightsPermit(c, "reference", true));
  c.reference.credit = "";
  assert(!rightsPermit(c, "reference"));
  const s = selectOffer({ initialCapital: 10000 } as Settings, {
    ...entry,
    first: "2026-09-10",
    last: "2026-09-25",
    version: "a",
    limits: {},
    description: "",
    credit: "",
  });
  for (const l of [{ days: 1 }, { symbols: ["XAUUSD"] }, { frames: [] }, { candles: 2 }])
    assert.throws(() => checkLimits(s, l));
  assert.throws(() => checkLimits({ ...s, validation: true }, { advanced: false }));
});
