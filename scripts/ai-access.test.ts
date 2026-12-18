import assert from "node:assert/strict";
import { test } from "node:test";
import { route } from "../src/server/ai/router";
import { priceRange, actionAccess } from "../src/server/ai/action-access";
import { admit, Blocked } from "../src/server/ai/meter";
import { legacyRouter, smartRouter, type CostConfig } from "../src/lib/ai-cost";
import { luna, sol, astra } from "../src/lib/ai-models";
import { allowed, type Rights } from "../src/lib/entitlements";
import { routeFeatures } from "../src/server/entitlements/routes";
import type { Usage } from "../src/lib/display-time";
import { config, plans } from "./real-benchmark/policy.mjs";
import { scenarios } from "./real-benchmark/cases.mjs";
const rights: Rights = plans[7].rights;
const access = { rights, config, credits: 10, budget: null };
const base = { prompt: "", maxOutput: 1200 };
const action = "AI Assistant";
test("an unbound simulated task checks each required grant independently", () => {
  const q = { ...base, task: "tradingCoach" as const, prompt: "Write a weekly report" };
  assert.equal(route(q, access).decision, "allowed");
  for (const key of ["coach", "weekly"]) {
    const limited = { ...rights, [key]: { mode: "disabled" as const } };
    assert.equal(route(q, { ...access, rights: limited }).decision, "subscription");
  }
  assert.equal(route({ ...q, feature: "Trade Review" }, access).decision, "subscription");
});
const usage: Usage = {
  limit: 10,
  remaining: 10,
  dailyLimit: 10,
  usedToday: 0,
  usedThisMonth: 0,
  resetAt: null,
  serverTime: "",
  planName: "offline",
  period: "day",
  isUnlimited: false,
  canUpgrade: false,
};
const weighted: CostConfig = {
  ...config,
  routerPolicy: smartRouter,
  modelWeights: { [action]: { [luna]: 2, [sol]: 4, [astra]: 8 } },
  matrix: { [action]: { [astra]: { advanced: 9, multiTimeframe: 12 } } },
};
function flags(smart = true) {
  Object.assign(process.env, {
    AI_KILL_SWITCH: "0",
    AI_ROUTER_ENABLED: String(smart),
    AI_ROUTER_SHADOW_MODE: "false",
    AI_LUNA_ENABLED: "true",
    AI_ASTRA_ENABLED: "true",
    OPENAI_MODEL: sol,
  });
}
test("24: practice curriculum and provider action have separate permissions", () => {
  assert.deepEqual(routeFeatures("/dashboard/growth-plan", new URLSearchParams()), ["improvement"]);
  assert.deepEqual(routeFeatures("/api/dashboard/growth-plan", new URLSearchParams()), ["improvement"]);
  assert(allowed(rights, "improvement"));
  assert(!allowed(plans[0].rights, "improvement"));
  assert.equal(route({ ...base, task: "growthPlan" }, access).decision, "subscription");
});
for (const [locale, prompt] of Object.entries({
  en: scenarios[23].question,
  fa: "برای من برنامه رشد ۳۰ روزه بساز",
  ar: "صمم لي خطة نمو لمدة ٣٠ يوما",
  tr: "30 günlük gelişim planı oluştur",
  es: "Diseña un plan de crecimiento de 30 días",
  ru: "Составь план роста на 30 дней",
  zh: "请制定30天的成长计划",
}))
  for (const routerPolicy of [legacyRouter, smartRouter] as const) {
    test("growth request " + locale + " " + routerPolicy, () => {
      for (const feature of ["AI Assistant", "Trade Chat"] as const) {
        const d = route(
          { ...base, prompt, feature, task: "generalChat" },
          { ...access, config: { ...config, routerPolicy } },
        );
        assert.equal(d.decision, "subscription");
        assert.deepEqual(d.fallback, []);
      }
    });
  }
test("generic and invalid action aliases cannot acquire the planned grant", () => {
  for (const feature of [
    "Other",
    "AI Assistant",
    "Trade Chat",
    "AI Coach",
    "Trade Review",
    "AI Personalized Plan",
  ] as const)
    assert(!route({ ...base, feature, task: "growthPlan" }, access).access);
});
test("an independently disabled review is denied through chat and at its own entry point", () => {
  const disabledActions = ["Trade Review"];
  for (const feature of ["AI Assistant", "Trade Chat", "Trade Review"] as const)
    assert(!route({ ...base, task: "postTrade", feature }, { ...access, disabledActions }).access);
  assert.equal(
    actionAccess({ ...usage, disabledActions }, rights, config).creditRanges["Trade Review"],
    undefined,
  );
});
test("local results do not grant an explicit disabled chat endpoint", () => {
  const denied = { ...access, disabledActions: [action] };
  assert(!route({ ...base, task: "subscriptionMath", feature: action }, denied).access);
  assert(route({ ...base, task: "subscriptionMath" }, denied).access);
});
test("fixed price and model allowlist are both enforced without a complexity band", async () => {
  flags(false);
  const cfg: CostConfig = { ...weighted, allowedModels: { [action]: [luna] } };
  assert.equal(priceRange(action, cfg), null);
  assert.deepEqual(priceRange(action, weighted), { min: 4, max: 4 });
  await assert.rejects(
    admit(
      {} as never,
      { dayStart: new Date(), monthStart: new Date() },
      cfg,
      { model: sol, key: "test", hold: 1, temporary: false },
      "user",
      action,
    ),
    Blocked,
  );
});
test("pinned price, trial, mock and live kill switch", () => {
  flags();
  assert.deepEqual(priceRange(action, weighted), { min: 2, max: 12 });
  assert.deepEqual(priceRange(action, weighted, { ...usage, weights: config.weights }), { min: 1, max: 1 });
  assert.deepEqual(priceRange(action, weighted, { ...usage, period: "trial" }), { min: 1, max: 1 });
  process.env.AI_KILL_SWITCH = "1";
  assert.equal(priceRange(action, weighted), null);
  assert.deepEqual(priceRange(action, weighted, { ...usage, simulated: true }), { min: 1, max: 1 });
  flags();
});
test("disabled Astra and Luna prices are excluded from customer quote", () => {
  flags();
  process.env.AI_ASTRA_ENABLED = "false";
  process.env.AI_LUNA_ENABLED = "false";
  assert.deepEqual(priceRange(action, weighted), { min: 4, max: 4 });
  flags();
});
test("disabled feature rules override even an unlimited pool", () => {
  flags();
  const d = actionAccess({ ...usage, isUnlimited: true, disabledActions: [action] }, rights, weighted);
  assert(!d.creditRanges[action]);
  assert(!d.localJournal);
});
