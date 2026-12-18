import assert from "node:assert/strict";
import test from "node:test";
import { mt5DepthMetrics, mt5Spread } from "@/lib/market-intelligence/mt5-market";
import { ingestMt5Market, mt5SnapshotPayload, readingAt, type Mt5SnapshotPayload } from "./mt5-market-state";

const start = Date.UTC(2026, 11, 9, 9, 0);
function sample(time = start): Mt5SnapshotPayload {
  return { ok: true, version: 1, source: "a".repeat(24), session: "b".repeat(32), capturedAt: time, login: "123", server: "Fixture",
    snapshot: { instrument: { symbol: "EURUSD.a", digits: 5, point: .00001, tickSize: .00001, depthLevels: 10 },
      quote: { bid: 1.23451, ask: 1.23453, last: null, sourceTime: time },
      depth: { status: "available", collectedAt: time, bids: [{ price: 1.2345, quantity: 1.25 }], asks: [{ price: 1.23455, quantity: .75 }], limit: 20, unit: "lots" } } };
}

test("validated quotes and depth preserve broker precision and fractional quantity", () => {
  const payload = mt5SnapshotPayload.parse(sample());
  const state = ingestMt5Market(undefined, payload, start)!;
  assert.equal(state.reading.quoteStatus, "available");
  assert.equal(state.reading.quote!.receivedAt, start);
  assert.equal(mt5Spread(state.reading.quote, 5), .00002);
  assert.equal(mt5Spread({ bid: 152.001, ask: 152.015 }, 3), .014);
  assert.deepEqual(mt5DepthMetrics(state.reading.depth), { buy: 1.25, sell: .75, balance: .25 });
  assert.equal(state.candles.length, 1);
  assert.equal(state.events.length, 0);
});

test("crossed, non-finite and zero quotes are rejected and missing prices are unavailable", () => {
  for (const [bid, ask] of [[1, .5], [Infinity, 4], [3, NaN], [0, 4]]) {
    const input = sample();
    input.snapshot.quote = { ...input.snapshot.quote!, bid, ask };
    assert.equal(mt5SnapshotPayload.safeParse(input).success, false);
  }
  const input = sample();
  input.snapshot.quote = null;
  const state = ingestMt5Market(undefined, input, start)!;
  assert.equal(state.reading.quoteStatus, "missing");
  assert.equal(state.reading.depthStatus, "available");
  assert.equal(mt5Spread(state.reading.quote, 5), null);
  assert.equal(state.candles.length, 0);
});

test("empty or unsupported depth preserves quotes and breaks depth comparisons", () => {
  const open = ingestMt5Market(undefined, sample(), start)!;
  const empty = sample(start + 3000);
  empty.snapshot.depth = { status: "empty", collectedAt: start + 3000 };
  const absent = ingestMt5Market(open, empty, start + 3000)!;
  assert.equal(absent.reading.depthStatus, "empty");
  assert.equal(absent.reading.quoteStatus, "available");
  assert.deepEqual(mt5DepthMetrics(absent.reading.depth), { buy: null, sell: null, balance: null });
  const next = sample(start + 6000);
  next.snapshot.depth = { ...sample(start + 6000).snapshot.depth, status: "partial", collectedAt: start + 6000, bids: [{ price: 1.2345, quantity: .125 }], asks: [], limit: 20, unit: "lots" };
  const resumed = ingestMt5Market(absent, next, start + 6000)!;
  assert.equal(resumed.events.length, 0);
  assert.deepEqual(mt5DepthMetrics(resumed.reading.depth), { buy: .125, sell: null, balance: null });
  const unsupported = sample(start + 9000);
  unsupported.snapshot.depth = { status: "unsupported" };
  assert.equal(ingestMt5Market(resumed, unsupported, start + 9000)?.reading.depthStatus, "unsupported");
});

test("out-of-order replies and duplicate quote times never refresh the quote", () => {
  const previous = ingestMt5Market(undefined, sample(), start)!;
  assert.equal(ingestMt5Market(previous, sample(start - 1), start), previous);
  const duplicate = sample(start + 3000);
  duplicate.snapshot.quote = sample().snapshot.quote;
  const next = ingestMt5Market(previous, duplicate, start + 3000)!;
  assert.equal(next.reading.quote!.receivedAt, start);
  assert.equal(next.reading.receivedAt, start + 3000);
  assert.equal(readingAt(next, start + 16_000).depthStatus, "stale");
  assert.equal(readingAt(next, start + 16_000).quoteStatus, "available");
  assert.equal(readingAt(next, start + 21_000).quoteStatus, "stale");
});

test("events require compatible ranges, account state and source continuity", () => {
  const previous = ingestMt5Market(undefined, sample(), start)!;
  const changed = sample(start + 3000);
  changed.snapshot.quote!.ask = 1.23458;
  changed.snapshot.depth = { ...sample(start + 3000).snapshot.depth, status: "available", collectedAt: start + 3000, bids: [{ price: 1.2345, quantity: .25 }], asks: [{ price: 1.23455, quantity: .75 }], limit: 20, unit: "lots" };
  const next = ingestMt5Market(previous, changed, start + 3000)!;
  assert.deepEqual(next.events.map(item => item.event.kind), ["spread", "depth", "imbalance"]);
  assert.equal(next.events[0].event.timestamp, start + 3000);
  changed.snapshot.depth.bids[0].price -= .00001;
  assert.deepEqual(ingestMt5Market(previous, changed, start + 3000)!.events.map(item => item.event.kind), ["spread"]);
  assert.equal(ingestMt5Market({ ...previous, interrupted: true }, changed, start + 3000)!.events.length, 0);
  assert.equal(ingestMt5Market(previous, { ...changed, source: "f".repeat(24) }, start + 3000)!.events.length, 0);
  assert.equal(ingestMt5Market(previous, { ...changed, session: "f".repeat(32) }, start + 3000)!.events.length, 0);
});
