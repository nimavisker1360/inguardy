// Run only on a migrated, disposable local PostgreSQL cluster. No live transport.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import db from "../src/lib/prisma";
import { billedRequest, settings } from "../src/server/ai/meter";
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
  let responses: (number | string)[] = [];
  global.fetch = async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const model = JSON.parse(String(init?.body)).model;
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
  const send = (key: string, deep = true, id = userId) =>
    billedRequest(
      new Request("http://localhost/test", {
        method: "POST",
        headers: { "Idempotency-Key": key },
      }),
      async () => {
        try {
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
        } catch {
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
  const records: unknown[] = [];
  const info = console.info;
  try {
    console.info = (r) => records.push(r);
    assert.ok((await send(randomUUID(), false)).ok);
  } finally {
    console.info = info;
    process.env.AI_ROUTER_SHADOW_MODE = "false";
  }
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1), sol);
  assert.match(JSON.stringify(records), /gpt-6-luna/);
  assert.doesNotMatch(
    JSON.stringify(records),
    /PRIVATE_SAMPLE|private context/,
  );
  assert.equal(await balance(), starting - 4);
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
  const failed = await db.aiUsageEvent.findMany({ where: { userId: invalidUser } });
  assert.equal(failed.length, 2);
  for (const e of failed) {
    assert.equal(e.status, "FAILED");
    assert.equal(e.providerStatus, "invalid");
    assert.equal(e.estimatedUsd, null);
    assert.ok(Number(e.holdUsd) > 0);
  }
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
  console.log(
    "PASS 9 plans, local, 3-model fallback, metering, timeout hold, race, duplicate, shadow, mock vision, owner and credit isolation",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
