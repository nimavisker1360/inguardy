// Run only on a migrated, disposable local PostgreSQL cluster. No live transport.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import db from "../src/lib/prisma";
import {
  action,
  billedRequest,
  settings,
  modelUsage,
} from "../src/server/ai/meter";
import { readAiAllowance } from "../src/server/ai/daily-quota";
import { generateOpenAiText } from "../src/server/ai/openai-client";
import { answerJournalQuestion } from "../src/server/ai/journal-chat-service";
import { visionPreview } from "../src/server/ai/chart-vision";
import { simulate } from "../src/server/ai/routing-access";
import { luna, sol, astra } from "../src/lib/ai-models";
import { columns } from "../src/lib/entitlements";
import { normalizeChart } from "../src/server/private-chart";
async function run() {
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(target.protocol, "postgresql:");
  assert.equal(target.host, "127.0.0.1:55438");
  assert.equal(target.username, "lab");
  assert.equal(target.pathname, "/router_test_ai");
  assert.equal(target.search + target.hash + target.password, "");
  assert.equal(target.href, process.env.DATABASE_URL);
  assert.equal(process.env.DIRECT_URL, process.env.DATABASE_URL);
  Object.assign(process.env, {
    OPENAI_API_KEY: "mock",
    OPENAI_MODEL: sol,
    AI_ROUTER_ENABLED: "true",
    AI_LUNA_ENABLED: "true",
    AI_ASTRA_ENABLED: "true",
    AI_VISION_ENABLED: "true",
    AI_ROUTER_SHADOW_MODE: "false",
  });
  const calls: string[] = [];
  let instructions = "";
  let responses: (number | string)[] = [];
  global.fetch = async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const model = JSON.parse(String(init?.body)).model;
    instructions = JSON.parse(String(init?.body)).instructions;
    calls.push(model);
    const item = responses.shift() ?? 200;
    if (item === "timeout")
      throw new DOMException("Mock timeout", "TimeoutError");
    return Response.json(
      {
        model: item === "missing-model" ? undefined : model,
        status: "completed",
        usage: {
          input_tokens: 200,
          output_tokens: 20,
          total_tokens: item === "wrong-total" ? 219 : 220,
        },
        output: [
          {
            type: "message",
            content: [
              { type: "output_text", text: item === "invalid" ? "" : "ok" },
            ],
          },
        ],
      },
      { status: typeof item === "number" ? item : 200 },
    );
  };
  const plan = await db.plan.findUniqueOrThrow({
    where: { slug: "FULL_PATH_365D" },
  });
  async function fixture() {
    const user = await db.user.create({
      data: {
        email: randomUUID() + "@example.invalid",
        name: "Router Lab",
        subscriptions: {
          create: {
            status: "ACTIVE",
            planId: plan.id,
            startedAt: new Date(Date.now() - 5000),
            expiresAt: new Date(Date.now() + 86400000),
          },
        },
      },
    });
    return user.id;
  }
  const userId = await fixture(),
    other = await fixture();
  const balance = async (id = userId) => (await readAiAllowance(id)).remaining;
  const starting = await balance();
  for (const sku of columns) {
    const d = await simulate(
      { prompt: "Summarize today's journal", maxOutput: 1200 },
      sku,
    );
    assert.equal(d.selected, luna);
    assert.equal(d.access, sku !== "FREE");
    assert.equal(
      d.availableCredits,
      sku === "FREE" ? 0 : sku.includes("365") ? 10 : 3,
    );
  }
  const count = await answerJournalQuestion({
    userId,
    language: "fa",
    messages: [{ role: "user", content: "تعداد معاملات امروز من چقدر است؟" }],
  });
  assert.match(count.answer, /· 0$/);
  assert.equal(calls.length, 0);
  const send = (
    key: string,
    deep = true,
    id = userId,
    approval?: number | null,
  ) =>
    billedRequest(
      new Request(
        approval === undefined
          ? "http://localhost/test"
          : "http://localhost/api/dashboard/ai-chat",
        {
          method: "POST",
          headers: { "Idempotency-Key": key },
        },
      ),
      async () => {
        try {
          if (approval != null) action()!.approvedCredits = approval;
          const value = await generateOpenAiText(
            [{ role: "user", text: "PRIVATE_SAMPLE" }],
            {
              feature: "AI Assistant",
              userId: id,
              systemInstruction: "private context",
              routing: deep
                ? { trades: 110, historyBytes: 68000, reasoning: "deep" }
                : {},
            },
          );
          return new Response(value);
        } catch (error) {
          if (approval !== undefined && !action()?.quote && !action()?.blocked)
            throw error;
          return new Response(null, { status: 502 });
        }
      },
    );
  responses = [429, "invalid", 200];
  const key = randomUUID();
  assert.equal((await send(key)).status, 200);
  assert.deepEqual(calls, [astra, sol, luna]);
  assert.equal(await balance(), starting - 1);
  const events = await db.aiUsageEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  assert.deepEqual(
    events.map((e) => e.status),
    ["FAILED", "FAILED", "SUCCESS"],
  );
  assert.ok(events.every((e) => Number(e.estimatedUsd) > 0));
  assert.equal((await send(key)).status, 409);
  assert.equal(calls.length, 3);
  const concurrent = randomUUID();
  const race = await Promise.all(
    Array.from({ length: 5 }, () => send(concurrent, false)),
  );
  assert.equal(race.filter((r) => r.ok).length, 1);
  assert.equal(calls.length, 4);
  assert.equal(await balance(), starting - 2);
  responses = ["timeout", 404, 200];
  assert.ok((await send(randomUUID())).ok);
  assert.deepEqual(calls.slice(-3), [astra, sol, luna]);
  assert.equal(await balance(), starting - 3);
  const before = calls.length;
  process.env.AI_ROUTER_SHADOW_MODE = "true";
  process.env.AI_LUNA_ENABLED = "false";
  const records: unknown[] = [];
  const info = console.info;
  try {
    console.info = (r) => records.push(r);
    assert.ok((await send(randomUUID(), false)).ok);
  } finally {
    console.info = info;
    process.env.AI_LUNA_ENABLED = "true";
    process.env.AI_ROUTER_SHADOW_MODE = "false";
  }
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1), sol);
  assert.deepEqual(
    records.map((r) => {
      const log = r as Record<string, unknown>;
      return [log.hypotheticalModel, log.executableModel, log.legacyModel];
    }),
    [[luna, sol, sol]],
  );
  assert.doesNotMatch(
    JSON.stringify(records),
    /PRIVATE_SAMPLE|private context/,
  );
  assert.equal(await balance(), starting - 4);
  const [saved] = await db.$queryRaw<
    { report: Record<string, unknown> }[]
  >`SELECT report FROM "AiRouterShadow" ORDER BY "recordedAt" DESC LIMIT 1`;
  assert.deepEqual(saved.report, records[0]);
  assert.equal(saved.report.actualCredits, 1);
  assert.equal(saved.report.estimatedCredits, 1);
  assert.equal(saved.report.actualLegacyCostUsd, 0.0006);
  assert.equal(saved.report.estimatedRouterCostUsd, 0.00003);
  assert.equal(saved.report.estimatedSavingsPercentage, 95);
  assert.ok(Number(saved.report.actualResponseLatencyMs) >= 0);
  assert.ok(Date.parse(String(saved.report.decisionTimestamp)));
  assert.doesNotMatch(
    JSON.stringify(saved.report),
    new RegExp(userId + "|PRIVATE_SAMPLE|private context|@example"),
  );
  const png = await sharp(
    Buffer.from(
      '<svg width="900" height="480"><rect width="900" height="480" fill="white"/><path d="M200 230L300 130L400 300L500 210" stroke="green" stroke-width="15" fill="none"/></svg>',
    ),
  )
    .png()
    .toBuffer();
  const bytes = await normalizeChart(png, "image/png");
  const ids = await Promise.all(
    [1, 2, 3].map(
      async () =>
        (await db.privateChart.create({ data: { userId, bytes } })).id,
    ),
  );
  const quote = await visionPreview(userId, ids.slice(0, 1), false);
  assert.equal(quote.quote.model, sol);
  assert.equal(quote.quote.paidEnabled, false);
  assert.equal(quote.quote.reason, "image-tokens-unverified");
  assert.equal(quote.facts, undefined);
  await assert.rejects(visionPreview(other, ids, true));
  const vision = await visionPreview(userId, ids, true);
  assert.equal(vision.quote.model, astra);
  assert.equal(vision.quote.paidEnabled, false);
  assert.equal(vision.quote.charged, 0);
  assert.equal(vision.estimates?.length, 12);
  assert.equal(vision.facts?.length, 3);
  assert.equal(await balance(), starting - 4);
  assert.equal(calls.length, before + 1);
  // Invalid attribution or inconsistent totals must not free an unknown-cost hold.
  const invalidUser = await fixture();
  for (const fault of ["missing-model", "wrong-total"]) {
    const beforeFault: number = calls.length;
    responses = [fault];
    assert.equal((await send(randomUUID(), false, invalidUser)).status, 502);
    assert.deepEqual(calls.slice(beforeFault), [luna]);
    assert.equal(await balance(invalidUser), starting);
  }
  const failed = await db.aiUsageEvent.findMany({
    where: { userId: invalidUser },
  });
  assert.equal(failed.length, 2);
  for (const e of failed) {
    assert.equal(e.status, "FAILED");
    assert.equal(e.providerStatus, "invalid");
    assert.equal(e.estimatedUsd, null);
    assert.ok(Number(e.holdUsd) > 0);
  }
  const journalUser = await fixture();
  const account = await db.tradingAccount.create({
    data: { userId: journalUser, name: "local test" },
  });
  const second = await db.tradingAccount.create({
    data: { userId: journalUser, name: "out of scope" },
  });
  const accountId = account.id;
  await db.timePreference.create({
    data: {
      userId: journalUser,
      mode: "manual",
      zone: "America/New_York",
      hourCycle: "24",
      dateFormat: "YYYY-MM-DD",
      seconds: false,
    },
  });
  for (const [id, stamp, symbol, pnl] of [
    [accountId, "2026-03-08T04:59:59Z", "BEFORE", -1],
    [accountId, "2026-03-08T05:00:00Z", "FIRST", 10],
    [accountId, "2026-03-09T03:59:59Z", "LAST", -5],
    [accountId, "2026-03-09T04:00:00Z", "AFTER", -1],
    [second.id, "2026-03-08T09:00:00Z", "OTHER", 10],
  ] as const) {
    await db.trade.create({
      data: {
        userId: journalUser,
        accountId: id,
        symbol,
        direction: "BUY",
        status: "CLOSED",
        openedAt: new Date(stamp),
        closedAt: new Date(stamp),
        profitLoss: pnl,
      },
    });
  }
  const ask = (content: string, owner = journalUser) =>
    answerJournalQuestion({
      userId: owner,
      accountId,
      language: "en",
      timeZone: "Asia/Tokyo",
      messages: [{ role: "user", content }],
    });
  for (const [date, tag] of [
    ["2026-03-08", "IN_SCOPE"],
    ["2026-03-09", "EXCLUDED"],
  ]) {
    const base = { userId: journalUser, date: new Date(date) };
    await db.dailyJournal.create({
      data: { ...base, todayFocus: "JOURNAL_" + tag },
    });
    await db.preTradeCheck.create({
      data: { ...base, mainReason: "CHECK_" + tag, mindset: {}, checklist: {} },
    });
  }
  const remainingBefore = await balance(journalUser);
  const beforeJournal = calls.length;
  const answer = await ask("نرخ برد ۲۰۲۶-۰۳-۰۸");
  assert.equal(answer.meta.totalTrades, 2);
  assert.match(answer.answer, /نرخ برد.*America\/New_York.* · 50%/);
  assert.match(
    (await ask("2026-03-08 有多少笔交易？")).answer,
    /交易笔数.* · 2/,
  );
  await assert.rejects(
    ask("How many trades today?", other),
    /account not found/,
  );
  assert.equal(calls.length, beforeJournal);
  assert.equal(await balance(journalUser), remainingBefore);
  const journalResult = await billedRequest(
    new Request("http://localhost/test", { method: "POST" }),
    async () => {
      const r = await ask("Resume mi diario del 2026-03-08");
      return new Response(r.answer);
    },
  );
  assert.ok(journalResult.ok);
  assert.match(instructions, /in Spanish/);
  assert.match(instructions, /FIRST/);
  assert.match(instructions, /LAST/);
  assert.match(instructions, /JOURNAL_IN_SCOPE/);
  assert.match(instructions, /CHECK_IN_SCOPE/);
  assert.doesNotMatch(instructions, /BEFORE|AFTER|OTHER|EXCLUDED/);
  const ctx = JSON.parse(instructions.split("PRIVATE JOURNAL CONTEXT:")[1]);
  assert.deepEqual(
    ctx.analytics.byHour
      .map((h: { hour: number }) => h.hour)
      .sort((a: number, b: number) => a - b),
    [0, 23],
  );
  assert.equal(ctx.analytics.byWeekday[0].weekday, "Sunday");
  assert.equal(calls.length, beforeJournal + 1);
  assert.equal(await balance(journalUser), remainingBefore - 1);
  const original = await settings();
  async function cap(userDayUsd: number | null) {
    const config = { ...original.config, userDayUsd };
    await db.$executeRaw`INSERT INTO "AiCostPolicy"(config,actor,reason,proposal) VALUES (${JSON.stringify(config)}::jsonb,'fixture','test fallback budget',${JSON.stringify(original.proposal)}::jsonb)`;
  }
  try {
    // Unknown usage must retain the entire Astra reservation. Only this fixture can use this DB.
    const [prior] = await db.$queryRaw<
      { held: number }[]
    >`SELECT "holdUsd"::float8 held FROM "AiUsageEvent" WHERE "userId"=${userId} AND model=${astra} AND status='FAILED' LIMIT 1`;
    await cap(prior.held);
    responses = ["timeout", 200];
    const n = calls.length;
    assert.equal((await send(randomUUID(), true, other)).status, 429);
    assert.deepEqual(calls.slice(n), [astra]);
    assert.equal(await balance(other), starting);
  } finally {
    await cap(original.config.userDayUsd ?? null);
  }
  const revise = async (config: typeof original.config) => {
    await db.$executeRaw`INSERT INTO "AiCostPolicy"(config,actor,reason,proposal) VALUES (${JSON.stringify(config)}::jsonb,'fixture','test model credit prices',${JSON.stringify(original.proposal)}::jsonb)`;
  };
  try {
    await revise({
      ...original.config,
      modelWeights: { "AI Assistant": { [astra]: 6, [sol]: 3, [luna]: 2 } },
    });
    const weighted = await fixture();
    const weightedKey = randomUUID();
    const reportFrom = new Date();
    const sim = await simulate(
      {
        prompt: "test",
        feature: "AI Assistant",
        trades: 110,
        historyBytes: 68000,
        reasoning: "deep",
        maxOutput: 1200,
      },
      plan.slug,
    );
    assert.equal(sim.requiredCredits, 6);
    assert.deepEqual(
      sim.comparison.map((m) => m.requiredCredits),
      [2, 3, 6],
    );
    await revise(original.config); // Existing subscriptions must retain their model rates.
    const offset: number = calls.length;
    responses = [429, 200];
    assert.ok((await send(weightedKey, true, weighted)).ok);
    assert.deepEqual(calls.slice(offset), [astra, sol]);
    const settlements = await db.aiUsageEvent.findMany({
      where: { userId: weighted },
      orderBy: { createdAt: "asc" },
    });
    assert.deepEqual(
      settlements.map((e) => [e.model, e.status, e.creditCost]),
      [
        [astra, "FAILED", 6],
        [sol, "SUCCESS", 3],
      ],
    );
    assert.equal(settlements[0].operationKey, settlements[1].operationKey);
    const usageReport = await modelUsage(reportFrom);
    assert.equal(usageReport.find((r) => r.model === astra)?.failed, 1);
    assert.equal(usageReport.find((r) => r.model === astra)?.credits, 0);
    assert.equal(usageReport.find((r) => r.model === sol)?.credits, 3);
    assert.equal(usageReport.find((r) => r.model === sol)?.fallbacks, 1);
    assert.equal(await balance(weighted), starting - 3);
    assert.equal(
      (await db.aiDailyUsage.findUniqueOrThrow({ where: { userId: weighted } }))
        .used,
      3,
    );
    responses = [500, 500, 500];
    assert.equal((await send(randomUUID(), true, weighted)).status, 502);
    assert.equal(await balance(weighted), starting - 3);
    assert.equal((await send(weightedKey, true, weighted)).status, 409);
    assert.equal(await balance(weighted), starting - 3);
  } finally {
    if ((await settings()).config.modelWeights) await revise(original.config);
  }
  try {
    await revise({
      ...original.config,
      matrix: {
        "AI Assistant": {
          [astra]: { advanced: 4 },
          [sol]: { advanced: 8 },
          [luna]: { advanced: 2, simple: 3 },
        },
      },
    });
    const owner = await fixture();
    const key = randomUUID();
    const offset = calls.length;
    await revise(original.config);
    for (const cap of [null, 0, 3]) {
      const r = await send(key, true, owner, cap);
      assert.equal(r.status, 428);
      assert.deepEqual(await r.json(), { model: astra, credits: 4 });
    }
    assert.equal(calls.length, offset);
    assert.equal(await balance(owner), starting);
    responses = [500, 200];
    assert.equal((await send(key, true, owner, 4)).status, 200);
    assert.deepEqual(calls.slice(offset), [astra, luna]);
    assert.equal(await balance(owner), starting - 2);
    const ledger = await db.aiUsageEvent.findMany({
      where: { userId: owner },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(ledger[0].policyRevision, ledger[1].policyRevision);
    assert.ok(ledger[0].policyRevision! < (await settings()).revision);
    assert.equal((await send(key, true, owner, 4)).status, 409);
    assert.equal(await balance(owner), starting - 2);
    assert.equal((await send(randomUUID(), false, owner, 3)).status, 200);
    assert.equal(await balance(owner), starting - 5);
    await revise({
      ...original.config,
      allowedModels: { "AI Assistant": [sol] },
    });
    assert.equal((await send(randomUUID(), false, owner, 1)).status, 200);
    assert.equal(calls.at(-1), sol);
    console.log(
      "PASS approval ceiling, immutable complexity pricing, expensive fallback exclusion, audit, shadow settlement, model allowlist",
    );
  } finally {
    await revise(original.config);
  }
  console.log(
    "PASS weighted settlement, full failure refund, purchase revision, DST, multilingual local and AI context, 9 plans, local, 3-model fallback, metering, timeout hold, race, duplicate, shadow, mock vision, owner and credit isolation",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
