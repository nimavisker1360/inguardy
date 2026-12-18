import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  costConfig,
  costHold,
  price,
  metered,
  sol,
  margin,
  actionKeys,
} from "../src/lib/ai-cost";
const sql = readFileSync(
  "prisma/migrations/20261217130000_ai_cost_center/migration.sql",
  "utf8",
);
const seed = sql.match(/'(\{"weights".*?\})','(\{"COACH_.*?\})'/)!;
test("No live allowance change", () => {
  const c = costConfig.parse(JSON.parse(seed[1]));
  assert.ok(actionKeys.every((k) => c.weights[k] === 1));
  assert.deepEqual(
    Object.values(JSON.parse(seed[2])),
    [3, 5, 7, 10, 10, 15, 20, 30],
  );
  assert.ok(sql.includes('CHECK (NOT "proposalActive")'));
  assert.equal(c.dayUsd, null);
  assert.equal(c.monthUsd, null);
  assert.equal(c.expensiveDaily, null);
});
test("Incomplete or spoofed policies fail closed", () => {
  const c = costConfig.parse(JSON.parse(seed[1]));
  for (const update of [
    { weights: {} },
    { weights: { ...c.weights, "AI Coach": 0 } },
    { dayUsd: -1 },
    { expensiveDaily: 2.1 },
    { proposalActive: true },
    { expensive: ["manual"] },
  ])
    assert.ok(!costConfig.safeParse({ ...c, ...update }).success);
});
test("Measured strategy generation, Standard tariff", () =>
  assert.equal(price(sol, { input: 3727, output: 1049, cached: 0 }), 0.017944));
test("Cache writes, reads and ordinary tokens do not overlap", () => {
  const m = metered({
    input_tokens: 12000,
    output_tokens: 500,
    input_tokens_details: {
      cached_tokens: 4000,
      cache_write_tokens: 7000,
      cache_write_tokens_details: {
        ttl_30m_tokens: 4000,
        ttl_12h_tokens: 3000,
      },
    },
    output_tokens_details: { reasoning_tokens: 150 },
  });
  assert.equal(m?.reasoningTokens, 150);
  assert.equal(price(sol, m!), 0.0324);
});
test("Long context applies to the whole request", () => {
  assert.equal(price(sol, { input: 272000, cached: 0, output: 100 }), 0.545);
  assert.equal(
    price(sol + "-2026-08-01", { input: 272001, cached: 0, output: 100 }),
    1.089504,
  );
});
test("No price invented for malformed or unknown usage", () => {
  assert.equal(price("unknown", { input: 1, cached: 0, output: 2 }), null);
  assert.equal(price(sol, { input: 1, cached: 2, output: 2 }), null);
  assert.equal(metered({ input_tokens: 2 }), undefined);
  assert.equal(metered({ input_tokens: -1, output_tokens: 3 }), undefined);
  assert.equal(costHold("unknown", 400, 200), null);
  assert.equal(margin(0, 3), null);
  assert.equal(margin(100, 20), 80);
});
test("Different requests hold different budgets", () =>
  assert.ok(costHold(sol, 500, 1200)! < costHold(sol, 3700, 5400)!));
