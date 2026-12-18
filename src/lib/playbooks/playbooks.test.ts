import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePlaybookPayload } from "./api";
import { applyTemplate, editSection, initialForm, marketSymbols, payload, warnings } from "./editor";
import { templates } from "./templates";
import { conflicts, linkedRules, newRule, renderRule, toggle } from "./rules";
import { calculateStrategyAnalytics } from "./calculateStrategyAnalytics";
import type { PlaybookStrategyDto } from "@/types/playbooks";

test("All 13 editable samples are valid and have confirmations and risk rules", () => {
  assert.equal(new Set(templates.map((t) => t.name)).size, 13);
  for (const t of templates) {
    const form = applyTemplate(initialForm(), t);
    assert.equal(warnings(form).length, 0, t.name);
    const { data, errors } = normalizePlaybookPayload(payload(form, false));
    assert.deepEqual(errors, [], t.name);
    assert.ok(
      data.description && data.entryRules && data.exitRules && data.riskRules && data.checklistItems.length,
    );
  }
});
test("EMA limits round trip without freezing their rendered values", () => {
  const form = applyTemplate(initialForm(), templates[0]);
  form.minRiskReward = "2";
  form.riskPerTrade = "0.75";
  form.checklistTemplateIds = ["a", "b"];
  const saved = normalizePlaybookPayload(payload(form, false)).data;
  assert.match(saved.riskRules!, /R:R is 2/);
  assert.doesNotMatch(saved.riskRules!, /1\.5/);
  assert.match(saved.riskRules!, /0\.75%/);
  const edit = initialForm({
    ...saved,
    checklists: [{ id: "a" }, { id: "b" }],
  } as unknown as PlaybookStrategyDto);
  edit.minRiskReward = "3";
  const updated = normalizePlaybookPayload(payload(edit, false)).data;
  assert.match(updated.riskRules!, /R:R is 3/);
  assert.deepEqual(updated.checklistTemplateIds, ["a", "b"]);
  assert.equal(updated.description, saved.description);
});
test("custom limits and sessions raise warnings without text mutation", () => {
  const cfg = {
    minRiskReward: 2,
    riskPerTrade: 1,
    sessionFilter: "Tokyo",
    maxDailyRisk: 4,
    maxTradesPerDay: 5,
    maxOpenPositions: 2,
    newsFilter: "15 minutes",
  };
  const text = [
    "Minimum planned R:R is 1.5",
    "Risk maximum 2% per trade",
    "Trade only during London",
    "Daily limit 3%",
    "Max 7 trades per day",
    "Max 4 open positions",
    "Avoid news for 30 minutes",
    "ریسک هر معامله ۲٪",
  ];
  for (const rule of text) {
    assert.equal(conflicts(rule, cfg).length, 1, rule);
    assert.equal(renderRule(rule, cfg), rule);
  }
  for (const rule of [
    ...Object.values(linkedRules),
    "Take partial profit at 1R",
    "Risk/Reward is at least 1:2",
  ])
    assert.equal(conflicts(rule, cfg).length, 0, rule);
});
test("archive-safe draft validation, rule order and multi-market choices", () => {
  const form = initialForm();
  form.name = "Plan";
  assert.equal(normalizePlaybookPayload(payload(form, true)).data.isActive, false);
  assert.ok(normalizePlaybookPayload(payload(form, false)).errors.length);
  form.rules = [newRule("CONTEXT", "a"), newRule("INVALIDATION", "b")];
  assert.deepEqual(
    payload(form, false).rules.map((r) => r.sortOrder),
    [0, 1],
  );
  form.maxOpenPositions = "1.5";
  assert.ok(normalizePlaybookPayload(payload(form, false)).errors.length);
  assert.deepEqual(marketSymbols("Metals"), ["XAUUSD", "XAGUSD"]);
  const list = marketSymbols(toggle("Crypto", "Metals"));
  for (const symbol of ["XAUUSD", "ETHUSD", "SOLUSD", "BTCUSD"]) assert.ok(list.includes(symbol));
  assert.ok(!list.includes("EURUSD"));
});
test("analytics exclude open, missing and unreviewed outcomes and distinguish zero", () => {
  const trade = {
    id: "t",
    symbol: "EURUSD",
    status: "CLOSED",
    profitLoss: 10,
    openedAt: "2026-02-02",
    strategyReview: {
      totalRules: 2,
      followedRules: 1,
      violatedRules: 1,
      followedPlan: "PARTIAL",
      compliancePercent: 50,
    },
  };
  const a = calculateStrategyAnalytics([
    trade,
    { ...trade, profitLoss: -10, strategyReview: null },
    { ...trade, profitLoss: null, strategyReview: null },
    {
      ...trade,
      status: "OPEN",
      openedAt: "2026-02-03",
      strategyReview: { ...trade.strategyReview, followedPlan: "NOT_REVIEWED", compliancePercent: 0 },
    },
  ]);
  assert.equal(a.totalTrades, 4);
  assert.equal(a.measuredCount, 2);
  assert.equal(a.netPnl, 0);
  assert.equal(a.winRate, 50);
  assert.equal(a.compliance, 50);
  assert.equal(a.reviewedCount, 1);
  assert.match(a.lastUsed!, /^2026-02-03/);
  assert.equal(calculateStrategyAnalytics([]).compliance, null);
  assert.equal(calculateStrategyAnalytics([trade, { ...trade, currency: "EUR" }]).currency, null);
});

test("bulk insertion and removal preserve importance, descriptions and other sections", () => {
  const a = { ...newRule("ENTRY", "First"), isRequired: false, description: "Keep this" };
  const b = { ...newRule("ENTRY", "Last"), description: "Last note" };
  const exit = newRule("EXIT", "Exit");
  const result = editSection([a, exit, b], "ENTRY", "First\nMiddle\nLast");
  assert.deepEqual(
    result.filter((r) => r.section === "ENTRY"),
    [a, newRule("ENTRY", "Middle"), b],
  );
  assert.deepEqual(editSection(result, "ENTRY", "First\nLast"), [a, exit, b]);
});
