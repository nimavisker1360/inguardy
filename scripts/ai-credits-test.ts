import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import db from "../src/lib/prisma";
import { readAiAllowance, claimAiRequest, AiQuotaError, finishAiRequest } from "../src/server/ai/daily-quota";
import { billedRequest } from "../src/server/ai/meter";
import { generateOpenAiText } from "../src/server/ai/openai-client";
import { startRun } from "../src/lib/checklists/repository";

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/credits_test");
  assert.equal(url.port, "56439");
  const stamp = randomUUID();
  const expiresAt = new Date(Date.now() + 86400000);
  async function setup(kind: string) {
    const plan = await db.plan.create({
      data: {
        name: "Credit " + kind,
        slug: stamp + kind,
        aiAnalysis: kind !== "zero",
        aiUnlimited: kind === "unlimited",
        isTrial: kind === "trial",
        priceUSDT: 10,
        durationDays: 30,
      },
    });
    const data = {
      planId: plan.id,
      startedAt: new Date(),
      expiresAt,
      status: kind === "trial" ? ("TRIAL" as const) : ("ACTIVE" as const),
    };
    if (kind === "legacy") {
      await db.subscription.create({ data: { ...data, userId: "legacy" } });
      return "legacy";
    }
    const user = await db.user.create({
      data: {
        name: kind,
        email: stamp + kind + "@example.invalid",
        emailVerified: true,
        accountSetupPromptHandledAt: new Date(),
        role: kind === "admin" ? "ADMIN" : "USER",
        subscriptions: { create: data },
        sessions: { create: { token: randomUUID(), expiresAt } },
      },
    });
    return user.id;
  }
  const legacy = await db.user.findUnique({ where: { id: "legacy" } });
  if (legacy) {
    if (!(await db.subscription.count({ where: { userId: "legacy" } }))) await setup("legacy");
    assert.equal((await readAiAllowance("legacy")).remaining, 1);
    console.log("PASS pre-migration account and daily counter");
  }
  await setup("admin");
  const owner = await setup("member");
  const userId = await setup("concurrent");
  const annual = await setup("annual");
  const sub = await db.subscription.findFirstOrThrow({ where: { userId: annual } });
  await db.plan.update({ where: { id: sub.planId }, data: { durationDays: 365, priceUSDT: 90 } });
  assert.equal((await readAiAllowance(annual)).limit, 3);
  const paid = await db.payment.create({
    data: { userId: annual, planId: sub.planId, amount: 90, walletAddress: "test-only", status: "CONFIRMED" },
  });
  await db.subscription.update({
    where: { id: sub.id },
    data: { paymentId: paid.id, expiresAt: new Date(+sub.startedAt + 365 * 86400000) },
  });
  assert.equal((await readAiAllowance(annual)).limit, 10);
  console.log("PASS annual credits require a paid and confirmed full year");
  const first = await readAiAllowance(userId);
  assert.equal(first.limit, 3);
  assert.equal(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(first.resetAt!)),
    "23:30",
  );
  const f = global.fetch;
  let calls = 0,denied=0;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  const timeout=setTimeout(release,8000);
  process.env.OPENAI_API_KEY = "offline-test";
  global.fetch = async () => {
    const order=++calls;
    await gate;
    return order === 1
      ? new Response("", { status: 500 })
      : Response.json({
          status: "completed",
          usage: { input_tokens: 50, output_tokens: 10 },
          output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }],
        });
  };
  try {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, async () => {
        const req=new Request("http://localhost/credits",{method:"POST",headers:{"Idempotency-Key":randomUUID()}});
        const response=await billedRequest(req,async()=>{
          try{
            await generateOpenAiText([{role:"user",text:"test"}],{userId,feature:"AI Coach",systemInstruction:"test"});
            return new Response("ok");
          }catch(e){
            if(e instanceof AiQuotaError && e.quota){if(++denied===7)release();return new Response(null,{status:429});}
            return new Response(null,{status:502});
          }
        });
        return response.status;
      }),
    );
    clearTimeout(timeout);
    assert.equal(calls,3);
    assert.equal(results.filter(r=>r.status==="fulfilled" && r.value===429).length,7);
    assert.equal(await db.aiUsageEvent.count({ where: { userId, status: "FAILED" } }), 1);
    assert.equal(await db.aiUsageEvent.count({ where: { userId, status: "SUCCESS", input: 50 } }), 2);
    const zero = await setup("zero");
    assert.equal((await readAiAllowance(zero)).remaining, 0);
    await assert.rejects(() => claimAiRequest({ userId: zero }), AiQuotaError);
    assert.equal(calls, 3);
  } finally {
    global.fetch = f;
  }
  assert.equal((await readAiAllowance(userId)).remaining, 1, "failed responses release the hold");
  console.log(
    "PASS 10 concurrent requests, provider stub called exactly 3 times, 1 failed, 2 completed, zero plan blocked",
  );
  await finishAiRequest(await claimAiRequest({userId,feature:"AI Coach"}),true);
  assert.equal((await readAiAllowance(userId)).remaining,0,"retry consumes the released credit");
  const trial = await setup("trial");
  const results = await Promise.allSettled([
    claimAiRequest({ userId: trial }),
    claimAiRequest({ userId: trial }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await readAiAllowance(trial)).resetAt, null);
  const unlimited = await setup("unlimited");
  for (let n = 0; n < 5; n++) await finishAiRequest(await claimAiRequest({ userId: unlimited }), true);
  assert.equal((await readAiAllowance(unlimited)).isUnlimited, true);
  console.log("PASS unlimited and trial");
  const job = await db.aiBacktestJob.create({
    data: {
      id: randomUUID(),
      userId: owner,
      kind: "run",
      status: "completed",
      requestKey: stamp,
      input: { zone: "Europe/London" },
      output: { profit: 25, orders: [1, 2] },
    },
  });
  const before = await readAiAllowance(owner);
  await db.timePreference.create({
    data: {
      userId: owner,
      mode: "manual",
      zone: "Asia/Kolkata",
      hourCycle: "12",
      dateFormat: "DD/MM/YYYY",
      seconds: true,
    },
  });
  assert.deepEqual(await db.aiBacktestJob.findUnique({ where: { id: job.id } }), job);
  const after = await readAiAllowance(owner);
  assert.equal(after.resetAt, before.resetAt);
  assert.equal(after.remaining, before.remaining);
  console.log("PASS timezone changes keep backtest and reset unchanged");
  const links = [];
  for (const [sortOrder, stage] of ["BEFORE", "DURING", "AFTER"].entries()) {
    const t = await db.checklistTemplate.create({
      data: {
        title: "Test " + stage,
        userId: owner,
        items: {
          create: [
            { title: "Confirm setup", isRequired: true },
            { title: "Risk approved", isCritical: true, isRequired: true, sortOrder: 1 },
            { title: "Check spread", isRequired: true, sortOrder: 2 },
          ],
        },
      },
    });
    links.push({ sortOrder, stage, isDefault: !sortOrder, checklistTemplateId: t.id });
  }
  const b = await db.playbookStrategy.create({
    data: {
      userId: owner,
      name: "Time test",
      isActive: true,
      isDraft: false,
      checklistLinks: { create: links },
    },
  });
  const run = await startRun(owner, {
    playbookId: b.id,
    symbol: "EURUSD",
    direction: "BUY",
    timeframe: "M5",
    session: "London",
  });
  assert(run);
  assert.deepEqual((run.strategySnapshot as { checklistLinks: unknown[] }).checklistLinks, links);
  assert.equal((run.rules as unknown[]).length, 3);
  console.log("PASS three stages in snapshot, only BEFORE rules executed");
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
