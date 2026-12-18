export const sections = [
  "Market Context",
  "Setup",
  "Entry",
  "Risk",
  "News",
  "Psychology",
  "Management",
  "Exit",
  "Custom",
];
export const categories = [
  "Pre Trade",
  "Entry Confirmation",
  "Risk Management",
  "Psychology",
  "Trade Management",
  "Exit Review",
  "Custom",
];
export type Answer = "YES" | "NO" | "NA" | null;
export type Item = {
  id?: string;
  title: string;
  description?: string | null;
  section?: string | null;
  isRequired: boolean;
  isCritical: boolean;
  allowNA: boolean;
  expectedAnswer: string;
  helpText?: string | null;
};
export type Template = {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  userId: string | null;
  libraryKey: string | null;
  version: number;
  isDefault: boolean;
  isActive: boolean;
  items: Item[];
};
export type Rule = Item & { sources: string[]; answer: Answer; note: string };
export type Summary = {
  checkedAt?: string | null;
  entryAt?: string | null;
  reviewType?: string | null;
  strategyVersion?: number | null;
  playbookId?: string | null;
  strategySnapshot?: unknown;
  checklistSnapshot?: unknown;
  id: string;
  symbol: string;
  direction: string;
  accountId: string | null;
  playbookName: string | null;
  templateName: string;
  session: string;
  timeframe: string;
  tradeId: string | null;
  status: string;
  outcome: string;
  revision: number;
  updatedAt: string;
  reason: string | null;
  failures: string[];
  criticalFailures: number;
  completed: boolean;
  compliance: number | null;
  completion: number | null;
};
export type Run = Summary & { rules: Rule[] };
export function canonical(text: string) {
  return text
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.?!؟]+$/, "")
    .trim();
}
export function mergeRules(groups: { source: string; items: Item[] }[]) {
  // Identity comes from the source rows. Never equate two decisions by their wording.
  return groups.flatMap((group) =>
    group.items.map<Rule>((row) => ({
      ...row,
      section: sections.includes(row.section || "") ? row.section : "Custom",
      isRequired: row.isRequired || row.isCritical,
      sources: [group.source],
      answer: null,
      note: "",
    })),
  );
}
export function failed(rule: Rule) {
  return !!rule.answer && rule.answer !== "NA" && rule.answer !== rule.expectedAnswer;
}
export function score(rules: Rule[]) {
  const answered = rules.filter((r) => r.answer);
  const evaluable = answered.filter((r) => r.answer !== "NA");
  const violations = evaluable.filter(failed);
  const criticalFailures = violations.filter((r) => r.isCritical).length;
  const missing = rules.some((r) => (r.isCritical || r.isRequired) && !r.answer);
  const completed = !!answered.length && !missing;
  const status = criticalFailures
    ? "criticalFailed"
    : !answered.length
      ? "notStarted"
      : violations.length
        ? "review"
        : missing
          ? "inProgress"
          : answered.length === rules.length || !rules.some((r) => r.isRequired)
            ? "completed"
            : "requiredMet";
  return {
    status,
    completed,
    criticalFailures,
    failures: violations.map((r) => r.title),
    completion: rules.length ? (answered.length * 100) / rules.length : null,
    compliance: evaluable.length ? ((evaluable.length - violations.length) * 100) / evaluable.length : null,
  };
}
export function respond(rules: Rule[], input: unknown): Rule[] | null {
  if (!Array.isArray(input) || input.length !== rules.length) return null;
  const result: Rule[] = [];
  for (const [i, rule] of rules.entries()) {
    const row = input[i];
    if (
      !row ||
      ![null, "YES", "NO", "NA"].includes(row.answer) ||
      (row.answer === "NA" && !rule.allowNA) ||
      typeof row.note !== "string" ||
      row.note.length > 2000
    )
      return null;
    result.push({ ...rule, answer: row.answer, note: row.note.trim() });
  }
  return result;
}
export function statistics(
  rows: Pick<Summary, "outcome" | "completed" | "completion" | "failures" | "criticalFailures">[],
) {
  const checks = rows.filter((r) => r.outcome !== "DRAFT");
  const rates = checks.flatMap((r) => (r.completion === null ? [] : [r.completion]));
  const counts = new Map<string, { title: string; count: number }>();
  for (const r of checks)
    for (const title of r.failures) {
      const key = canonical(title);
      const value = counts.get(key) ?? { title, count: 0 };
      value.count++;
      counts.set(key, value);
    }
  return {
    count: checks.length,
    completed: checks.filter((r) => r.completed).length,
    average: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
    critical: checks.reduce((a, b) => a + b.criticalFailures, 0),
    frequent: [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null,
  };
}
export function percentage(n: number | null) {
  return n === null ? "N/A" : Number(n.toFixed(1)) + "%";
}
