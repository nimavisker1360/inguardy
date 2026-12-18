// Local PostgreSQL only. Exercise real archive bars through a counting test transport without calling an API.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { defaultEntry, defaults } from "../src/lib/market-history";
import { TwelveDataProvider } from "../src/server/market/central";
import type { Window } from "../src/server/market/history-quality";
import { enqueue, processNextSync } from "../src/server/market/sync";
async function run() {
  const url = new URL(process.env.DATABASE_URL!);
  assert(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.includes("_test_"));
  const start = Date.parse("2026-09-24T07:00:00Z"),
    end = start + 3600000;
  const e = defaultEntry("BTCUSD", "twelve");
  e.frames = ["M1"];
  const version = randomUUID();
  const c = structuredClone(defaults);
  c.twelve = { ...defaults.reference, temporary: true, storage: false, ttl: 120 };
  const w = { start, end, frame: "M1" as const };
  const calls: Window[] = [];
  class TestTransport extends TwelveDataProvider {
    async download(piece: Window) {
      calls.push(piece);
      const rows = await prisma.replayReferenceCandle.findMany({
        where: {
          dataset: "sepaul-btcusd-8a133f5",
          symbol: "BTCUSD",
          timeframe: "M1",
          time: { gte: new Date(piece.start), lt: new Date(piece.end) },
        },
        orderBy: { time: "asc" },
      });
      return rows.map(({ open, high, low, close, time }) => ({ open, high, low, close, time: time.toISOString() }));
    }
  }
  const read = () => new TestTransport({ c, e, version }).getHistoricalCandles(w, async () => {});
  const all = await Promise.all(Array.from({ length: 100 }, read));
  assert(all.every((a) => a.length === 60));
  assert.equal(calls.length, 1);
  const where = { dataVersion: version };
  assert.equal(await prisma.historicalCandle.count({ where: { ...where, expiresAt: { gt: new Date() } } }), 60);
  await read();
  assert.equal(calls.length, 1);
  await prisma.historicalCandle.updateMany({
    where: { ...where, timestamp: new Date(start + 60000) },
    data: { expiresAt: new Date(0) },
  });
  await read();
  assert.deepEqual(calls[1], { ...w, start: start + 60000, end: start + 120000 });
  assert.equal(await prisma.historicalCandle.count({ where }), 60);
  const failing = new TestTransport({ c, e, version: randomUUID() });
  failing.download = async () => {
    throw Error("Provider unavailable");
  };
  await assert.rejects(
    failing.getHistoricalCandles(w, async () => {}),
    /unavailable/,
  );
  const job = () => enqueue(defaults.entries[0], "M5", start, end, "validate");
  const [one, two] = await Promise.all([job(), job()]);
  assert.equal(one.id, two.id);
  await prisma.marketDataSyncJob.update({
    where: { id: one.id },
    data: { status: "running", leaseUntil: new Date(0), attempt: 1 },
  });
  await Promise.all([processNextSync(), processNextSync()]);
  const completed = await prisma.marketDataSyncJob.findUniqueOrThrow({ where: { id: one.id } });
  assert.equal(completed.status, "completed");
  assert.equal(completed.attempt, 2);
  console.log(
    "PASS 100 concurrent reads, 1 download, warm cache 0, single expired slot repair, outage, job deduplication and lease recovery",
  );
}
run().finally(() => prisma.$disconnect());
