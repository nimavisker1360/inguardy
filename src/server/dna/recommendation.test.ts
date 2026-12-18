import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./seed";
import { withGoals } from "./model";
import { valid } from "./validate";
import { draw } from "./engine";
import { reportFor } from "./report";
import { conversions } from "./stats";
import { day } from "@/lib/billing";
import {
  defaultPolicy,
  policySchema,
  suggestionSchema,
  signals,
  target,
} from "@/lib/dna-recommendation";

const form = source();
function profile(
  patch: Record<string, string>,
  policy = defaultPolicy,
  legacy = false,
  index = 0,
) {
  const f = legacy
    ? form
    : withGoals({ ...form, rules: { ...form.rules, recommendation: policy } });
  const s = draw(f, [], undefined, () => index);
  assert.equal(s.length, 15);
  const answers = Object.fromEntries(
    s.map(({ id, order }) => {
      const q = f.items.find((x) => x.id === id)!;
      const base: Record<string, string> = {
        P1: "over1y",
        P2: "coaching",
        P3: "many",
        D1: "f3",
        D2: "f3",
        E1: "f0",
        E2: "f0",
      };
      const choice = patch[q.slot] ?? base[q.slot] ?? q.correct!;
      assert(order.includes(choice));
      return [id, choice];
    }),
  );
  return reportFor(f, s, answers, 17);
}
const cases: [string, Record<string, string>, string, RegExp, boolean?][] = [
  [
    "first trade",
    { P1: "never", P3: "zero", D1: "f4", E2: "f4" },
    "FULL_PATH",
    /getting started/,
  ],
  [
    "under six months",
    { P1: "under6m", P3: "few" },
    "FULL_PATH",
    /getting started/,
  ],
  ["no strategy", { P2: "build" }, "FULL_PATH", /define a strategy/],
  ["technical gap", { T1: "unknown", T2: "unknown" }, "FULL_PATH", /chart/],
  ["course", { P2: "full" }, "FULL_PATH", /course/],
  ["discipline", { P1: "sixTo12m", D1: "f0", D2: "f1" }, "COACH", /routine/],
  ["behavior", { E2: "f3" }, "COACH", /routine/],
  ["risk", { R2: "unknown" }, "COACH", /risk/],
  ["existing strategy", { P2: "execute" }, "COACH", /already have/],
  ["advanced", { P2: "optimize", R2: "unknown" }, "FULL_PATH", /backtests/],
  ["personal AI", { P2: "mentor" }, "FULL_PATH", /unavailable/],
  ["only fundamentals", { P2: "basics" }, "COACH", /introductory/],
  ["no upsell for feedback", {}, "COACH", /feedback/],
  [
    "free overrides need",
    { P1: "never", P3: "zero", P2: "free" },
    "free",
    /free report/,
  ],
  ["conflict", { P1: "never" }, "compare", /experience/, true],
  ["partial evidence", { D1: "f4" }, "COACH", /tentative/, true],
  ["overlap", { P2: "execute", R2: "unknown", D2: "f0" }, "COACH", /strategy/],
  [
    "education wins over overlapping coaching needs",
    { P2: "execute", R2: "unknown", D2: "f0", T2: "unknown", T3: "unknown" },
    "FULL_PATH",
    /chart/,
  ],
];
for (const [name, patch, plan, expected, uncertain = false] of cases)
  test("fit · " + name, () => {
    for (const index of [0, 1, 2]) {
      const r = suggestionSchema.parse(
        profile(patch, defaultPolicy, false, index).recommendation,
      );
      assert.equal(r.version, "fit-1.r17");
      assert.equal(r.plan, plan);
      assert.equal(r.uncertain, uncertain);
      assert.match(r.reasons.map((x) => x.en).join(" "), expected);
      assert(r.reasons.every((x) => x.fa && x.en));
    }
  });
test("threshold, zero, ties and strict settings", () => {
  const p = structuredClone(defaultPolicy);
  p.weights.technical = p.weights.risk;
  const answers = { T1: "unknown", T2: "unknown", R1: "unknown" };
  const tied = profile(answers, p);
  assert.equal(tied.recommendation.plan, "COACH");
  assert(suggestionSchema.parse(tied.recommendation).uncertain);
  p.threshold = 50;
  assert.equal(profile(answers, p).recommendation.plan, "COACH");
  p.weights.coaching = 0;
  assert.equal(profile(answers, p).recommendation.plan, "compare");
  assert.equal(
    valid({ ...form, rules: { ...form.rules, recommendation: p } }).rules
      .recommendation?.threshold,
    50,
  );
  assert(!policySchema.safeParse({ ...p, price: 25 }).success);
  assert(!policySchema.safeParse({ ...p, weights: {} }).success);
  for (const k of signals) {
    assert(["COACH", "FULL_PATH"].includes(target(k)));
    assert(
      !policySchema.safeParse({ ...p, weights: { ...p.weights, [k]: 101 } })
        .success,
    );
  }
});
test("legacy sample retains goals-1 and identical DNA scoring", () => {
  const { recommendation: old, ...before } = profile(
    { P1: "under6m" },
    defaultPolicy,
    true,
  );
  const { recommendation: current, ...after } = profile({ P1: "under6m" });
  assert.equal(old.version, "goals-1");
  assert.equal(old.plan, "COACH");
  assert.equal(current.plan, "FULL_PATH");
  assert.deepEqual(before, after);
});
test("cohort, cross-plan conversion, first purchase, boundaries, prior cohort, follow-ups", () => {
  const row = (
    id: string,
    n: number,
    userId = "u",
    kind = "initial_assessment",
  ) => ({
    id,
    userId,
    kind,
    submittedAt: n ? new Date(n * day) : null,
    result: profile({}),
  });
  const paid = (id: string, n: number, userId = "u", tier = "COACH") => ({
    id,
    userId,
    tier,
    at: new Date(n * day),
  });
  const c = conversions(
    [
      row("a", 1),
      row("b", 2),
      row("c", 3, "u", "monthly"),
      row("d", 0),
      row("e", 3, "v"),
      row("f", 4, "w"),
    ],
    [row("g", 5, "w")],
    [
      paid("2", 10),
      paid("1", 9, "u", "FULL_PATH"),
      paid("1", 9, "u", "FULL_PATH"),
      paid("3", 11, "v"),
      paid("4", 6, "w"),
      paid("5", 2, "v"),
    ],
  );
  assert.deepEqual(c, {
    started: 5,
    completed: 4,
    converted: 1,
    rows: [
      {
        version: "fit-1.r17",
        plan: "COACH",
        completed: 4,
        coach: 0,
        full: 1,
        other: 0,
      },
    ],
  });
});
