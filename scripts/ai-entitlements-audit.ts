// Run via node --import ./scripts/router-offline.mjs --import tsx scripts/ai-entitlements-audit.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Task } from "../src/server/ai/classifier";
import type { Action } from "../src/lib/ai-cost";
import type { SubscriptionStatus } from "@prisma/client";
import catalog from "../docs/ai-access-public-20261218.json";

const url = "postgresql://lab@127.0.0.1:55438/router_test_ai";
assert.equal(process.env.DATABASE_URL, url);
assert.equal(process.env.DIRECT_URL, url);
assert(process.execArgv.includes("./scripts/router-offline.mjs"));
assert.notEqual(process.env.NODE_ENV, "production");
Object.assign(process.env, {
  OPENAI_API_KEY: "mock",
  OPENAI_MODEL: "gpt-6.2-sol",
  AI_ROUTER_ENABLED: "true",
  AI_ROUTER_SHADOW_MODE: "false",
  AI_LUNA_ENABLED: "true",
  AI_ASTRA_ENABLED: "true",
  AI_KILL_SWITCH: "0",
  AI_VISION_ENABLED: "false",
  INGUARDY_MENTOR: "false",
  INGUARDY_OPTIMIZER: "false",
  WHOP_SANDBOX_COMPANY_ID: "biz_Lab",
  ADMIN_EMAILS: "",
});
let calls = 0;
global.fetch = async (url, init) => {
  calls++;
  assert.equal(url, "https://api.openai.com/v1/responses");
  return Response.json({
    status: "completed",
    model: JSON.parse(String(init?.body)).model,
    usage: { input_tokens: 200, output_tokens: 20, total_tokens: 220 },
    output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }],
  });
};

// Load the registry in a fresh directory before importing any application module.
const root = process.cwd();
const loadFixture = createRequire(join(root,"scripts","ai-entitlements-audit.ts"));
mkdirSync(join(root,".runtime"),{recursive:true});
const dir = mkdtempSync(join(root, ".runtime", "phase3-mock-"));
const storeDir = join(dir, ".runtime", "whop-sandbox-data");
mkdirSync(storeDir, { recursive: true });
writeFileSync(join(storeDir, "biz_Lab.sqlite"), "");
process.chdir(dir);
const { registry } =
  loadFixture("../src/server/payments/whop-sandbox/store") as typeof import("../src/server/payments/whop-sandbox/store");
const mock = registry()!;
process.chdir(root);
const { handleFor } =
  loadFixture("../src/server/payments/whop-sandbox/personal") as typeof import("../src/server/payments/whop-sandbox/personal");
const { simulate } =
  loadFixture("../src/server/payments/whop-sandbox/simulate") as typeof import("../src/server/payments/whop-sandbox/simulate");
const { options } =
  loadFixture("../src/server/payments/whop-sandbox/api") as typeof import("../src/server/payments/whop-sandbox/api");
const { prisma: db } = loadFixture("../src/lib/prisma") as typeof import("../src/lib/prisma");
const { readAiAllowance, claimAiRequest } =
  loadFixture("../src/server/ai/daily-quota") as typeof import("../src/server/ai/daily-quota");
const { getUserEntitlements, latest } =
  loadFixture("../src/server/entitlements") as typeof import("../src/server/entitlements");
const { growthNav } = loadFixture("../src/server/growth") as typeof import("../src/server/growth");
const { actionAccess } =
  loadFixture("../src/server/ai/action-access") as typeof import("../src/server/ai/action-access");
const { billedRequest, settings } =
  loadFixture("../src/server/ai/meter") as typeof import("../src/server/ai/meter");
const { generateOpenAiText } =
  loadFixture("../src/server/ai/openai-client") as typeof import("../src/server/ai/openai-client");
const { allowed, keys, toolMap } =
  loadFixture("../src/lib/entitlements") as typeof import("../src/lib/entitlements");
const { route, localRequirements } =
  loadFixture("../src/server/ai/router") as typeof import("../src/server/ai/router");
const { matrix, defaults, features } =
  loadFixture("../src/server/ai/classifier") as typeof import("../src/server/ai/classifier");
const { modelIds } = loadFixture("../src/lib/ai-models") as typeof import("../src/lib/ai-models");
const { actionKeys, legacyRouter, smartRouter } =
  loadFixture("../src/lib/ai-cost") as typeof import("../src/lib/ai-cost");
const { plans, replay } =
  loadFixture("./real-benchmark/policy.mjs") as typeof import("./real-benchmark/policy.mjs");
const { scenarios } = loadFixture("./real-benchmark/cases.mjs") as typeof import("./real-benchmark/cases.mjs");
const s = scenarios[23];
async function send(userId: string, feature: Action, prompt: string, task?: Task) {
  return billedRequest(
    new Request("http://localhost/audit", { method: "POST", headers: { "Idempotency-Key": randomUUID() } }),
    async () => {
      try {
        const text = await generateOpenAiText([{ role: "user", text: prompt }], {
          userId,
          feature,
          systemInstruction: "offline",
          routing: { task },
        });
        return new Response(text);
      } catch {
        return new Response(null, { status: 403 });
      }
    },
  );
}
const taskNames = Object.keys(matrix) as Task[];
const extra: Partial<Record<Task, string>> = {
  playbookImprovement: "strategy.advanced",
  deepBehavior: "behavior.advanced",
  strategyComparison: "backtest.advanced",
  advancedLiquidity: "radar.advanced",
  optimization: "optimizer",
  monthlyReport: "monthly",
  advancedMentor: "mentor",
  growthPlan: "NO_AI_GRANT",
};
async function audit() {
  const [pg] = await db.$queryRaw<{ dir: string }[]>`SELECT current_setting('data_directory') AS dir`;
  assert(/\/\.runtime\/(?:phase4\/)?phase3-offline-pg$/.test(pg.dir.replaceAll("\\", "/")));
  assert.equal(s.task, "growthPlan");
  assert.equal(plans[7].sku, "FULL_PATH_365D");
  assert.equal(catalog.growthDays, 30);
  for (const policy of [legacyRouter, smartRouter]) {
    const d = replay(s, plans[7], true, policy);
    assert.equal(d.feature, "AI Personalized Plan");
    assert.equal(d.decision, "subscription");
    assert.equal(d.target, modelIds[2]);
    assert.equal(d.availableCredits, 10);
  }
  const { config: current } = await settings();
  const config: typeof current = { ...current, routerPolicy: smartRouter };
  assert(!config.paused);
  for (const action of Object.keys(catalog.costs) as (keyof typeof catalog.costs)[])
    assert.equal(config.weights[action], catalog.costs[action]);
  const trial = await db.plan.upsert({
    where: { slug: "trial" },
    update: {},
    create: {
      slug: "trial",
      name: "Trial",
      priceUSDT: 0,
      durationDays: 10,
      maxScreenshots: 20,
      maxPlaybooks: 3,
      maxChecklists: 3,
      aiAnalysis: true,
      advancedAnalytics: true,
      exportEnabled: false,
      isTrial: true,
    },
  });
  async function member(slug?: string, status: SubscriptionStatus = "ACTIVE", admin = false) {
    const plan = slug ? await db.plan.findUniqueOrThrow({ where: { slug } }) : undefined;
    const user = await db.user.create({
      data: {
        email: randomUUID() + "@example.invalid",
        name: "Entitlement Lab",
        ...(admin ? { role: "ADMIN" } : {}),
        subscriptions: plan
          ? {
              create: {
                status,
                planId: plan.id,
                startedAt: new Date(Date.now() - 86400000),
                expiresAt: new Date(Date.now() + (status === "EXPIRED" ? -1000 : 86400000)),
              },
            }
          : undefined,
      },
    });
    return user.id;
  }
  const profiles = new Map<string, string>([
    ["Guest", ""],
    ["Free", await member()],
    ["Trial", await member(trial.slug, "TRIAL")],
  ]);
  for (const p of plans)
    profiles.set(
      (p.sku.startsWith("COACH") ? "Coach " : "Full Path ") + p.days + " Days",
      await member(p.sku),
    );
  profiles.set("Expired Subscription", await member(plans[7].sku, "EXPIRED"));
  profiles.set("Refunded Subscription", await member(plans[7].sku, "CANCELED"));
  profiles.set("Admin", await member(undefined, undefined, true));
  const sandbox = await member(plans[0].sku);
  const realBalance = (await readAiAllowance(sandbox)).remaining;
  const owner = mock.enable(handleFor(sandbox), true, "lab");
  const { jobScope } =
    loadFixture("../src/server/ai-backtest/job-scope") as typeof import("../src/server/ai-backtest/job-scope");
  const { runBalance } =
    loadFixture("../src/server/ai-backtest/allowance") as typeof import("../src/server/ai-backtest/allowance");
  for (const stamp of [undefined, owner, owner])
    await db.aiBacktestJob.create({
      data: {
        id: randomUUID(),
        kind: "run",
        userId: sandbox,
        requestKey: randomUUID(),
        status: "completed",
        input: stamp ? { sandboxOwner: stamp } : {},
      },
    });
  assert.equal(await db.aiBacktestJob.count({ where: jobScope(sandbox) }), 2);
  assert.equal((await runBalance(db, sandbox, 50)).used, 2);
  assert.equal((await readAiAllowance(sandbox)).remaining, 0);
  simulate(
    mock,
    owner,
    "lab",
    options.map((o, i) => ({ ...o, price: plans[i].fee })),
    "FULL_PATH_365D",
    "Successful Payment",
  );
  profiles.set("Sandbox User", sandbox);
  const rows: Record<string, string | number>[] = [];
  const free = (await latest("production")).policy.FREE;
  let actionChecks = 0;
  for (const [name, id] of profiles) {
    const account = id ? await getUserEntitlements(id) : undefined;
    const rights = account?.rights ?? free;
    const usage = id ? await readAiAllowance(id) : undefined;
    const test = id === sandbox;
    const preview = usage ? actionAccess(usage, rights, config) : undefined;
    if (preview)
      for (const chat of ["AI Assistant", "Trade Chat"]) {
        assert(preview.blockedChatTasks[chat as "AI Assistant" | "Trade Chat"].includes("growthPlan"));
      }
    const sku = account?.sku ?? "GUEST";
    const paid = plans.find((p) => p.sku === sku);
    const offer = catalog.plans.find((p) => p.slug === sku);
    const curriculum = sku.startsWith("FULL_PATH_") && allowed(rights, "improvement");
    assert.equal(curriculum, name.startsWith("Full Path") || test);
    if (id) assert.equal(!!(await growthNav(id)), curriculum, name + " curriculum navigation");
    if (paid && offer) {
      assert.equal(offer.enabled, true);
      assert.equal(offer.price, paid.fee);
      assert.equal(usage?.dailyLimit, offer.credits.daily);
      assert.equal(usage?.monthlyLimit ?? null, offer.credits.monthly);
      assert.equal(offer.credits.daily, paid.current);
      assert.deepEqual(offer.tools, {});
      for (const k of keys) {
        assert.equal(rights[k].mode, offer.access[k], name + " public " + k);
        assert.equal(rights[k].mode, paid.rights[k].mode, name + " fixture " + k);
      }
    }
    if (name === "Trial") assert.equal(usage?.period, "trial");
    if (test) {
      assert(usage?.simulated);
      assert.equal(account?.scope, "sandbox");
    }
    const access = {
      rights,
      config,
      credits: usage?.remaining ?? 0,
      budget: null,
      trial: usage?.period === "trial",
      available: modelIds,
      disabledActions: usage?.disabledActions,
    };
    for (const feature of actionKeys) {
      const d = route({ feature, prompt: "", maxOutput: 1200 }, access);
      const rate = preview?.creditRanges[feature];
      assert.equal(!!rate, d.decision === "allowed", name + " " + feature);
      if (rate) assert(d.requiredCredits >= rate.min && d.requiredCredits <= rate.max);
      actionChecks++;
    }
    let accepted = 0,
      localCount = 0;
    for (const task of taskNames) {
      const local = matrix[task] === 0;
      const action = features[task] ?? "AI Assistant";
      const base = toolMap[action];
      const images = ["complexChart", "multiTimeframe", "chartAndHistory"].includes(task) ? 1 : 0;
      const q = { task, feature: local ? undefined : action, prompt: "", images, maxOutput: 1200 };
      const d = route(q, access);
      const missing = local ? localRequirements[task]!.filter((k) => !allowed(rights, k)) : [];
      const permission = local
        ? localRequirements[task]!.join("+") || "public"
        : [...new Set([base, extra[task]].filter(Boolean))].join("+");
      // Independent check against the grant and the required level.
      const [key, level] = (extra[task] ?? "").split(".");
      const yes = local
        ? !missing.length
        : !!(
            base &&
            allowed(rights, base) &&
            allowed(rights, "credits") &&
            (!key ||
              allowed(rights, key as keyof typeof rights, level === "advanced" ? "advanced" : undefined))
          );
      assert.equal(d.access, yes, name + " " + task);
      assert.equal(d.task, task);
      const ok = d.decision === "allowed";
      const why = ok
        ? ""
        : !id
          ? "authentication-required"
          : name === "Expired Subscription"
            ? "expired"
            : name === "Refunded Subscription"
              ? "refunded-canceled"
              : name === "Free"
                ? "no-subscription"
                : task === "growthPlan"
                  ? "planned-no-model-grant"
                  : !yes
                    ? "entitlement:" + (missing.join("+") || permission)
                    : d.decision;
      assert.equal(ok, yes && !images, name + " " + task + " " + d.decision);
      if (ok) accepted++;
      if (ok && local) localCount++;
      const cost = ok && !local ? (test ? 1 : d.requiredCredits) : 0;
      if (ok && !local) {
        const rate = preview?.creditRanges[action];
        assert(rate && rate.min <= cost && rate.max >= cost, task);
      }
      const flag =
        task === "growthPlan"
          ? "no-model-grant"
          : task === "optimization"
            ? "INGUARDY_OPTIMIZER=off"
            : task === "monthlyReport"
              ? "monthly.ready=false"
              : task === "advancedMentor"
                ? "INGUARDY_MENTOR=off"
                : images
                  ? "AI_VISION_ENABLED=off; preview-only"
                  : task === "advancedLiquidity"
                    ? "TWELVE_DATA_LICENSED_USES required"
                    : local
                      ? "local:" + permission
                      : test
                        ? "personal sandbox"
                        : d.selected === modelIds[2]
                          ? "AI_ROUTER_ENABLED + AI_ASTRA_ENABLED"
                          : d.selected === modelIds[0]
                            ? "AI_ROUTER_ENABLED + AI_LUNA_ENABLED"
                            : "AI_ROUTER_ENABLED; Sol";
      const production = test
        ? "isolated mock only"
        : task === "subscriptionMath"
          ? "public arithmetic"
          : task === "growthPlan" ||
              task === "monthlyReport" ||
              task === "optimization" ||
              task === "advancedMentor"
            ? "not offered"
            : !ok
              ? images && yes
                ? "vision preview only"
                : "blocked by policy"
              : !offer
                ? "role policy; runtime unverified"
                : task === "advancedLiquidity"
                  ? "license required; runtime unverified"
                  : local
                    ? "catalog grant; local"
                    : "catalog grant; runtime unverified";
      const fixed = route(q, { ...access, available: [modelIds[1]] });
      rows.push({
        Feature: task,
        Subscription: name,
        Allowed: ok ? "YES" : "NO",
        "Blocked Reason": why,
        "Primary Model": ok ? (local ? "LOCAL" : test ? "MOCK" : d.selected) : "NONE",
        "Fallback Model": ok && !test ? d.fallback.join("|") || "NONE" : "NONE",
        "Credit Cost": cost,
        "Daily Limit": usage?.dailyLimit ?? (usage?.period === "trial" ? "N/A" : 0),
        "Monthly Limit": usage?.monthlyLimit ?? "NONE",
        "Feature Flag": flag,
        "Production Availability": production,
        Action: local ? "LOCAL" : action,
        Permission: permission,
        SKU: sku,
        "Target Model": d.target,
        "Trial Lifetime": usage?.period === "trial" ? usage.limit : "N/A",
        "Growth Curriculum": curriculum ? "YES" : "NO",
        Scope: test ? "sandbox" : "offline",
        "Sol-only Smart Decision": test ? "N/A" : fixed.decision,
        "Catalog Price USD": offer && !test ? offer.price : "N/A",
      });
    }
    assert.equal(accepted >= 1, true);
    if (!usage?.limit) assert.equal(accepted, 1);
    console.log(name, accepted, localCount, accepted - localCount, usage?.limit ?? 0);
    if (id) {
      const before = calls;
      for (const feature of ["AI Personalized Plan", "AI Assistant", "Trade Chat"] as const)
        assert.equal((await send(id, feature, s.question)).status, 403);
      assert.equal(calls, before);
      assert.equal((await readAiAllowance(id)).remaining, usage?.remaining);
      assert.equal(await db.aiUsageEvent.count({ where: { userId: id } }), 0);
    }
  }
  assert.equal(rows.length, 645);
  assert.equal(new Set(rows.map((r) => r.Feature + "|" + r.Subscription)).size, 645);
  const full = profiles.get("Full Path 365 Days")!;
  const coach = profiles.get("Coach 30 Days")!;
  const testTrial = profiles.get("Trial")!;
  for (const [on, shadow] of [
    ["false", "false"],
    ["true", "true"],
    ["true", "false"],
  ]) {
    process.env.AI_ROUTER_ENABLED = on;
    process.env.AI_ROUTER_SHADOW_MODE = shadow;
    for (const [id, task] of [
      [full, "growthPlan"],
      [coach, "playbookImprovement"],
      [coach, "deepBehavior"],
      [coach, "strategyComparison"],
      [full, "optimization"],
      [full, "monthlyReport"],
      [full, "advancedMentor"],
    ] as const) {
      assert(!(await send(id, "AI Assistant", "test", task)).ok, task);
    }
    assert(!(await send(full, "AI Assistant", s.question)).ok);
    assert(!(await send(full, "Trade Chat", s.question)).ok);
  }
  assert.equal(calls, 0);
  assert.equal((await readAiAllowance(full)).remaining, 10);
  assert.equal((await readAiAllowance(coach)).remaining, 3);
  // An admin-disabled action must never be charged, including on a trial.
  const disabled = {
    enabled: false,
    unlimited: false,
    daily: null,
    monthly: null,
    zone: "Asia/Tehran",
    mode: "fixed",
  };
  assert.deepEqual(trial.aiRules, {});
  try {
    await db.plan.update({ where: { id: trial.id }, data: { aiRules: { "Trade Review": disabled } } });
    const usage = await readAiAllowance(testTrial);
    const { rights } = await getUserEntitlements(testTrial);
    assert(!actionAccess(usage, rights, config).creditRanges["Trade Review"]);
    assert(!(await send(testTrial, "Trade Review", "review")).ok);
    assert(!(await send(testTrial, "AI Assistant", "review", "postTrade")).ok);
    assert.equal((await readAiAllowance(testTrial)).remaining, 1);
  } finally {
    await db.plan.update({ where: { id: trial.id }, data: { aiRules: {} } });
  }
  assert.equal(calls, 0);
  await assert.rejects(
    claimAiRequest({
      userId: full,
      feature: "AI Assistant",
      meter: {
        sandboxOwner: owner,
        model: modelIds[1],
        temporary: false,
        hold: 1,
        key: randomUUID(),
      },
    }),
  );
  const sb = await send(sandbox, "AI Assistant", "hello");
  assert(sb.ok);
  assert.equal(calls, 0);
  assert.equal((await readAiAllowance(sandbox)).remaining, 9);
  assert.equal(mock.mockHistory(owner).length, 1);
  assert.equal(await db.aiUsageEvent.count({ where: { userId: sandbox } }), 0);
  mock.enable(handleFor(sandbox), false, "lab");
  assert.equal(await db.aiBacktestJob.count({ where: jobScope(sandbox) }), 1);
  assert.equal((await runBalance(db, sandbox, 20)).used, 1);
  assert.equal((await readAiAllowance(sandbox)).remaining, realBalance);
  for (const [id, feature] of [
    [testTrial, "AI Assistant"],
    [full, "Market Zones"],
    [full, "Backtest Report"],
    [coach, "AI Coach"],
  ] as const) {
    const usage = await readAiAllowance(id);
    const { rights } = await getUserEntitlements(id);
    const rate = actionAccess(usage, rights, config).creditRanges[feature];
    assert(rate && rate.min === rate.max);
    const res = await send(id, feature, "hello");
    assert(res.ok, feature + " " + res.status);
    const next = await readAiAllowance(id);
    assert.equal(usage.remaining - next.remaining, rate.min);
    const event = await db.aiUsageEvent.findFirstOrThrow({ where: { userId: id, feature } });
    assert.equal(event.creditCost, rate.min);
    assert.equal(event.status, "SUCCESS");
  }
  assert(!(await send(testTrial, "AI Assistant", "hello again")).ok);
  assert.equal(calls, 4);
  const csv = (r: unknown[]) => r.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(",");
  writeFileSync(
    "docs/ai-access-phase3.csv",
    "\uFEFF" + [csv(Object.keys(rows[0])), ...rows.map((r) => csv(Object.values(r)))].join("\r\n") + "\r\n",
  );
  console.log({
    rows: rows.length,
    actionChecks,
    allowed: rows.filter((r) => r.Allowed === "YES").length,
    mocked: calls,
  });
}
audit()
  .finally(async () => {
    mock.close();
    await db.$disconnect();
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
