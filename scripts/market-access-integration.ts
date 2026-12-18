// Disposable QA database only. Run the actual worker on archived candles with no provider calls.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import db from "../src/lib/prisma";
import { readAiAllowance } from "../src/server/ai/daily-quota";
import { offers, authorize } from "../src/server/market/policy";
import { MarketDataService } from "../src/server/market/history-service";
import { selectOffer, frameRange } from "../src/lib/market-history";
import { getUserEntitlements } from "../src/server/entitlements";
import { overview } from "../src/server/ai-backtest/allowance";
import {
  branchRun,
  compareFrame,
  processNextBacktestJob,
  readJob,
  changeJob,
} from "../src/server/ai-backtest/jobs";
import {
  rulesSchema,
  engineVersion,
  type Settings,
} from "../src/lib/ai-backtest/rules";
import { rangeStudy } from "../src/lib/market-intelligence/archive-radar";
async function main() {
  const name = "inguardy_markets_1217_r1";
  const u = new URL(process.env.DATABASE_URL!);
  assert.ok(
    ["localhost", "127.0.0.1"].includes(u.hostname) &&
      u.pathname === "/" + name,
  );
  assert.equal(
    (await db.$queryRaw<{ db: string }[]>`select current_database() db`)[0].db,
    name,
  );
  globalThis.fetch = async () => {
    throw Error("External calls prohibited");
  };
  assert.equal(
    await db.aiBacktestJob.count({
      where: { status: { in: ["queued", "running"] } },
    }),
    0,
  );
  async function make(slug?: string) {
    const { id } = await db.user.create({
      data: {
        name: "market access QA",
        email: randomUUID() + "@example.invalid",
        emailVerified: true,
      },
    });
    if (slug) {
      const p = await db.plan.findUniqueOrThrow({ where: { slug } });
      await db.subscription.create({
        data: {
          userId: id,
          planId: p.id,
          status: "ACTIVE",
          startedAt: new Date(Date.now() - 5000),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
    }
    return id;
  }
  const free = await make(),
    coach = await make("COACH_30D"),
    full = await make("FULL_PATH_30D");
  assert.equal((await getUserEntitlements(free)).rights.radar.mode, "limited");
  assert.equal((await overview(free)).remaining, 0);
  assert.equal((await overview(full)).remaining, 50);
  assert.equal((await overview(coach)).remaining, 20);
  const start = performance.now();
  const list = await offers(coach);
  const gold = list.find((o) => o.symbol === "XAUUSD")!;
  assert.equal(gold.first, "2025-10-01");
  assert.equal(frameRange(gold, "M1").first, "2026-06-01");
  assert.equal(list.find((x) => x.symbol === "BTCUSD")!.first, "2026-07-20");
  const fullGold = (await offers(full)).find((x) => x.symbol === "XAUUSD")!;
  assert.equal(fullGold.first, "2021-10-01");
  console.log(
    "passed offers & plan levels ms",
    Math.round(performance.now() - start),
  );
  const setup = selectOffer(
    { initialCapital: 10000 } as Settings,
    fullGold,
    "M5",
  );
  const prior = { ...setup, startDate: "2023-08-01", endDate: "2023-08-02" };
  await assert.rejects(authorize(prior, coach));
  await authorize(prior, full);
  const today = Date.parse("2026-09-30");
  const snapshot = await (
    await MarketDataService.shared(setup, full)
  ).read(
    { frame: "M5", start: today, end: today + 86400000 },
    async () => {},
    true,
  );
  assert.equal(snapshot.missing, 0);
  assert.equal(rangeStudy(snapshot.bars, true).length, 3);
  assert.equal(rangeStudy(snapshot.bars, false).length, 1);
  const gap = await MarketDataService.preview(full, {
    ...setup,
    startDate: "2026-09-13",
    endDate: "2026-09-13",
  });
  assert.ok(!gap.ready && gap.missing > 0);
  const rules = rulesSchema.parse({
    ...setup,
    startDate: "2026-08-03",
    endDate: "2026-08-28",
    schemaVersion: 1,
    originalText: "QA",
    detectedLanguage: "English",
    timezone: "UTC",
    session: null,
    indicators: [],
    longEntry: [
      [
        {
          left: { type: "close" },
          operator: "greaterThan",
          right: { type: "value", value: 0 },
        },
      ],
    ],
    shortEntry: [],
    exitRules: { long: [], short: [] },
    stopLoss: { unit: "tick", value: 400 },
    takeProfit: { unit: "R", value: 2 },
    positionSizing: { type: "fixedLots", value: 0.01 },
    entryTiming: "nextOpenAfterClose",
    orderType: "market",
    maxTradesPerDay: 5,
    maxConcurrentPositions: 1,
    assumptions: [],
    unresolvedQuestions: [],
    unsupportedConcepts: [],
  });
  const seed = async (userId: string, age = 48) =>
    db.aiBacktestJob.create({
      data: {
        id: randomUUID(),
        userId,
        kind: "run",
        status: "completed",
        requestKey: randomUUID(),
        createdAt: new Date(Date.now() - age * 3600000),
        input: { engineVersion, rules, extractionId: randomUUID() },
        output: { dataset: { main: { candles: [] } } },
      },
    });
  const a = await seed(coach),
    b = await seed(full);
  await assert.rejects(compareFrame(coach, a.id, "M15"));
  await assert.rejects(branchRun(coach, a.id, "optimize"));
  await assert.rejects(compareFrame(full, a.id, "M15"));
  await assert.rejects(branchRun(free, a.id, "repeat"));
  const before = (await readAiAllowance(full)).remaining;
  const execute = async (id: string) => {
    const begin = performance.now();
    assert.ok(await processNextBacktestJob());
    const r = await db.aiBacktestJob.findUniqueOrThrow({ where: { id } });
    assert.equal(r.status, "completed", r.error || "worker failed");
    const result = await readJob(full, id, {
      trade: null,
      evaluation: false,
      page: 0,
    });
    assert.ok(
      typeof result === "object" &&
        "result" in result &&
        result.result?.research,
    );
    assert.ok(result.result.metrics.count>0)
    console.log(
      "passed archive replay",
      result.rules.timeframe,
      result.result.testBars,
      "bars",
      result.result.metrics.count,
      "trades",
      Math.round(performance.now() - begin),
      "ms",
    );
    return result;
  };
  const pair = await Promise.all(
    Array.from({ length: 4 }, () => compareFrame(full, b.id, "M15")),
  );
  assert.equal(new Set(pair.map((x) => x.id)).size, 1);
  await execute(pair[0].id);
  const second = await compareFrame(full, pair[0].id, "M5");
  await execute(second.id);
  const opt = await branchRun(full, second.id, "optimize");
  const result = await execute(opt.id);
  assert.ok(result.result?.validation?.stress.length === 4);
  assert.equal(result.result?.validation?.walk.length,3);
  assert.equal((await readAiAllowance(full)).remaining, before);
  assert.equal((await overview(full)).remaining, 47);
  const parents = await Promise.all(
    Array.from({ length: 6 }, () => seed(coach)),
  );
  for (let i = 0; i < 19; i++) await seed(coach, 1);
  const race = await Promise.allSettled(
    parents.map((x) => branchRun(coach, x.id, "repeat")),
  );
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await overview(coach)).remaining, 0);
  const held = race.find((x) => x.status === "fulfilled")!;
  if (held.status === "fulfilled")
    await changeJob(coach, held.value.id, "cancel");
  const failed = await db.aiBacktestJob.update({
    where: { id: a.id },
    data: { status: "failed" },
  });
  await assert.rejects(changeJob(coach, failed.id, "retry"));
  const old = await db.aiBacktestJob.findFirstOrThrow({
    where: { userId: coach, status: "completed" },
    orderBy: { createdAt: "desc" },
  });
  await db.aiBacktestJob.update({
    where: { id: old.id },
    data: { createdAt: new Date(Date.now() - 86401000) },
  });
  assert.equal((await overview(coach)).remaining, 1);
  await changeJob(coach, failed.id, "retry");
  assert.equal((await overview(coach)).remaining, 0);
  await changeJob(coach, failed.id, "cancel");
  console.log(
    "passed concurrency 1/6, duplicate 1/4, rolling expiry, retries, zero AI debit, memory MiB",
    Math.round(process.memoryUsage().rss / 1048576),
  );
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
