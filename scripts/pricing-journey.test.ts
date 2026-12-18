import { test } from "node:test";
import assert from "node:assert/strict";
import { periods, pricing, requestedTerm } from "../src/lib/billing";
import { formatAmount } from "../src/lib/premium";
import { allowance, comparison, reset } from "../src/lib/plan-comparison";
import type { Guide, Benefits } from "../src/lib/plan-guide";
import { approvedPrice } from "../src/server/payments/whop-core";
import { jobDefaults } from "../src/server/ai-backtest/limits";

for (const [tier, prices, monthly, save, pct] of [
  [
    "COACH",
    [49, 129, 239, 419],
    [49, 43, 39.83, 34.92],
    [0, 18, 55, 169],
    [0, 12, 19, 29],
  ],
  [
    "FULL_PATH",
    [149, 399, 749, 1299],
    [149, 133, 124.83, 108.25],
    [0, 48, 145, 489],
    [0, 11, 16, 27],
  ],
] as const)
  periods.forEach((days, i) =>
    test(tier + " " + days, () => {
      const p = pricing(prices[i], days, prices[0]);
      assert.equal(approvedPrice(tier, days), prices[i]);
      assert.equal(formatAmount(p.monthly, "USD"), "$" + monthly[i]);
      assert.equal(p.savings, save[i]);
      assert.equal(p.percent, pct[i]);
      assert.deepEqual(requestedTerm(tier + "_" + days + "D", "90"), {
        tier,
        days,
      });
    }),
  );
test("ignore malformed plan links", () => {
  assert.deepEqual(requestedTerm("FULL_PATH_0D", "30"), {
    tier: undefined,
    days: 30,
  });
  assert.equal(requestedTerm("OTHER_90D", "120").days, undefined);
});
const coach: Benefits = {
  credits: {
    enabled: true,
    unlimited: false,
    daily: 3,
    monthly: null,
    zone: "Asia/Tehran",
    mode: "fixed",
  },
  tools: {},
  analytics: true,
  trades: null,
  screenshots: null,
  checklists: null,
  placement: true,
  foundations: true,
  technical: false,
  ...jobDefaults,
};
const full = { ...coach, technical: true };
const guide: Guide = {
  assessment: 15,
  placement: 20,
  upgrade: false,
  result: null,
  foundations: { videos: 2, modules: 1, quizzes: 2, durationMs: 3000 },
  technical: { videos: 4, modules: 2, quizzes: 3, durationMs: 10000 },
  plans: {},
  radar: "paid",
};
test("operational groups reflect published course counts and access", () => {
  const groups = comparison(guide, coach, full, false);
  assert.equal(groups.length, 10);
  const values = (name: string) =>
    groups.flatMap((group) => group.rows).find((r) => r.name === name)?.values;
  assert.deepEqual(values("Technical Analysis Course"), [false, false, true]);
  assert.deepEqual(values("Completion Certificate"), [false, false, true]);
  assert.deepEqual(values("Video Lessons"), [false, "2", "6"]);
  assert.deepEqual(values("Interactive Quizzes"), [false, "2", "5"]);
  assert.deepEqual(values("AI Coach"), undefined);
  assert.deepEqual(values("AI Pre-Trade Analysis"), [
    false,
    "Shared Credits",
    "Shared Credits",
  ]);
  assert.deepEqual(values("Liquidity Radar"), [false, true, true]);
});
test("tool and rolling rules take precedence over shared limits", () => {
  const q = { ...coach.credits, mode: "rolling" as const, monthly: 40 };
  assert.equal(allowance(q, false), "3/24h · 40/month");
  assert.match(reset(q, false), /Rolling 24 hours.*First of the month/);
  const p = {
    ...coach,
    tools: { "AI Coach": { ...q, enabled: false }, "Market Zones": q },
  };
  const rows = comparison(guide, p, full, false)[3].rows;
  assert.equal(
    rows.find((r) => r.name === "AI Pre-Trade Analysis")?.values[1],
    false,
  );
  assert.match(
    String(rows.find((r) => r.name === "AI Chart Analysis")?.values[1]),
    /40\/month/,
  );
  assert.equal(allowance({ ...q, unlimited: true }, false), "Unlimited");
});

test("only available sections, real counts and priced AI tools appear", () => {
  const p = {
    ...full,
    access: {
      improvement: "included",
      mentor: "disabled",
      technicalQuiz: "disabled",
      behavior: "advanced",
      radar: "advanced",
    },
    advanced: true,
  };
  const data = { ...guide, growthDays: 30, costs: { "AI Coach": 2 } };
  const projected = comparison({
    ...data, costRanges: { "AI Coach": { min: 2, max: 5 }, "AI Assistant": null },
  }, coach, p, false).flatMap(g => g.rows);
  assert.equal(projected.find(r => r.key === "coach")?.values[1], "Shared Credits · 2–5");
  assert(!projected.find(r => r.key === "assistant")?.values[1]);
  const groups = comparison(data, coach, p, false);
  assert.equal(groups.length, 11);
  const rows = groups.flatMap((g) => g.rows);
  assert.equal(
    rows.find((r) => r.key === "mentor"),
    undefined,
  );
  assert.equal(
    rows.find((r) => r.name === "Practice plan")?.values[2],
    "30 days",
  );
  assert.deepEqual(rows.find((r) => r.name === "Learning Modules")?.values, [
    false,
    "1",
    "3",
  ]);
  assert.deepEqual(rows.find((r) => r.name === "Interactive Quizzes")?.values, [
    false,
    "2",
    "2",
  ]);
  assert.equal(
    rows.find((r) => r.name === "AI Pre-Trade Analysis")?.values[1],
    "Shared Credits · 2",
  );
  assert.equal(
    comparison(
      data,
      coach,
      { ...p, access: { ...p.access, mentor: "included" } },
      true,
    ).length,
    12,
  );
});
