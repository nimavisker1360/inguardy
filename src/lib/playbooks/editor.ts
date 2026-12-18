import { symbolGroups } from "@/lib/ai-backtest/options";
import {
  csv,
  legacySections,
  newRule,
  sections,
  numberFields,
  conflicts,
  missingBindings,
  materialize,
} from "./rules";
import { templateRules, templates } from "./templates";
import type {
  PlaybookRuleSection,
  PlaybookRuleDto,
  PlaybookChecklistItemDto,
  PlaybookStrategyDto,
} from "@/types/playbooks";

export function marketSymbols(markets: string) {
  const symbols: Record<string, string[]> = {
    Stocks: ["AAPL", "MSFT", "NVDA", "TSLA"],
    Futures: ["ES", "NQ", "GC", "CL"],
  };
  for (const group of symbolGroups)
    for (const { symbol } of group.symbols) {
      const key =
        group.title === "Metals and energy" ? (/^XA/.test(symbol) ? "Metals" : "Energy") : group.title;
      (symbols[key] ??= []).push(symbol);
    }
  return [
    ...new Set(
      csv(markets).flatMap((key) => (Object.prototype.hasOwnProperty.call(symbols, key) ? symbols[key] : [])),
    ),
  ];
}
// Preserve the untouched prefix and suffix when lines are inserted in the middle.
// Metadata stays with unchanged rows, or the same line when its title is edited.
export function editSection(rules: PlaybookRuleDto[], section: PlaybookRuleSection, text: string) {
  const rows = rules.filter((r) => r.section === section);
  const lines = text.split("\n");
  let start = 0,
    end = 0;
  while (start < rows.length && rows[start].title === lines[start]) start++;
  while (
    end < rows.length - start &&
    end < lines.length - start &&
    rows[rows.length - 1 - end].title === lines[lines.length - 1 - end]
  )
    end++;
  const next = lines.map((title, i) => {
    const old =
      i < start
        ? rows[i]
        : i >= lines.length - end
          ? rows[i + rows.length - lines.length]
          : i < rows.length - end
            ? rows[i]
            : undefined;
    return old ? { ...old, title } : newRule(section, title);
  });
  let n = 0;
  const output: PlaybookRuleDto[] = [];
  for (const rule of rules) {
    if (rule.section !== section) {
      output.push(rule);
      continue;
    }
    if (n < next.length) output.push(next[n]);
    n++;
    if (n === rows.length) output.push(...next.slice(n));
  }
  return rows.length ? output : next.length ? [...output, ...next] : output;
}
export function initialRules(book?: PlaybookStrategyDto) {
  if (!book) return [];
  const rules: PlaybookRuleDto[] = book.rules.map((r) => ({
    id: r.id,
    section: r.section,
    title: r.titleTemplate || r.title,
    description: r.descriptionTemplate || (r.description === r.title ? null : r.description),
    isRequired: r.isRequired,
    sortOrder: r.sortOrder,
  }));
  for (const [key, section] of Object.entries(legacySections)) {
    const direct = book[key as keyof typeof legacySections];
    if (!direct || rules.some((r) => r.section === section)) continue;
    for (const title of direct.split("\n").filter(Boolean)) rules.push(newRule(section, title));
  }
  return rules;
}
export function initialForm(book?: PlaybookStrategyDto) {
  const market = book?.marketType;
  return {
    name: book?.name ?? "",
    description: book?.description ?? "",
    marketType: market
      ? csv(market)
          .map((x) =>
            x.toLowerCase() === "other" ? "Custom" : x[0].toUpperCase() + x.slice(1).toLowerCase(),
          )
          .join(", ")
      : book
        ? ""
        : "Forex",
    tradingStyle: book?.tradingStyle ?? "",
    symbols: book?.symbols ?? "",
    timeframes: book?.timeframes ?? "",
    direction:
      book?.direction === "LONG"
        ? "BUY_ONLY"
        : book?.direction === "SHORT"
          ? "SELL_ONLY"
          : (book?.direction ?? "BOTH"),
    riskPerTrade: String(book?.riskPerTrade ?? ""),
    minRiskReward: String(book?.minRiskReward ?? ""),
    maxDailyRisk: String(book?.maxDailyRisk ?? ""),
    maxTradesPerDay: String(book?.maxTradesPerDay ?? ""),
    maxOpenPositions: String(book?.maxOpenPositions ?? ""),
    sessionFilter: book?.sessionFilter ?? "",
    newsFilter: book?.newsFilter ?? "",
    htfBias: book?.htfBias ?? "",
    exampleWinningTrade: book?.exampleWinningTrade ?? "",
    exampleLosingTrade: book?.exampleLosingTrade ?? "",
    tags: book?.tags ?? "",
    isActive: book?.isDraft ? true : (book?.isActive ?? true),
    rules: initialRules(book),
    checklistItems: book?.checklistItems ?? ([] as PlaybookChecklistItemDto[]),
    linkOptions: Object.fromEntries(
      (book?.checklists ?? []).map((c, i) => [
        c.id,
        { stage: c.stage ?? "BEFORE", isDefault: c.isDefault ?? i === 0 },
      ]),
    ) as Record<string, import("@/types/playbooks").LinkOptions>,
    checklistTemplateIds: book?.checklists.map((c) => c.id) ?? [],
  };
}
export type FormState = ReturnType<typeof initialForm>;
export type TextField = { [K in keyof FormState]: FormState[K] extends string ? K : never }[keyof FormState];
export const extras = ["htfBias", "tags", "exampleWinningTrade", "exampleLosingTrade"] as const;
export function applyTemplate(form: FormState, template: (typeof templates)[number]) {
  const {
    name,
    description,
    marketType,
    symbols,
    timeframes,
    direction,
    riskPerTrade,
    minRiskReward,
    checklistItems,
  } = template;
  return {
    ...initialForm(),
    name,
    description,
    marketType,
    symbols,
    timeframes,
    direction,
    riskPerTrade,
    minRiskReward,
    checklistItems,
    tradingStyle: template.tradingStyle ?? "",
    sessionFilter: template.sessionFilter ?? "",
    newsFilter: template.newsFilter ?? "",
    rules: templateRules(template),
    isActive: form.isActive,
    checklistTemplateIds: form.checklistTemplateIds,
    linkOptions: form.linkOptions,
  };
}
export function payload(form: FormState, isDraft: boolean) {
  return {
    ...form,
    isDraft,
    isActive: !isDraft && form.isActive,
    rules: form.rules
      .filter((r) => r.title.trim())
      .map((r, sortOrder) => materialize({ ...r, sortOrder }, form)),
    checklistItems: form.checklistItems
      .filter((r) => r.title.trim())
      .map((r, sortOrder) => ({ ...r, sortOrder })),
  };
}
export function overview(form: FormState) {
  return [
    ...sections.map((section) => ({
      section,
      rules: form.rules
        .filter((r) => r.section === section && r.title.trim())
        .map((r) => materialize(r, form)),
    })),
  ].filter((group) => group.rules.length);
}
export function warnings(form: FormState) {
  return [...form.rules, ...form.checklistItems].flatMap((r, index) => {
    const raw = r.title + "\n" + (r.description || "");
    return [
      ...conflicts(raw, form).map(({ field, found }) => ({ index, field, found, title: r.title })),
      ...missingBindings(raw, form).map((field) => ({ index, field, found: "", title: r.title })),
    ];
  });
}
export const summaryFields = [
  "marketType",
  "symbols",
  "timeframes",
  "tradingStyle",
  "direction",
  ...numberFields,
  "sessionFilter",
  "newsFilter",
  ...extras,
] as const;
export function labelKey(key: string) {
  if (key === "marketType") return "market";
  if (key === "riskPerTrade") return "maxRisk";
  return key;
}
export function displayValue(key: TextField, value: string, p: (k: string) => string) {
  if (!value) return "—";
  if (key === "marketType")
    return csv(value)
      .map((m) => (p(m).startsWith("journal.playbooks.") ? m : p(m)))
      .join(", ");
  if (key === "direction" || key === "tradingStyle") return p(value);
  if (key === "riskPerTrade" || key === "maxDailyRisk") return value + "%";
  if (key === "minRiskReward") return "1:" + value;
  return value;
}
