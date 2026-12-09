import assert from "node:assert/strict";
import test from "node:test";
import { liquiditySourceLabel, observedLiquidityEvents, orderBookObservation, parseJournalLiquidityObservation, venuePricePrecision } from "./liquidity-observation";
import { simulate } from "./simulation";
import type { Book } from "./types";

test("spread replay exposes an event only once its candle and measurements are visible", () => {
  const replay = simulate("EUR/USD", "spread", "1D");
  const books = replay.map(point => point.book);
  assert.deepEqual(observedLiquidityEvents(books.slice(0, 48), "1D", 5).filter(event => event.kind === "spread"), []);
  const event = observedLiquidityEvents(books.slice(0, 49), "1D", 5).find(event => event.kind === "spread");
  assert.ok(event);
  assert.equal(event.index, 48);
  assert.equal(event.chartTime, replay[48].candle.time);
  assert.equal(event.timestamp, books[48].source.timestamp);
  assert.equal(event.before, 0.00006);
  assert.equal(event.after, 0.00038);
  assert.equal(orderBookObservation(books[48])?.spread?.toFixed(5), event.after.toFixed(5));
});

test("depth and imbalance events report measured changes from comparable order books", () => {
  const prior = simulate("EUR/USD", "balanced", "1m")[0].book;
  const next: Book = { ...prior, source: { ...prior.source, timestamp: prior.source.timestamp + 60_000 }, bids: prior.bids.map(bid => ({ ...bid, quantity: bid.quantity / 5 })) };
  const events = observedLiquidityEvents([prior, next], "1m", 5);
  assert.deepEqual(events.map(event => event.kind), ["depth", "imbalance"]);
  assert.equal(events[0].side, "bid");
  assert.equal(events[0].before, orderBookObservation(prior)?.bid);
  assert.equal(events[0].after, orderBookObservation(next)?.bid);
  const closed: Book = { ...next, source: { ...next.source, marketStatus: "closed" }, bids: [], asks: [] };
  assert.equal(orderBookObservation(closed), null);
  assert.equal(orderBookObservation({ ...next, source: { ...next.source, freshness: "stale" } }), null);
  const oneSided = orderBookObservation({ ...next, asks: [] });
  assert.equal(oneSided?.spread, null);
  assert.equal(oneSided?.ask, 0);
  assert.equal(oneSided?.imbalance, 1);
  assert.deepEqual(observedLiquidityEvents([prior, closed], "1m", 5), []);
});

test("demo venue events are anchored to the chart bucket and stay distinct from fictional replay", () => {
  const [first] = simulate("EUR/USD", "balanced", "1m");
  const timestamp = first.book.source.timestamp + 65_000;
  const opening: Book = { ...first.book, source: { ...first.book.source, classification: "DEMO", environment: "demo", marketStatus: "open" } };
  const next: Book = { ...opening, source: { ...opening.source, timestamp }, asks: opening.asks.map(ask => ({ ...ask, price: ask.price + 0.001 })) };
  const precision = venuePricePrecision([opening, next]);
  assert.equal(precision, 5);
  const [event] = observedLiquidityEvents([opening, next], "1m", precision);
  assert.equal(event.timestamp, timestamp);
  assert.equal(event.chartTime, first.candle.time + 60);
  assert.match(liquiditySourceLabel("demo"), /Experimental venue data/);
  assert.match(liquiditySourceLabel("simulation"), /Fictional educational data/);
});

test("journal input rejects nonexistent simulation events and preserves the valid observation context", () => {
  const replay = simulate("XAU/USD", "spread", "5m");
  const now = Date.UTC(2026, 11, 5);
  const record = {
    id: "ab1876f2-9da3-4db8-99ad-07f845a91c41", mode: "simulation", symbol: "XAU/USD", scenario: "spread",
    timestamp: replay[48].book.source.timestamp, frame: "5m", event: { kind: "spread" }, note: " Check order size. ",
  };
  assert.deepEqual(parseJournalLiquidityObservation(record, now), { ...record, note: "Check order size." });
  assert.equal(parseJournalLiquidityObservation({ ...record, timestamp: replay[47].book.source.timestamp }, now), null);
  assert.equal(parseJournalLiquidityObservation({ ...record, note: " " }, now), null);
  assert.equal(parseJournalLiquidityObservation({ ...record, mode: "demo" }, now), null);
  assert.equal(parseJournalLiquidityObservation({ ...record, symbol: "constructor" }, now), null);
});
