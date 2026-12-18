// Isolated Postgres only. Every model response is synthetic. No network requests.
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import db from "../src/lib/prisma";
import {
  settings,
  billedRequest,
  billedJob,
  closeExpired,
  finishScope,
  settle,
  totals,
  invalidResult,
} from "../src/server/ai/meter";
import {
  claimAiRequest,
  readAiAllowance,
  windowAt,
} from "../src/server/ai/daily-quota";
import { generateOpenAiText } from "../src/server/ai/openai-client";
import { type CostConfig, sol } from "../src/lib/ai-cost";
async function run() {
  const name = "inguardy_credits_history_r1";
  for (const k of ["DATABASE_URL", "DIRECT_URL"]) {
    const u = new URL(process.env[k]!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(u.hostname) &&
        u.pathname === "/" + name,
    );
  }
  assert.equal(
    (await db.$queryRaw<{ n: string }[]>`SELECT current_database() n`)[0].n,
    name,
  );
  process.env.OPENAI_API_KEY = "mock";
  process.env.OPENAI_MODEL = sol;
  const original = await settings();
  const save = async (config: CostConfig) => {
    await db.$executeRaw`INSERT INTO "AiCostPolicy"(config,actor,reason,proposal) VALUES (${JSON.stringify(config)}::jsonb,'qa','isolated test',${JSON.stringify(original.proposal)}::jsonb)`;
  };
  const make = async (slug = "COACH_30D") => {
    const p = await db.plan.findUniqueOrThrow({ where: { slug } });
    const u = await db.user.create({
      data: {
        name: "AI lab",
        email: randomUUID() + "@example.invalid",
        emailVerified: true,
      },
    });
    await db.subscription.create({
      data: {
        userId: u.id,
        planId: p.id,
        status: p.isTrial ? "TRIAL" : "ACTIVE",
        startedAt: new Date(Date.now() - 5000),
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    return u.id;
  };
  const inspect = async (id: string) => (await readAiAllowance(id)).remaining;
  let calls = 0,
    mode = "completed";
  globalThis.fetch = async (_input, init) => {
    calls++;
    const data = JSON.parse(String(init?.body));
    assert.equal(data.store, false);
    assert.equal(data.service_tier, "default");
    if (mode === "timeout") throw Error("simulated local timeout");
    return Response.json(
      {
        model: sol,
        status: mode,
        usage: {
          input_tokens: 3727,
          output_tokens: 1049,
          input_tokens_details: { cached_tokens: 0 },
        },
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "valid" }],
          },
        ],
      },
      { status: mode === "error" ? 502 : 200 },
    );
  };
  const model = (id: string, feature = "AI Assistant") =>
    generateOpenAiText([{ role: "user", text: "private text never logged" }], {
      userId: id,
      feature,
      systemInstruction: "test",
    });
  const send = (
    id: string,
    key: string = randomUUID(),
    feature = "AI Assistant",
    delivery = "success",
  ) =>
    billedRequest(
      new Request("http://localhost/action", {
        method: "POST",
        headers: { "Idempotency-Key": key },
      }),
      async () => {
        try {
          await model(id, feature);
          if (delivery === "computed") invalidResult();
          return new Response(null, {
            status: delivery === "failed" ? 500 : 200,
          });
        } catch {
          return new Response(null, { status: 503 });
        }
      },
    );
  const w = await windowAt(db, "Asia/Tehran");
  const spent = async () => totals(db, w);
  const baseline = original.config;
  try {
    const u = await make();
    assert.equal(await inspect(u), 3);
    await assert.rejects(model(u));
    await assert.rejects(claimAiRequest({ userId: u, scheduled: true }));
    assert.equal(calls, 0);
    const at = await spent();
    for (const m of ["error", "incomplete", "timeout"]) {
      mode = m;
      await send(u, "retry");
      assert.equal(await inspect(u), 3);
    }
    mode = "completed";
    await send(u, "retry", "AI Assistant", "failed");
    await send(u, "retry", "AI Assistant", "computed");
    assert.equal(await inspect(u), 3);
    const t = await spent();
    assert.ok(Math.abs(t.month - at.month - 4 * 0.017944) < 1e-8);
    assert.equal(t.failed - at.failed, 5);
    assert.equal(t.unknown - at.unknown, 1);
    assert.ok(t.heldMonth > at.heldMonth);
    const same = await Promise.all(
      Array.from({ length: 5 }, () => send(u, "retry")),
    );
    assert.equal(same.filter((x) => x.ok).length, 1);
    assert.equal(await inspect(u), 2);
    assert.equal(calls, 6);
    const ids = await db.aiUsageEvent.findMany({
      where: { userId: u },
      select: { id: true, status: true },
    });
    const success = ids.find((x) => x.status === "SUCCESS")!;
    await settle(db, success.id, false);
    assert.equal(await inspect(u), 2);
    console.log(
      "passed failure release, provider costs, status, retry and duplicate settlement",
    );
    const multi = await Promise.all(Array.from({ length: 7 }, () => send(u)));
    assert.equal(multi.filter((x) => x.ok).length, 2);
    assert.equal(await inspect(u), 0);
    const anonymousKey = await make();
    const resubmit = (body: string) =>
      billedRequest(
        new Request("http://localhost/review", { method: "POST", body }),
        async () => {
          try {
            await generateOpenAiText([{ role: "user", text: randomUUID() }], {
              userId: anonymousKey,
              feature: "AI Assistant",
              systemInstruction: "lab",
            });
            return new Response("ok");
          } catch {
            return new Response(null, { status: 503 });
          }
        },
      );
    assert.equal((await resubmit("first")).status, 200);
    assert.equal((await resubmit("first")).status, 409);
    assert.equal((await resubmit("second")).status, 200);
    assert.equal(await inspect(anonymousKey), 1);
    const jobs = await make();
    const key = randomUUID();
    const execute = async (ok: boolean) =>
      billedJob(key, async (a) => {
        try {
          await model(jobs, "AI Backtest");
        } finally {
          await finishScope(a, ok);
        }
      });
    await execute(false);
    assert.equal(await inspect(jobs), 3);
    await execute(true);
    await assert.rejects(execute(true));
    assert.equal(await inspect(jobs), 2);
    const trial = await make("trial");
    assert.equal(await inspect(trial), 1);
    await send(trial, "retry", "AI Assistant", "failed");
    assert.equal(await inspect(trial), 1);
    await send(trial, "retry");
    assert.equal(await inspect(trial), 0);
    const stale = await make();
    const reserved = await claimAiRequest({
      userId: stale,
      feature: "AI Assistant",
    });
    await db.aiUsageEvent.update({
      where: { id: reserved },
      data: { createdAt: new Date(Date.now() - 800000) },
    });
    await closeExpired(db);
    assert.equal(await inspect(stale), 3);
    console.log("passed concurrency, job replays, trial, recovery");
    const cfg = {
      ...baseline,
      weights: { ...baseline.weights, "AI Assistant": 2 },
      expensiveDaily: 1,
    };
    const pending = await db.user.create({
      data: {
        name: "Test",
        email: randomUUID() + "@example.invalid",
        emailVerified: true,
      },
    });
    const plan = await db.plan.findUniqueOrThrow({
      where: { slug: "COACH_30D" },
    });
    const order = await db.checkoutOrder.create({
      data: {
        userId: pending.id,
        planId: plan.id,
        planName: plan.name,
        durationDays: 30,
        original: 49,
        total: 49,
        discount: 0,
        currency: "USD",
      },
    });
    await save(cfg);
    const term = await db.subscription.create({
      data: {
        userId: pending.id,
        planId: plan.id,
        startedAt: new Date(Date.now() - 5000),
        expiresAt: new Date(Date.now() + 86400000),
        status: "ACTIVE",
      },
    });
    const attemptRow = await db.checkoutAttempt.create({
      data: {
        orderId: order.id,
        provider: "fixture",
        environment: "test",
        payCurrency: "usd",
        network: "test",
        fixedRate: true,
        status: "finished",
        nextCheck: null,
      },
    });
    await db.checkoutOrder.update({
      where: { id: order.id },
      data: {
        fulfilledBy: attemptRow.id,
        subscriptionId: term.id,
        fulfilledAt: new Date(),
      },
    });
    assert.equal(
      (await readAiAllowance(pending.id)).weights?.["AI Assistant"],
      1,
    );
    assert.ok((await send(pending.id)).ok);
    assert.equal(await inspect(pending.id), 2);
    const fresh = await make();
    assert.equal((await readAiAllowance(u)).weights?.["AI Assistant"], 1);
    assert.equal((await readAiAllowance(fresh)).weights?.["AI Assistant"], 2);
    const weighted = await Promise.all([send(fresh), send(fresh)]);
    assert.equal(weighted.filter((x) => x.ok).length, 1);
    assert.equal(await inspect(fresh), 1);
    const clock = (mode: string) =>
      db.aiQuotaPolicy.create({
        data: { mode, zone: "Asia/Tehran", actorId: u },
      });
    try {
      await clock("rolling");
      const roll = await readAiAllowance(fresh);
      assert.equal(roll.remaining, 1);
      assert.ok(roll.resetAt && Date.parse(roll.resetAt) > Date.now());
      await clock("monthly");
      const month = await readAiAllowance(fresh);
      assert.equal(month.remaining, w.days * 3 - 2);
      assert.equal(month.resetAt, w.nextMonth.toISOString());
    } finally {
      await clock("fixed");
    }
    console.log("passed pending order protection, rolling and monthly windows");
    const costly = await make();
    assert.ok((await send(costly, randomUUID(), "AI Backtest")).ok);
    assert.equal(
      (await send(costly, randomUUID(), "Create with AI")).status,
      429,
    );
    assert.equal(await inspect(costly), 2);
    console.log(
      "passed weighted debit, frozen prices and separate high-cost cap",
    );
    for (const cap of ["monthUsd", "dayUsd", "userDayUsd", "userMonthUsd"]) {
      await save({ ...baseline, [cap]: 0 });
      const before: number = calls;
      assert.equal((await send(costly)).status, 429);
      assert.equal(calls, before);
      assert.equal(await inspect(costly), 2);
    }
    const first = await make(),
      second = await make();
    const start = await spent();
    await save({ ...baseline, dayUsd: start.today + start.heldDay + 0.012 });
    const attempt = (userId: string) =>
      claimAiRequest({
        userId,
        feature: "AI Assistant",
        meter: { key: randomUUID(), model: sol, hold: 0.01, temporary: false },
      });
    const budget = await Promise.allSettled([attempt(first), attempt(second)]);
    assert.equal(budget.filter((r) => r.status === "fulfilled").length, 1);
    const [row] = await db.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::int n FROM "AiUsageEvent" e WHERE e::text LIKE '%private text never logged%'`;
    assert.equal(row.n, 0);
    console.log(
      "passed shared budget race, daily and monthly caps, private content exclusion",
    );
  } finally {
    await save(original.config);
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
