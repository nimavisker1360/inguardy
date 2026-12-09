import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { isPriceAlertSymbol, parsePriceAlertPrice } from "../../lib/price-alerts";
import { MINUTE, findPriceAlertMatch } from "./price-alert-feed";

const start = Date.parse("2026-11-21T12:00:00Z");
const dec = (value: number) => new Prisma.Decimal(value);
const tick = (offset: number, price: number) => ({ timestamp: start + offset, price: dec(price) });
const bar = (offset: number, low: number, high: number) => ({
  startedAt: start + offset, observedAt: start + offset + MINUTE, low: dec(low), high: dec(high),
});
const target = { createdAt: new Date(start + 5_000), targetPrice: dec(100), upperPrice: null };

test("accepts supported symbols and localized prices with up to eight decimal places", () => {
  assert.ok(isPriceAlertSymbol("EURUSD"));
  assert.ok(isPriceAlertSymbol("BTCUSD"));
  assert.ok(isPriceAlertSymbol("XAUUSD"));
  assert.equal(isPriceAlertSymbol("XAGUSD"), false);
  assert.equal(parsePriceAlertPrice("۱۲٫۳۴"), "12.34");
  assert.equal(parsePriceAlertPrice("٠٫٠٠٠٠٠٠٠١"), "0.00000001");
  assert.equal(parsePriceAlertPrice("0.000000001"), null);
  assert.equal(parsePriceAlertPrice("-1.2"), null);
  assert.equal(parsePriceAlertPrice("1e3"), null);
  assert.equal(parsePriceAlertPrice("10000000000"), null);
});

test("ignores earlier extrema and detects exact hits and crosses in the registration minute", () => {
  const openingBars = [bar(-MINUTE, 90, 110), bar(0, 90, 110)];
  assert.equal(findPriceAlertMatch(target, openingBars, [tick(4_000, 99), tick(5_000, 100), tick(6_000, 101)]), null);
  assert.deepEqual(findPriceAlertMatch(target, openingBars, [tick(6_000, 100)]), new Date(start + 6_000));
  assert.deepEqual(findPriceAlertMatch(target, openingBars, [tick(6_000, 101), tick(7_000, 99)]), new Date(start + 7_000));
  assert.deepEqual(findPriceAlertMatch(target, openingBars, [tick(6_000, 99), tick(7_000, 101)]), new Date(start + 7_000));
});

test("uses both edges of a range and finds brief touches between polls", () => {
  const range = { ...target, upperPrice: dec(105) };
  const bars = [bar(MINUTE, 90, 99), bar(2 * MINUTE, 105, 110)];
  assert.equal(findPriceAlertMatch(range, bars.slice(0, 1), []), null);
  assert.deepEqual(findPriceAlertMatch(range, bars, []), new Date(start + 3 * MINUTE));
  assert.deepEqual(findPriceAlertMatch(range, [bar(MINUTE, 99, 100)], []), new Date(start + 2 * MINUTE));
});

test("does not infer a crossing across a gap in tick data", () => {
  assert.equal(findPriceAlertMatch(target, [], [tick(6_000, 101), tick(MINUTE + 6_001, 99)]), null);
});
