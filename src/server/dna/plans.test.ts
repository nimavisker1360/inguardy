import { test } from "node:test";
import assert from "node:assert/strict";
import { recommend } from "./plans";
import { offers } from "@/server/payments/whop/catalog";
import { axes, type Scores } from "@/lib/dna";
for (const [goal, tech, expected] of [
  ["free", 0, "free"],
  ["basics", 25, "COACH"],
  ["full", 100, "FULL_PATH"],
  ["coaching", 75, "COACH"],
  ["", 75, "compare"],
] as const)
  test(goal || "neutral", () => {
    const scores = Object.fromEntries(
      axes.map((k) => [
        k,
        { value: k === "T" ? tech : k === "D" ? 25 : 100, count: 2, size: 2 },
      ]),
    ) as Scores;
    const rec = recommend(goal, scores);
    assert.equal(rec.plan, expected);
    if (goal === "coaching") assert.equal(rec.tool, "D");
    if (goal === "basics") assert(rec.compareTechnical);
  });
test("8 catalog offers", { skip: !process.env.DNA_TEST }, async () => {
  assert.equal(
    process.env.DATABASE_URL,
    "postgresql://dna@127.0.0.1:55974/inguardy_academy_test_dna",
  );
  const list = await offers();
  assert.deepEqual(
    list.map((p) => p.price),
    [49, 129, 239, 419, 149, 399, 749, 1299],
  );
  for (const p of list) {
    const base = p.tier === "COACH" ? 49 : 149,
      n = p.durationDays === 365 ? 12 : p.durationDays / 30;
    assert.equal(p.monthly, p.price / n);
    assert.equal(p.savings, base * n - p.price);
  }
});
