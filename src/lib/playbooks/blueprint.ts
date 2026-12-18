import { z } from "zod";
import {
  extractionSchema,
  marketSchema,
  strategySchema,
  type Rules,
  type Extraction,
  type Strategy,
} from "../ai-backtest/rules";
import { markets, styles } from "./rules";

const line = z.string().trim().min(1).max(400);
const list = z.array(line).max(16);
const names = z.array(z.string().trim().min(1).max(48)).max(12);
export const suggestedItem = z.strictObject({
  title: line,
  importance: z.enum(["optional", "required", "critical"]),
});
export const blueprintSchema = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1800),
  assetClass: z.enum(markets).nullable(),
  symbols: z.array(marketSchema.shape.symbol).max(12),
  timeframes: names,
  direction: z.enum(["BUY_ONLY", "SELL_ONLY", "BOTH"]).nullable(),
  tradingStyle: z.enum(styles).nullable(),
  marketContext: list,
  setupConditions: list,
  entryRules: list,
  exitRules: list,
  stopLoss: line.nullable(),
  takeProfit: line.nullable(),
  riskPercentage: z.number().positive().max(100).nullable(),
  riskRewardRatio: z.number().positive().nullable(),
  dailyTradeLimit: z.number().int().positive().max(100000).nullable(),
  maxOpenPositions: z.number().int().positive().nullable(),
  tradingSessions: list,
  newsFilters: list,
  managementRules: list,
  invalidationRules: list,
  confirmationRules: list,
  checklist: z.array(suggestedItem).min(1).max(40),
  missingInformation: list,
  ambiguousConditions: list,
  unsupportedBacktestRules: list,
  extraction: extractionSchema,
});
export type Blueprint = z.infer<typeof blueprintSchema>;
export const composeSchema = z.strictObject({
  text: z.string().trim().min(3).max(6000),
  bookId: z.string().max(128).optional(),
  version: z.number().int().positive().optional(),
  answers: z
    .array(z.strictObject({ question: line, answer: line }))
    .max(12)
    .default([]),
});
export type ComposeInput = z.infer<typeof composeSchema> & { base?: unknown };
export const commitSchema = z.strictObject({
  jobId: z.string().uuid(),
  mode: z.enum(["new", "version", "link", "checklist"]),
  bookId: z.string().min(1).max(128).optional(),
  version: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(120),
  templateIds: z.array(z.string().min(1).max(128)).max(50),
  createChecklist: z.boolean(),
  checklistTitle: z.string().trim().max(120),
  items: z.array(suggestedItem).max(40),
  confirmed: z.literal(true),
});
export type Commit = z.infer<typeof commitSchema>;
export const descriptions = {
  marketContext: "Market context",
  setupConditions: "Setup conditions",
  entryRules: "Entry rules",
  exitRules: "Exit rules",
  tradingSessions: "Trading sessions",
  newsFilters: "News filters",
  managementRules: "Management rules",
  invalidationRules: "Invalidation rules",
  confirmationRules: "Confirmation rules",
  missingInformation: "Missing information",
  ambiguousConditions: "Ambiguous conditions",
  unsupportedBacktestRules: "Unsupported in Backtest",
};
export function pickStrategy(value: Extraction | Rules | Strategy) {
  return Object.fromEntries(Object.keys(strategySchema.shape).map((k) => [k, value[k as keyof Strategy]]));
}
export function decisions(b: Blueprint) {
  const x = b.extraction;
  return [
    ...new Set([
      ...b.missingInformation,
      ...b.ambiguousConditions,
      ...b.unsupportedBacktestRules,
      ...x.unsupportedConcepts,
      ...x.unresolvedQuestions.map((q) => q.prompt),
    ]),
  ];
}
export function ready(b: Blueprint) {
  return (
    !decisions(b).length &&
    !!b.direction &&
    b.symbols.length === 1 &&
    b.timeframes.length === 1 &&
    marketSchema.shape.timeframe.safeParse(b.timeframes[0]).success &&
    !!b.extraction.stopLoss &&
    !!b.extraction.positionSizing &&
    !!(b.extraction.longEntry.length || b.extraction.shortEntry.length) &&
    !Object.values(b.extraction.management ?? {}).some(Boolean)
  );
}
export function signalText(x: Extraction | Rules) {
  const operand = (o: Rules["longEntry"][number][number]["left"]) => {
    if (o.type === "close") return "Close";
    if (o.type === "value") return String(o.value);
    const i = x.indicators.find((i) => i.id === o.id);
    return i ? [i.kind, i.period, i.timeframe].filter(Boolean).join(" ") : o.id;
  };
  const describe = (rows: Rules["longEntry"]) =>
    rows
      .map((row) =>
        row
          .map((r) =>
            [
              operand(r.left),
              {
                greaterThan: ">",
                lessThan: "<",
                crossesAbove: "crosses above",
                crossesBelow: "crosses below",
              }[r.operator],
              operand(r.right),
            ].join(" "),
          )
          .join(" AND "),
      )
      .join(" OR ");
  return {
    entry: [
      ...(x.longEntry.length ? ["Buy · " + describe(x.longEntry)] : []),
      ...(x.shortEntry.length ? ["Sell · " + describe(x.shortEntry)] : []),
    ],
    exit: [
      ...(x.exitRules.long.length ? ["Close buy · " + describe(x.exitRules.long)] : []),
      ...(x.exitRules.short.length ? ["Close sell · " + describe(x.exitRules.short)] : []),
    ],
  };
}
export function distanceLabel(n: Rules["takeProfit"]) {
  if (!n) return null;
  const value = new Intl.NumberFormat("en-US", {
    useGrouping: false,
    minimumFractionDigits: n.unit === "price" ? 2 : 0,
    maximumFractionDigits: 12,
  }).format(n.value);
  switch (n.unit) {
    case "price":
      return value + " Price Distance";
    case "percent":
      return value + "%";
    case "atr":
      return value + " × ATR (" + n.indicator + ")";
    case "R":
      return value + "R";
    default:
      return value + " " + { tick: "Tick", point: "Point", pip: "Pip" }[n.unit] + (n.value === 1 ? "" : "s");
  }
}
export function languageName(code?: string) {
  if (!code) return "Auto-detect";
  const names: Record<string, string> = {
    fa: "فارسی",
    en: "English",
    zh: "中文",
    tr: "Türkçe",
    es: "Español",
    ar: "العربية",
    ru: "Русский",
  };
  const key = code.toLowerCase().split(/[-_]/)[0];
  if (names[key]) return names[key];
  try {
    return new Intl.DisplayNames([key], { type: "language" }).of(key) || code;
  } catch {
    return code;
  }
}
export function directionName(value: Blueprint["direction"]) {
  return value ? { BUY_ONLY: "Buy Only", SELL_ONLY: "Sell Only", BOTH: "Both Directions" }[value] : null;
}
export function sizeLabel(x: Extraction | Rules) {
  const s = x.positionSizing;
  return s
    ? s.type === "fixedLots"
      ? s.value + (s.value === 1 ? " lot" : " lots")
      : s.value + "% of " + s.basis
    : null;
}
export function fromSimulation(r: Rules): Blueprint {
  const name = r.name || r.symbol + " · " + r.timeframe,
    session = r.session;
  const signals = signalText(r);
  const stopLoss = distanceLabel(r.stopLoss),
    takeProfit = distanceLabel(r.takeProfit);
  const tradingSessions = session
    ? [
        session.start +
          "–" +
          session.end +
          " " +
          r.timezone +
          (session.closeAtEnd ? " · exit at close" : " · entries only"),
      ]
    : [];
  const entryRules = [...signals.entry, "Confirm at candle close and enter at the next open"];
  const size = sizeLabel(r)!;
  const limit = "Maximum " + r.maxTradesPerDay + " entries per day";
  return blueprintSchema.parse({
    schemaVersion: 1,
    name,
    description: [r.symbol, r.timeframe, ...signals.entry].join(" · ").slice(0, 1800),
    assetClass: /^XA[UG]/.test(r.symbol)
      ? "Metals"
      : r.market === "forex"
        ? "Forex"
        : r.market === "crypto"
          ? "Crypto"
          : "Custom",
    symbols: [r.symbol],
    timeframes: [r.timeframe],
    direction: r.longEntry.length ? (r.shortEntry.length ? "BOTH" : "BUY_ONLY") : "SELL_ONLY",
    tradingStyle: null,
    marketContext: [],
    setupConditions: [],
    entryRules,
    exitRules: signals.exit,
    stopLoss,
    takeProfit,
    riskPercentage: r.positionSizing.type === "percentRisk" ? r.positionSizing.value : null,
    riskRewardRatio:
      r.takeProfit?.unit === "R"
        ? r.takeProfit.value
        : r.takeProfit?.unit === r.stopLoss.unit
          ? r.takeProfit.value / r.stopLoss.value
          : null,
    dailyTradeLimit: r.maxTradesPerDay,
    maxOpenPositions: 1,
    tradingSessions,
    newsFilters: [],
    managementRules: [],
    invalidationRules: [],
    confirmationRules: [],
    checklist: [
      ...entryRules,
      ...tradingSessions,
      "Stop · " + stopLoss,
      ...(takeProfit ? ["Target · " + takeProfit] : []),
      size,
      limit,
      "Maximum one open position",
    ].map((title) => ({ title, importance: title.startsWith("Stop") ? "critical" : "required" })),
    missingInformation: [],
    ambiguousConditions: [],
    unsupportedBacktestRules: [],
    extraction: {
      ...pickStrategy(r),
      name,
      assumptions: r.assumptions,
      detectedLanguage: r.detectedLanguage,
      unsupportedConcepts: [],
      unresolvedQuestions: [],
      statedPeriod: { startDate: r.startDate, endDate: r.endDate },
    },
  });
}
