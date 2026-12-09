import assert from "node:assert/strict";
import test from "node:test";
import { demoBook, demoInstruments, LmaxRest } from "./lmax";

const catalog = demoInstruments([
  { instrument_id: "eur-usd", symbol: "EUR/USD", unit_of_measure: "EUR", ticker_enabled: true },
  { instrument_id: "xau-usd", symbol: "XAU/USD", unit_of_measure: "XAU", ticker_enabled: false },
  { instrument_id: "../../invalid", symbol: "fixture" },
]);
const fixture = {
  instrument_id: "eur-usd", timestamp: new Date(Date.now() - 1000).toISOString(), status: "OPEN",
  bids: [{ price: "1.1111", quantity: "100" }, { price: "1.1112", quantity: "200" }],
  asks: [{ price: "1.1113", quantity: "170" }],
};

test("LMAX normalizes discovered instruments and retains demo provenance and zero-depth closure", () => {
  assert.deepEqual(catalog.map(item => item.id), ["eur-usd", "xau-usd"]);
  assert.equal(catalog[1].ticker, false);
  const book = demoBook(fixture, catalog);
  assert.equal(book?.source.classification, "DEMO");
  assert.equal(book?.unit, "EUR");
  assert.equal(book?.bids[0].price, 1.1112);
  const closed = demoBook({ ...fixture, status: "CLOSED" }, catalog);
  assert.equal(closed?.source.marketStatus, "closed");
  assert.deepEqual(closed?.bids, []);
  assert.equal(demoBook({ ...fixture, status: "MAINTENANCE" }, catalog), null);
  assert.equal(demoBook({ ...fixture, timestamp: "invalid" }, catalog), null);
  assert.equal(demoBook({ ...fixture, asks: [{ price: "1.1", quantity: 10 }] }, catalog), null);
});

test("LMAX REST queues concurrent calls at least one second apart", async context => {
  const starts: number[] = [];
  context.mock.method(globalThis, "fetch", async () => {
    starts.push(Date.now());
    return new Response(null, { status: 204 });
  });
  const client = new LmaxRest();
  assert.deepEqual(await Promise.all([client.read("instruments"), client.read("orderbook/eur-usd"), client.read("ticker/eur-usd")]), [null, null, null]);
  assert.ok(starts[1] - starts[0] >= 1000 && starts[2] - starts[1] >= 1000);
});
