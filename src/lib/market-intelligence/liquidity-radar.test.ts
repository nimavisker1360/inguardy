import assert from "node:assert/strict";
import test from "node:test";
import { observedLiquidityEvents } from "./liquidity-observation";
import { adjacentReplayEvents, advanceReplay, demoLiquidityStatus, replayStart, spreadDisplay } from "./liquidity-radar";
import { simulate, simulationInstruments } from "./simulation";
import type { Book, DemoFeed } from "./types";

test("the guide pauses on a measured change and reduced motion reaches the same candle", () => {
  const sequence = simulate("USD/JPY", "spread", "15m");
  const events = observedLiquidityEvents(sequence.map(point => point.book), "15m", 3);
  const start = replayStart(events, "spread");
  const last = sequence.length - 1;
  let normal = advanceReplay(start, last, events, true, false);
  assert.equal(normal.pause, false);
  while (!normal.pause) normal = advanceReplay(normal.step, last, events, true, false);
  assert.deepEqual(advanceReplay(start, last, events, true, true), normal);
  assert.equal(normal.event?.kind, "spread");
  assert.equal(normal.event.chartTime, sequence[normal.step].candle.time);
  assert.equal(normal.event.timestamp, sequence[normal.step].book.source.timestamp);
  assert.deepEqual(advanceReplay(last - 1, last, [], false, false), { step: last, event: undefined, pause: true });
  assert.deepEqual(advanceReplay(start, last, [], true, true), { step: last, event: undefined, pause: true });
});

test("event navigation keeps distinct events at the same replay time and supports seeks between events", () => {
  const sequence = simulate("EUR/USD", "withdrawal", "1m");
  const events = observedLiquidityEvents(sequence.map(point => point.book), "1m", 5);
  const first = events.find(event => events.filter(candidate => candidate.index === event.index).length > 1);
  assert.ok(first);
  const { next, previous } = adjacentReplayEvents(events, first.index, first);
  assert.equal(next?.timestamp, first.timestamp);
  assert.notEqual(next?.id, first.id);
  assert.equal(adjacentReplayEvents(events, next.index, next).previous, first);
  assert.ok(!previous || previous.index < first.index);
  assert.ok(adjacentReplayEvents(events, first.index - 1).next?.index === first.index);
  assert.equal(adjacentReplayEvents([], replayStart([])).next, undefined);
});

test("the spread uses instrument pip metadata or raw quote price units", () => {
  assert.deepEqual(spreadDisplay(0.00037999999, 5, simulationInstruments["EUR/USD"].pipSize), { value: 3.8, digits: 1, unit: "pips" });
  assert.deepEqual(spreadDisplay(0.038000001, 3, simulationInstruments["USD/JPY"].pipSize), { value: 3.8, digits: 1, unit: "pips" });
  assert.deepEqual(spreadDisplay(0.3799999, 2, simulationInstruments["XAU/USD"].pipSize), { value: 0.38, digits: 2, unit: "price" });
});

test("venue status prioritizes connection and freshness over retained historical data", () => {
  const [point] = simulate("EUR/USD", "balanced", "1m");
  const book: Book = { ...point.book, source: { ...point.book.source, provider: "LMAX Demo", classification: "DEMO", environment: "demo", marketStatus: "open" } };
  const feed: DemoFeed = { status: "Connected", books: [book], instruments: [] };
  assert.equal(demoLiquidityStatus(feed, "loading", book), "loading");
  assert.equal(demoLiquidityStatus(feed, "disconnected", book), "disconnected");
  assert.equal(demoLiquidityStatus(feed, "error", book), "error");
  assert.equal(demoLiquidityStatus({ ...feed, status: "Worker unavailable" }, "ready"), "unavailable");
  assert.equal(demoLiquidityStatus(feed, "ready", { ...book, source: { ...book.source, freshness: "stale" } }), "stale");
  assert.equal(demoLiquidityStatus(feed, "ready", { ...book, source: { ...book.source, marketStatus: "closed" } }), "closed");
  assert.equal(demoLiquidityStatus(feed, "ready"), "waiting");
  assert.equal(demoLiquidityStatus(feed, "ready", { ...book, bids: [], asks: [] }), "empty");
  assert.equal(demoLiquidityStatus(feed, "ready", { ...book, asks: [] }), "partial");
  assert.equal(demoLiquidityStatus(feed, "ready", book), "available");
  const oneSided: Book = { ...book, asks: [], source: { ...book.source, timestamp: book.source.timestamp + 1000 } };
  assert.deepEqual(observedLiquidityEvents([book, oneSided], "1m", 5), []);
});
