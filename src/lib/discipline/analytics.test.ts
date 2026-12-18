import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregate,
  classify,
  defaults,
  discipline,
  groups,
  matches,
  monday,
  performance,
  ruleTable,
  weekly,
  type Rule,
  type Trade,
} from "./analytics";
import { context, evidence, renderCoach } from "@/server/discipline/coach";
import { settings } from "@/server/discipline/data";

function rule(key: Rule["component"], result: Rule["result"] = "pass", critical = false): Rule {
  return { key, component: key, title: key, source: "A", result, critical, late: false };
}
function trade(i: number, net: number | null = 10, override: Partial<Trade> = {}): Trade {
  return {
    id: String(i),
    accountId: "a",
    book: "b",
    name: "Beta",
    version: "1",
    currency: "USD",
    symbol: "EURUSD",
    timeframe: "M5",
    session: "London",
    direction: "BUY",
    source: "MANUAL",
    opened: new Date(Date.UTC(2026, 11, 14, i)).toISOString(),
    closed: new Date(Date.UTC(2026, 11, 14, i, 30)).toISOString(),
    net,
    r: net === null ? null : net / 10,
    rules: [rule("strategy"), rule("risk")],
    pre: true,
    lateReview: false,
    riskExceeded: null,
    dailyLimit: 2,
    psychologyReviewed: false,
    ...override,
  };
}
test("no fabricated outcomes or scores for an empty journal", () => {
  const d = aggregate([], defaults);
  assert.equal(d.overview.total, 0);
  assert.deepEqual(d.days, []);
  for (const k of [
    "net",
    "winRate",
    "profitFactor",
    "drawdown",
    "averageR",
    "score",
    "critical",
    "compliance",
    "preTrade",
  ] as const)
    assert.equal(d.overview[k], null);
  assert.ok(d.comparison.every((g) => g.total === 0 && g.average === null));
});
test("chronological drawdown, fees already included, break-even, holding and frequency", () => {
  const s = performance([trade(3, -20), trade(4, 5), trade(2, -10), trade(1, 40), trade(5, 0)]);
  assert.equal(s.net, 15);
  assert.equal(s.average, 3);
  assert.equal(s.expectancy, 3);
  assert.equal(s.winRate, 40);
  assert.equal(s.drawdown, 30);
  assert.equal(s.profitFactor, 1.5);
  assert.equal(s.averageR, 0.3);
  assert.equal(s.frequency, 5);
  assert.equal(s.minutes, 30);
  assert.equal(performance([trade(1), trade(2, 10, { closed: null })]).drawdown, null);
});
test("all winners, all losers, zero and missing recorded risk", () => {
  const wins = performance([trade(0), trade(1)]);
  assert.equal(wins.winRate, 100);
  assert.equal(wins.profitFactor, null);
  assert.equal(wins.drawdown, 0);
  const losses = performance([trade(1, -10), trade(2, -30)]);
  assert.equal(losses.winRate, 0);
  assert.equal(losses.profitFactor, 0);
  assert.equal(losses.drawdown, 40);
  const flat = performance([trade(1, 0, { r: null }), trade(2, null)]);
  assert.equal(flat.count, 1);
  assert.equal(flat.profitFactor, null);
  assert.equal(flat.averageR, null);
});
test("no checklist or playbook, missing answers and N/A are not breaches", () => {
  const t = trade(0, 30, { book: "none", rules: [], pre: null });
  assert.equal(classify(t), groups[3]);
  const d = discipline([t], defaults);
  assert.equal(d.compliance, null);
  assert.equal(d.preTrade, null);
  assert.equal(d.score, null);
  t.rules = [rule("risk", "na", true), rule("strategy", "missing")];
  assert.equal(classify(t), groups[3]);
  assert.equal(discipline([t], defaults).critical, null);
  t.rules.push(rule("psychology"));
  assert.equal(classify(t), groups[1]);
  assert.equal(discipline([t], defaults).compliance, 100);
});
test("critical vs late precedence, score renormalization, configurable ceiling and coverage", () => {
  const t = trade(1, 4, { rules: [rule("strategy"), rule("risk", "fail", true)] });
  assert.equal(classify(t), groups[2]);
  const d = discipline([t], defaults);
  assert.equal(d.critical, 1);
  assert.equal(d.coverage, 65);
  assert.equal(d.score, 3500 / 65);
  assert.equal(discipline([t], { ...defaults, criticalCap: 20 }).score, 20);
  assert.equal(discipline([t], { ...defaults, minimum: 66 }).score, null);
  assert.equal(discipline([t, trade(2, 0, { rules: [] })], defaults).score, null);
  t.lateReview = true;
  t.pre = false;
  assert.equal(classify(t), groups[4]);
  assert.equal(discipline([t], defaults).preTrade, 0);
  assert.equal(discipline([t], defaults).critical, 1);
  assert.equal(
    settings.safeParse({ weights: { ...defaults.weights, risk: 45 }, minimum: 30, criticalCap: null })
      .success,
    false,
  );
});
test("all four components apply once and each group gets a disjoint sample", () => {
  const all = [
    trade(1),
    trade(2, 2, {
      rules: [rule("strategy"), rule("risk", "fail"), rule("psychology"), rule("preTrade", "fail")],
    }),
    trade(3, -1, { rules: [rule("risk", "fail", true)] }),
    trade(4, 0, { rules: [] }),
    trade(5, 40, { lateReview: true }),
  ];
  assert.equal(discipline([all[1]], defaults).score, 50);
  const d = aggregate(all, defaults);
  assert.deepEqual(
    d.comparison.map((g) => g.ids),
    [["1"], ["2"], ["3"], ["4"], ["5"]],
  );
  assert.equal(d.days[0].critical, 1);
  assert.equal(d.months[0].total, 5);
  assert.equal(d.sessions[0].net, 51);
  assert.equal(d.weekdays[0].key, "1 Mon");
});
test("rule pass/fail, unanswered, N/A, realized R, net difference and identities", () => {
  const rows = [
    trade(1, 25),
    trade(2, -10, { version: "2", rules: [rule("risk", "fail")] }),
    trade(3, null, { rules: [rule("risk", "missing")] }),
    trade(4, 10, { rules: [rule("risk", "na")] }),
    trade(5, 100, { rules: [{ ...rule("risk"), key: "other-definition" }] }),
  ];
  const [r, ...other] = ruleTable(rows);
  assert.equal(other.length, 2);
  assert.deepEqual(r.versions, ["1", "2"]);
  assert.deepEqual(
    [r.evaluated, r.passed, r.failed, r.unanswered, r.na, r.rate, r.delta, r.passR, r.failR],
    [2, 1, 1, 1, 1, 50, 35, 2.5, -1],
  );
  assert.deepEqual(r.violated, ["2"]);
});
test("multiple currencies never share money, but normalized R and win rate remain available", () => {
  const rows = [
    trade(0, 10),
    trade(1, -20, { accountId: "e", currency: "EUR", rules: [rule("risk", "fail")] }),
  ];
  const s = performance(rows);
  assert.deepEqual(
    [s.net, s.drawdown, s.profitFactor, s.average, s.expectancy, ruleTable(rows)[0].delta],
    [null, null, null, null, null, null],
  );
  assert.equal(s.averageR, -0.5);
  assert.equal(s.winRate, 50);
});
test("all filters and unknown dates", () => {
  const t = trade(1);
  const f = {
    from: "2026-12-14",
    to: "2026-12-14",
    accountId: "a",
    book: "b",
    version: "1",
    session: "London",
    timeframe: "M5",
    direction: "BUY",
    symbol: "EURUSD",
  };
  assert.ok(matches(t, f));
  assert.ok(!matches({ ...t, opened: null }, f));
  for (const key of Object.keys(f))
    assert.ok(!matches(t, { ...f, [key]: key === "from" ? "2027-01-01" : "0" }));
});
test("UTC weekly deltas and independent week boundaries", () => {
  const row = trade(0, 10, { rules: [rule("strategy", "fail"), rule("risk")] });
  const start = monday(Date.parse("2026-12-20T23:59:59Z"));
  assert.equal(start, "2026-12-14");
  const week = weekly([trade(-1), row, trade(168)], defaults, start);
  assert.equal(week.total, 1);
  assert.equal(week.compliance, 50);
  assert.equal(week.change, -50);
  assert.equal(week.most?.title, "strategy");
  assert.equal(week.best?.rate, 50);
  assert.equal(weekly([row], defaults, start).change, null);
});
test("loss sequences use prior closes and limits do not leak across accounts", () => {
  const all = [
    trade(1, -1),
    trade(2, -1),
    trade(3, 1, { symbol: "XAUUSD", riskExceeded: true }),
    trade(4, 1, { accountId: "other" }),
  ];
  const result = context(all);
  assert.deepEqual([...result.after], ["3"]);
  assert.deepEqual([...result.excess], ["3"]);
  const f = evidence(all, [all[2]], defaults);
  for (const key of ["risk", "limit"]) assert.equal(f.find((r) => r.topic === key)?.values.exceeded, 1);
  assert.equal(f.find((r) => r.topic === "losses")?.values["after losses"], 1);
  all[1].closed = all[2].opened;
  assert.equal(context(all).after.size, 0);
});
test("coach cannot output unverified statistics or trade IDs", () => {
  const rows = Array.from({ length: 10 }, (_, i) => trade(i));
  const facts = evidence(rows, rows, defaults);
  assert.equal(renderCoach(evidence([], [], defaults), null).source, "insufficient");
  const input = {
    summary: 0,
    strength: 1,
    weakness: facts.findIndex((f) => f.tone === "weakness"),
    priority: 0,
    plan: 0,
    checklist: 0,
  };
  assert.equal(renderCoach(facts, input).source, "OpenAI");
  assert.equal(renderCoach(facts, { ...input, summary: 5000 }).source, "computed");
  assert.equal(renderCoach(facts, { ...input, claim: "guarantee" }).source, "computed");
});
