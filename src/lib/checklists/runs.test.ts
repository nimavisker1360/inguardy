import { timing, distance, realizedR, disciplineRate } from "./discipline";
import { normalizePlaybookPayload } from "../playbooks/api";
import test from "node:test";
import assert from "node:assert/strict";
import { score, statistics, mergeRules, respond, type Rule } from "./run";
const rule = (patch: Partial<Rule> = {}): Rule => ({
  title: "I checked exposure.",
  section: "Risk",
  isRequired: true,
  isCritical: false,
  answer: null,
  expectedAnswer: "YES",
  allowNA: true,
  note: "",
  sources: [],
  ...patch,
});
test("Unanswered, negative and not applicable are distinct", () => {
  assert.equal(score([]).completion, null);
  assert.equal(score([rule()]).status, "notStarted");
  const partial = score([rule({ answer: "YES" }), rule()]);
  assert.equal(partial.status, "inProgress");
  assert.equal(partial.completion, 50);
  assert.equal(partial.compliance, 100);
  const all = score([rule({ answer: "YES" }), rule({ answer: "NO" }), rule({ answer: "NA" })]);
  assert.equal(all.status, "review");
  assert.equal(all.completed, true);
  assert.equal(all.compliance, 50);
  assert.equal(all.completion, 100);
  assert.equal(score([rule({ answer: "NA" })]).compliance, null);
});
test("Completing required rules permits optional omissions", () => {
  const yes = rule({ answer: "YES" });
  assert.equal(score([yes, rule({ isRequired: false })]).status, "requiredMet");
  assert.equal(score([yes]).status, "completed");
  assert.equal(score([rule({ answer: "NO", expectedAnswer: "NO" })]).compliance, 100);
  assert.equal(score([rule({ answer: "YES", expectedAnswer: "NO" })]).status, "review");
});
test("Similar text across sources keeps independent identities and answers", () => {
  const rows = mergeRules([
    { source: "Book", items: [rule({ isRequired: false })] },
    {
      source: "Risk",
      items: [
        rule({ title: " i CHECKED  exposure", isCritical: true, allowNA: false, isRequired: false }),
        rule({ expectedAnswer: "NO" }),
      ],
    },
  ]);
  assert.equal(rows.length, 3);
  assert.ok(rows[1].isRequired && rows[1].isCritical);
  assert.equal(rows[1].allowNA, false);
  assert.deepEqual(rows[0].sources, ["Book"]);
  assert.deepEqual(rows[1].sources, ["Risk"]);
  assert.equal(rows[0].answer, null);
});
test("Do not trust submitted rule definitions, answers or note size", () => {
  const critical = rule({ isCritical: true, allowNA: false });
  assert.equal(respond([critical], [{ answer: "NA", note: "", allowNA: true }]), null);
  assert.equal(respond([critical], [{ answer: "yes", note: "" }]), null);
  assert.equal(respond([critical], []), null);
  assert.equal(respond([critical], [{ answer: "YES", note: "a".repeat(2001) }]), null);
  assert.equal(
    respond([{ ...critical, allowNA: true }], [{ answer: "NA", note: " outside session " }])?.[0].note,
    "outside session",
  );
  const n = respond([critical], [{ answer: "NO", note: "", isCritical: false }]);
  assert.ok(n);
  assert.equal(score(n).criticalFailures, 1);
});
for (const size of [20, 50])
  test(size + " items, critical priority even at 100% completion", () => {
    const rules = Array.from({ length: size }, (_, i) =>
      rule({ title: "Condition " + i, answer: i ? "YES" : "NO", isCritical: i === 0 }),
    );
    const result = score(rules);
    assert.equal(result.completion, 100);
    assert.equal(result.compliance, 100 - 100 / size);
    assert.equal(result.status, "criticalFailed");
    assert.equal(result.criticalFailures, 1);
    assert.equal(score([...rules, rule()]).status, "criticalFailed");
  });
test("Statistics ignore drafts and count saved, skipped and journaled decisions once", () => {
  const decision = score([rule({ answer: "NO", isCritical: true })]);
  const stats = statistics(
    ["SAVED", "DRAFT", "SKIPPED", "JOURNALED"].map((outcome) => ({ ...decision, outcome })),
  );
  assert.equal(stats.count, 3);
  assert.equal(stats.critical, 3);
  assert.equal(stats.completed, 3);
  assert.equal(stats.frequent?.count, 3);
  assert.equal(statistics([]).average, null);
});

test("Timestamp classification uses final check, not link time or draft creation", () => {
  const entry = "2026-12-14T07:00:00Z";
  assert.equal(timing(null, entry), "UNKNOWN");
  assert.equal(timing(entry, null), "UNKNOWN");
  assert.equal(timing("2026-12-14T10:00:00.001+03:00", entry), "RETROSPECTIVE");
  assert.equal(timing("2026-12-14T09:59:59+03:00", entry), "PRE_TRADE");
});
test("Pre-trade discipline excludes retrospective and unscored checks including drafts", () => {
  const row = { completed: true, reviewType: "PRE_TRADE", compliance: 75 };
  assert.deepEqual(
    disciplineRate([
      row,
      { ...row, reviewType: "RETROSPECTIVE", compliance: 0 },
      { ...row, completed: false },
      { ...row, compliance: null },
      null,
    ]),
    { discipline: 75, disciplineCount: 1 },
  );
  assert.equal(disciplineRate([]).discipline, null);
});
test("Account, symbol and side must match. Timing and timeframe rank suggestions", () => {
  const t = {
    id: "a",
    accountId: "one",
    symbol: "XAUUSD",
    direction: "BUY",
    openedAt: new Date(10000),
    playbookId: null,
    timeframe: "M5",
  };
  const r = { ...t, checkedAt: new Date(9000) };
  assert.equal(distance(t, r), 1000);
  assert.equal(distance(t, { ...r, accountId: null }), 1000);
  assert.equal(distance(t, { ...r, accountId: "two" }), null);
  assert.equal(distance(t, { ...r, direction: "SELL" }), null);
  assert.equal(distance(t, { ...r, symbol: "XAGUSD" }), null);
  assert.ok(distance(t, { ...r, timeframe: "M15" })! > 1000);
});
test("Realized R requires valid initial capital risk and closed net result", () => {
  assert.equal(realizedR(-3, 2), -1.5);
  assert.equal(realizedR(0, 2), 0);
  for (const risk of [0, -1, NaN, Infinity, null]) assert.equal(realizedR(10, risk), null);
  assert.equal(realizedR(null, 2), null);
});
test("Link order, stages and one default are scoped to the playbook", () => {
  const input = {
    name: "Plan",
    isDraft: true,
    checklistTemplateIds: ["b", "a", "b"],
    linkOptions: { a: { stage: "AFTER", isDefault: true }, b: { stage: "DURING" } },
  };
  const { data, errors } = normalizePlaybookPayload(input);
  assert.deepEqual(errors, []);
  assert.deepEqual(data.checklistLinks, [
    { checklistTemplateId: "b", sortOrder: 0, stage: "DURING", isDefault: false },
    { checklistTemplateId: "a", sortOrder: 1, stage: "AFTER", isDefault: true },
  ]);
  assert.ok(normalizePlaybookPayload({ ...input, linkOptions: { a: { stage: "invalid" } } }).errors.length);
  assert.ok(
    normalizePlaybookPayload({ ...input, linkOptions: { a: { isDefault: true }, b: { isDefault: true } } })
      .errors.length,
  );
});
