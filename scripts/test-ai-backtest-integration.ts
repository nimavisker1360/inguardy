// Run only against a disposable, fully migrated local test database with no other worker.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { prisma } from "../src/lib/prisma";
import { queueRun, readJob, changeJob, branchRun, processNextBacktestJob } from "../src/server/ai-backtest/jobs";
import { inspectBroker } from "../src/server/ai-backtest/broker";

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname) && /^\/inguardy_ai_test_[a-z0-9_]+$/.test(url.pathname));
  assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
  assert.equal(await prisma.aiBacktestJob.count({ where: { status: { in: ["queued", "running"] } } }), 0);
  const userId = randomUUID(),
    id = randomUUID(),
    accountId = randomUUID();
  const spec = {
    contractSize: 100,
    tickSize: 0.01,
    pointSize: 0.01,
    volumeMin: 0.01,
    volumeStep: 0.01,
    volumeMax: 100,
    quoteCurrency: "USD",
    accountCurrency: "USD",
    profitCurrency: "USD",
    baseCurrency: "XAU",
    marginCurrency: "USD",
    digits: 2,
    leverage: 100,
    tickValue: 1,
    calcMode: 2,
    chartMode: 0,
    swapMode: null,
    tripleDay: null,
    swapLong: null,
    swapShort: null,
    spreadPoints: 1,
    sessions: null,
  };
  const strategy = {
    indicators: [],
    longEntry: [[{ left: { type: "close" }, operator: "greaterThan", right: { type: "value", value: 99 } }]],
    shortEntry: [],
    exitRules: { long: [], short: [] },
    stopLoss: { unit: "price", value: 1 },
    takeProfit: { unit: "price", value: 2 },
    positionSizing: { type: "fixedLots", value: 0.1 },
    timezone: "UTC",
    session: null,
    maxTradesPerDay: 10,
    allowSameOpenReentry: false,
  };
  const source = { market: "crypto", symbol: "TEST", timeframe: "H1" };
  const candles = Array.from({ length: 96 }, (_, i) => ({
    time: new Date(Date.UTC(2024, 4, 31, i)).toISOString(),
    open: 100,
    high: 103,
    low: 100,
    close: 102,
    spreadPoints: 1,
    volume: 50,
  }));
  let reads = 0;
  const bridge = createServer(async (req, res) => {
    let buffer = "";
    for await (const chunk of req) buffer += chunk;
    const body = JSON.parse(buffer);
    assert.equal(body.operation, "backtest_history");
    assert.equal(body.password, undefined);
    assert.equal(req.headers["x-mt5-bridge-secret"], userId);
    const bars = candles.filter((c) => c.time >= body.from && c.time < body.to);
    if (bars.length) reads++;
    res.end(
      JSON.stringify({ ...body, ok: true, clock: "UTC", historyVersion: 2, spec, symbols: ["TEST"], candles: bars }),
    );
  });
  bridge.listen(0, "127.0.0.1");
  await once(bridge, "listening");
  const address = bridge.address();
  assert.ok(address && typeof address !== "string");
  process.env.MT5_BRIDGE_URL = "http://127.0.0.1:" + address.port;
  process.env.MT5_BRIDGE_SECRET = userId;
  try {
    await prisma.user.create({
      data: { id: userId, email: userId + "@example.invalid", name: "AI verification", emailVerified: true,
        subscriptions:{create:{planId:(await prisma.plan.findUniqueOrThrow({where:{slug:"FULL_PATH_365D"}})).id,
          status:"ACTIVE",startedAt:new Date(Date.now()-10000),expiresAt:new Date(Date.now()+86400000)}} },
    });
    await prisma.tradingAccount.create({
      data: {
        id: accountId,
        userId,
        platform: "MT5",
        balance: 10000,
        name: "Fixture",
        directConnection: {
          create: {
            userId,
            platform: "MT5",
            server: "test",
            login: "1234",
            credentialEncrypted: "unused",
            enabled: true,
            historyStartAt: new Date(),
          },
        },
      },
    });
    await assert.rejects(inspectBroker("other", accountId, "TEST", "H1", "2024-06-01"));
    await prisma.aiBacktestJob.create({
      data: {
        id,
        userId,
        status: "completed",
        kind: "extract",
        requestKey: id,
        input: { originalText: "Controlled integration", request: { source, language: "en" } },
        output: {
          ...strategy,
          detectedLanguage: "en",
          assumptions: [],
          unsupportedConcepts: [],
          unresolvedQuestions: [],
        },
      },
    });
    const settings = {
      ...source,
      dataSource: { kind: "mt5", accountId },
      instrument: null,
      startDate: "2024-06-01",
      endDate: "2024-06-01",
      outOfSample: { startDate: "2024-06-02", endDate: "2024-06-02" },
      initialCapital: 10000,
      accountCurrency: "USD",
      priceBasis: "bid",
      spreadMode: "historical",
      spread: 0,
      slippage: 0,
      commission: 1,
      quoteToAccountRate: null,
      marketClosures: [],
      customMarketHours: null,
    };
    const input = { settings, strategy, approved: true, extractionId: id, csv: null };
    const [a, b] = await Promise.all([queueRun(userId, input), queueRun(userId, input)]);
    assert.equal(a.id, b.id);
    const opts = { page: 0, evaluation: false, trade: null };
    await assert.rejects(readJob("other", a.id, opts));
    await assert.rejects(changeJob("other", a.id, "cancel"));
    await changeJob(userId, a.id, "cancel");
    await changeJob(userId, a.id, "retry");
    await processNextBacktestJob();
    const main = await readJob(userId, a.id, opts);
    assert.ok(typeof main === "object" && "result" in main && main.result);
    assert.equal(main.result.metrics.count, 10);
    assert.equal(main.result.hasEvaluation, true);
    const initial = reads;
    assert.ok(initial > 0);
    const next = await queueRun(userId, { ...input, settings: { ...settings, initialCapital: 20000 } });
    await processNextBacktestJob();
    assert.equal(reads, initial);
    assert.equal((await prisma.aiBacktestJob.findUniqueOrThrow({ where: { id: next.id } })).status, "completed");
    const variant = await branchRun(userId, a.id, "target");
    await processNextBacktestJob();
    const v = await readJob(userId, variant.id, opts);
    assert.ok(typeof v === "object" && "result" in v && v.result);
    assert.equal(main.result.dataVersion, v.result.dataVersion);
    assert.equal(v.rules.takeProfit?.value, 1.5);
    assert.equal(main.rules.takeProfit?.value, 2);
    const csv = await readJob(userId, a.id, { ...opts, csv: true, sort: "best" });
    assert.ok(typeof csv === "string" && csv.split("\r\n").length === 11);
    console.log("Passed isolated queue, ownership, retry, snapshot, cache, evaluation and CSV checks.");
  } finally {
    bridge.close();
  }
}
main().finally(() => prisma.$disconnect());
