import assert from "node:assert/strict";
import test from "node:test";
import { bookMetrics, density, localToUtc, sessionSummary, sessionWindows, verifiedSummary, volatility } from "./analytics";
import { simulate } from "./simulation";
import { sampleCandles } from "./education-samples";
import type { Candle, VerifiedSeries } from "./types";

const seconds = (value: string) => Date.parse(value) / 1000;

test("US and UK DST shifts change their UTC session hours independently", () => {
  for (const [date, london, ny] of [["2026-03-06", "08", "13"], ["2026-03-13", "08", "12"], ["2026-04-01", "07", "12"], ["2026-10-28", "08", "12"], ["2026-11-04", "08", "13"]]) {
    const start = seconds(date + "T00:00:00Z");
    const sessions = sessionWindows(start, start + 86400);
    assert.equal(sessions.find(item => item.id === "asia")?.from, start);
    assert.equal(sessions.find(item => item.id === "london")?.from, seconds(date + "T" + london + ":00:00Z"));
    assert.equal(sessions.find(item => item.id === "new-york")?.from, seconds(date + "T" + ny + ":00:00Z"));
  }
  const saturday = seconds("2026-11-14T00:00:00Z");
  assert.deepEqual(sessionWindows(saturday, saturday + 86400), []);
  assert.equal(localToUtc(seconds("2026-03-08T02:30:00Z"), "America/New_York"), seconds("2026-03-08T07:30:00Z"));
});

test("custom sessions can cross midnight", () => {
  const start = seconds("2026-11-17T00:00:00Z");
  const result = sessionWindows(start, start + 86400, [{ open: 22, close: 4 }, { open: 8, close: 17 }, { open: 8, close: 17 }]);
  const asian = result.find(item => item.id === "asia");
  assert.equal(asian?.from, start + 13 * 3600);
  assert.equal(asian?.to, start + 19 * 3600);
});

test("Sydney starts on Sunday UTC for the Monday local session, with seasonal offsets", () => {
  const sydney = (date: string) => sessionSummary(seconds(date)).find(item => item.id === "sydney")!;
  const summer = sydney("2026-11-29T20:30:00Z");
  const winter = sydney("2026-07-19T20:30:00Z");
  assert.equal(summer.upcoming?.from, seconds("2026-11-29T21:00:00Z"));
  assert.equal(winter.upcoming?.from, seconds("2026-07-19T22:00:00Z"));
  assert.equal(summer.upcoming!.to - summer.upcoming!.from, 9 * 3600);
  assert.equal(sydney("2026-11-29T21:30:00Z").current?.from, summer.upcoming?.from);
  assert.equal(sydney("2026-11-28T02:00:00Z").current, undefined);
});

test("fictional market samples are deterministic and the demo heatmap has all four intensity bands", () => {
  const candles = sampleCandles(0, "1m", "Active", 180, 2);
  assert.deepEqual(candles, sampleCandles(0, "1m", "Active", 180, 2));
  assert.notDeepEqual(candles, sampleCandles(0, "1m", "Active", 180, 3));
  assert.equal(density(candles.map(bar => bar.close), 24).reduce((count, bin) => count + bin.count, 0), 180);
  const levels = Array.from({ length: 4 }, (_, index) => volatility(sampleCandles(index, "15m", "Mixed"), 14)?.intensity);
  assert.deepEqual(levels, ["Low", "Medium", "High", "Very high"]);
});

test("session summaries distinguish completed, active and upcoming windows across the weekend", () => {
  const london = (at: string) => sessionSummary(seconds(at)).find(item => item.id === "london")!;
  const weekend = london("2026-11-29T10:00:00Z");
  assert.equal(weekend.current, undefined);
  assert.equal(weekend.previous?.to, seconds("2026-11-27T17:00:00Z"));
  assert.equal(weekend.upcoming?.from, seconds("2026-11-30T08:00:00Z"));

  const opened = london("2026-11-30T08:00:00Z");
  assert.equal(opened.current?.from, seconds("2026-11-30T08:00:00Z"));
  assert.equal(opened.previous?.to, weekend.previous?.to);
  assert.equal(opened.upcoming?.from, seconds("2026-12-01T08:00:00Z"));

  const closed = london("2026-11-30T17:00:00Z");
  assert.equal(closed.current, undefined);
  assert.equal(closed.previous?.from, opened.current?.from);
  assert.equal(closed.upcoming?.from, opened.upcoming?.from);
});

test("ATR incorporates gaps and compares disjoint historical ranges", () => {
  const bars: Candle[] = [
    { time: 0, open: 100, high: 103, low: 99, close: 100 },
    { time: 60, open: 100, high: 101, low: 99, close: 100 },
    { time: 120, open: 100, high: 101, low: 99, close: 100 },
    { time: 180, open: 105, high: 108, low: 105, close: 108 },
    { time: 240, open: 108, high: 112, low: 107, close: 110 },
  ];
  assert.equal(volatility(bars.slice(0, 2), 2), null);
  const result = volatility(bars, 2);
  assert.equal(result?.atr, 6.5);
  assert.equal(result?.relative, 3.25);
  assert.equal(result?.range, 7);
  assert.equal(result?.intensity, "Very high");
});

test("density counts boundary and repeated observations once", () => {
  assert.deepEqual(density([1, 1, 1.5, 2], 2).map(bin => bin.count), [2, 2]);
  assert.deepEqual(density([5, 5, 5], 12), [{ low: 5, high: 5, count: 3 }]);
  assert.deepEqual(density([7], 12), []);
});

test("simulation is reproducible, uncrossed and internally consistent", () => {
  const points = simulate("EUR/USD", "withdrawal", "1m");
  assert.deepEqual(points, simulate("EUR/USD", "withdrawal", "1m"));
  assert.equal(points[0].book.source.classification, "SYNTHETIC");
  assert.ok(bookMetrics(points[30].book).largestBid!.quantity > 800);
  assert.ok(bookMetrics(points[80].book).largestBid!.quantity < 200);
  for (const [index, { candle, book }] of points.entries()) {
    assert.equal(candle.time, book.source.timestamp / 1000);
    assert.ok(Math.abs((book.asks[0].price + book.bids[0].price) / 2 - candle.close) < 1e-10);
    assert.ok(book.asks[0].price > book.bids[0].price);
    assert.ok(candle.high >= Math.max(candle.open, candle.close) && candle.low <= Math.min(candle.open, candle.close));
    if (index) assert.equal(candle.open, points[index - 1].candle.close);
  }
  assert.equal(bookMetrics({ bids: [], asks: [] }).imbalance, 0);
  const spread = simulate("USD/JPY", "spread", "5m");
  assert.ok(bookMetrics(spread[60].book).spread! > bookMetrics(spread[20].book).spread! * 4);
});

test("verified summaries reject mixed or simulated provenance at runtime", () => {
  const point = simulate("EUR/USD", "balanced", "1m")[0];
  assert.equal(verifiedSummary({ source: point.book.source, candles: [point.candle] } as unknown as VerifiedSeries, 2), null);
  assert.equal(verifiedSummary({ source: { ...point.book.source, classification: "VERIFIED_LIVE" }, candles: [point.candle] } as VerifiedSeries, 2), null);
  assert.equal(verifiedSummary({ source: { ...point.book.source, classification: "DEMO", environment: "production" }, candles: [point.candle] } as unknown as VerifiedSeries, 2), null);
});
