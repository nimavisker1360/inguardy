// Reconstruct new-purchase defaults from checked-in migrations. Never read live policy.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { scenarios } from "./cases.mjs";
import { models } from "./budget.mjs";
const require = createRequire(import.meta.url);
const { route } = require("../../src/server/ai/router.ts");
const { matrix, classify } = require("../../src/server/ai/classifier.ts");
const { effective } = require("../../src/lib/entitlements.ts");
const {
  costConfig,
  creditPrice,
  legacyRouter,
} = require("../../src/lib/ai-cost.ts");
const {
  MONTHLY_AI_DAILY_LIMIT,
  YEARLY_AI_DAILY_LIMIT,
} = require("../../src/lib/ai-daily-limit.ts");
const migration = (name) =>
  readFileSync("prisma/migrations/" + name + "/migration.sql", "utf8");
const prices = migration("20261214233000_whop_billing");
const entitlements = migration("20261217110000_entitlement_versions");
const market = migration("20261217150000_market_access");
const growth = migration("20261217180000_growth_plan");
const billing = migration("20261217130000_ai_cost_center");
const [, book, caps] = billing.match(
  /'(\{"weights".*?\})','(\{"COACH_30D".*?\})'/,
);
export const config = costConfig.parse(JSON.parse(book));
const quotas = JSON.parse(caps);
export const plans = Array.from(
  prices.matchAll(
    /'(COACH_\d+D|FULL_PATH_\d+D)','(COACH|FULL_PATH)','[^']+',(\d+),(\d+),/g,
  ),
  ([, sku, tier, d, p]) => {
    const full = tier === "FULL_PATH";
    const rights = JSON.parse(
      entitlements.match(
        new RegExp(
          "'(\\{[^'\\n]+\\})'::jsonb AS " + (full ? "fullpath" : "coach"),
        ),
      )[1],
    );
    const daily = +d === 365 ? YEARLY_AI_DAILY_LIMIT : MONTHLY_AI_DAILY_LIMIT;
    rights.credits = { mode: "quota", limit: daily };
    assert(
      market.includes("'advanced' ELSE 'basic'") &&
        growth.includes("'{improvement}'"),
    );
    if (
      rights.backtest.mode === "shared" &&
      rights.history.mode === "included" &&
      rights.runs.limit === 20
    ) {
      rights.backtest = { mode: full ? "advanced" : "basic" };
      rights.runs.limit = full ? 50 : 20;
      rights.history = { mode: "quota", limit: full ? 5 : 1 };
    }
    if (full) rights.improvement = { mode: "included" };
    return {
      sku,
      days: +d,
      fee: +p,
      current: daily,
      proposed: quotas[sku],
      rights: effective(rights),
    };
  },
);
assert.deepEqual(
  plans.map((p) => p.fee),
  [49, 129, 239, 419, 149, 399, 749, 1299],
);
assert.deepEqual(
  plans.map((p) => p.proposed),
  [3, 5, 7, 10, 10, 15, 20, 30],
);
export const tasks = Object.entries(matrix);
assert.equal(tasks.length, 43);
export const actions = Object.fromEntries(
  tasks.map(([task]) => [task, classify({ task, prompt: "" }).feature]),
);
// Keep the published benchmark reproducible after a change of default.
export function replay(
  s,
  plan = plans[7],
  hint = true,
  routerPolicy = legacyRouter,
) {
  return route(
    {
      prompt: s.question,
      language: s.lang,
      ...(hint ? { task: s.task } : {}),
      trades: s.trades,
      historyBytes: Buffer.byteLength(s.body.input),
      maxOutput: s.cap,
    },
    {
      config: { ...config, routerPolicy },
      rights: plan.rights,
      credits: plan.current,
      budget: null,
      available: models,
    },
  );
}
export function proposalCredits(model, band) {
  if (model === "LOCAL") return 0;
  const base = [1, 2, 5][models.indexOf(model)];
  assert(base);
  return Math.max(
    base,
    {
      simple: 1,
      standard: 2,
      advanced: 5,
      multiTimeframe: 8,
      optimization: 10,
    }[band],
  );
}
export function credits(decision, model, proposal) {
  if (model === "LOCAL") return 0;
  return proposal
    ? proposalCredits(model, decision.band)
    : creditPrice(config, decision.feature, model, decision.band);
}
export const decisions = scenarios.map((s) => replay(s));
