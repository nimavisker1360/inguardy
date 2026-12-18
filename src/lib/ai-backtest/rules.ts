import { definitions, type Feature } from "./features";
import { z } from "zod";
import { historicalFrameMs } from "@/lib/historical-csv";
import { responseLanguageCodes } from "./options";

export const responseLanguageSchema = z.enum(["auto", ...responseLanguageCodes]);

export const engineVersion = "2.0.0";
export const frames = ["M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1"] as const;
const timeframe = z.enum(frames);
const date = z.iso.date();
const zone = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return /^[a-z_][a-z_0-9+/-]*$/i.test(value);
    } catch {
      return false;
    }
  }, "Use an IANA timezone such as Europe/London.");
const positive = z.number().positive().max(1e10);
const indicatorId = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/i);
export const kinds = [
  "EMA",
  "SMA",
  "RSI",
  "ATR",
  "priorHigh",
  "priorLow",
  ...(Object.keys(definitions) as Feature[]),
] as const;
const indicator = z.strictObject({
  id: indicatorId,
  kind: z.enum(kinds),
  period: z.number().int().min(2).max(200),
  timeframe: timeframe.nullable(),
});
const operand = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("close") }),
  z.strictObject({ type: z.literal("value"), value: z.number().min(-1e10).max(1e10) }),
  z.strictObject({ type: z.literal("indicator"), id: indicatorId }),
]);
const condition = z.strictObject({
  operator: z.enum(["greaterThan", "lessThan", "crossesAbove", "crossesBelow"]),
  left: operand,
  right: operand,
});
// Conditions within a group are AND. Groups are OR. An empty list disables the signal.
export const expression = z.array(z.array(condition).min(1).max(8)).max(8);
const priceDistance = z.union([
  z.strictObject({ unit: z.enum(["price", "percent", "pip", "point", "tick"]), value: positive }),
  z.strictObject({ unit: z.literal("atr"), indicator: indicatorId, value: positive }),
]);
const target = z.union([priceDistance, z.strictObject({ unit: z.literal("R"), value: positive })]);
const sizing = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("fixedLots"), value: positive }),
  z.strictObject({ type: z.literal("percentRisk"), value: positive.max(100), basis: z.enum(["balance", "equity"]) }),
]);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const hoursSchema = z.strictObject({
  timezone: zone,
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  start: clock,
  end: clock,
});
const session = z.strictObject({ start: clock, end: clock, closeAtEnd: z.boolean() });
const note = z.string().trim().min(1).max(400);
const notes = z.array(note).max(12);
export const question = z.strictObject({ prompt: note, options: z.array(z.string().trim().min(1).max(120)).max(5) });

export const strategySchema = z.strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  indicators: z.array(indicator).max(12),
  longEntry: expression,
  shortEntry: expression,
  exitRules: z.strictObject({ long: expression, short: expression }),
  stopLoss: priceDistance,
  takeProfit: target.nullable(),
  positionSizing: sizing,
  timezone: zone,
  session: session.nullable(),
  maxTradesPerDay: z.number().int().min(1).max(100),
  allowSameOpenReentry: z.boolean().default(true),
});

export const extractionSchema = strategySchema.extend({
  management: z
    .strictObject({ trailingStop: note.nullable(), breakEven: note.nullable(), partialTakeProfit: note.nullable() })
    .optional(),
  stopLoss: priceDistance.nullable(),
  positionSizing: sizing.nullable(),
  detectedLanguage: z.string().trim().min(1).max(64),
  statedPeriod: z.strictObject({ startDate: date, endDate: date }).nullable().optional(),
  assumptions: notes,
  unresolvedQuestions: z.array(question).max(12),
  unsupportedConcepts: notes,
});

export const instrumentSchema = z
  .strictObject({
    contractSize: positive,
    tickSize: positive,
    pointSize: positive.nullable(),
    pipSize: positive.nullable(),
    volumeMin: positive,
    volumeStep: positive,
    volumeMax: positive,
    quoteCurrency: z.string().regex(/^[A-Z]{3}$/),
  })
  .refine((s) => s.volumeMax >= s.volumeMin && s.volumeMin >= s.volumeStep, "Check instrument lot limits and step.");

const period = z.strictObject({ startDate: date, endDate: date });
export const marketSchema = z.strictObject({
  market: z.enum(["forex", "crypto", "other"]),
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(48)
    .regex(/^[A-Za-z0-9:._/!#-]+$/),
  timeframe,
});
const source = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("inguardy"),
    provider: z.enum(["reference", "twelve", "fxArchive"]),
    version: z.string().min(1).max(80),
    zeroConfirmed: z.boolean().optional(),
  }),
  z.strictObject({ kind: z.literal("mt5"), accountId: z.string().min(1).max(128) }),
  z.strictObject({
    kind: z.literal("csv"),
    offsetMinutes: z.number().int().min(-840).max(840),
    filename: z.string().min(1).max(200),
  }),
]);
export const settingsSchema = marketSchema.extend({
  ...period.shape,
  dataSource: source,
  outOfSample: period.nullable(),
  initialCapital: positive,
  accountCurrency: z.string().regex(/^[A-Z]{3}$/),
  priceBasis: z.enum(["mid", "bid"]),
  quoteToAccountRate: positive.nullable(),
  commission: z.number().min(0).max(1e6),
  spread: z.number().min(0).max(1e6),
  slippage: z.number().min(0).max(1e6),
  instrument: instrumentSchema.nullable(),
  marketClosures: z.array(z.strictObject({ from: z.iso.datetime(), to: z.iso.datetime() })).max(40),
  customMarketHours: hoursSchema.nullable(),
  extraHours: z.array(hoursSchema).max(20).optional(),
  calendarMode: z.enum(["broker", "estimated", "manual"]).optional(),
  spreadMode: z.enum(["historical", "fixed"]).optional(),
  swap: z
    .strictObject({
      long: z.number().min(-1e6).max(1e6),
      short: z.number().min(-1e6).max(1e6),
      timezone: zone,
      rollover: clock,
      tripleDay: z.number().int().min(-1).max(6),
    })
    .nullable()
    .optional(),
  marginPerLot: positive.nullable().optional(),
  commissionSource: z.enum(["history", "manual"]).optional(),
  validation: z.boolean().optional(),
});

export const rulesSchema = settingsSchema
  .extend({
    ...strategySchema.shape,
    schemaVersion: z.literal(1),
    originalText: z
      .string()
      .min(1)
      .max(16000)
      .refine((text) => text.trim().length > 0),
    detectedLanguage: extractionSchema.shape.detectedLanguage,
    entryTiming: z.literal("nextOpenAfterClose"),
    orderType: z.literal("market"),
    maxConcurrentPositions: z.literal(1),
    assumptions: notes,
    unresolvedQuestions: z.array(question).length(0),
    unsupportedConcepts: notes.length(0),
  })
  .superRefine((rules, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", message, path: [path] });
    if (!rules.longEntry.length && !rules.shortEntry.length) issue("longEntry", "Add a long or short entry condition.");
    if (rules.session && (rules.session.start === rules.session.end || ["D1", "W1"].includes(rules.timeframe)))
      issue("session", "Session hours must differ and require an intraday timeframe.");
    if (rules.dataSource.kind === "mt5" && rules.priceBasis !== "bid")
      issue("priceBasis", "MT5 history requires bid candles.");
    if (rules.calendarMode === "broker" && rules.dataSource.kind !== "mt5")
      issue("calendarMode", "Select an MT5 account.");
    if (
      (rules.market === "other" || rules.calendarMode === "manual") &&
      rules.calendarMode !== "broker" &&
      (!rules.customMarketHours || rules.customMarketHours.start === rules.customMarketHours.end)
    ) {
      issue("customMarketHours", "Set trading hours and weekdays for this market.");
    }
    if (rules.extraHours?.some((h) => h.start === h.end))
      issue("extraHours", "Market intervals must have different endpoints.");
    if (rules.spreadMode === "historical" && rules.dataSource.kind === "csv" && !rules.instrument?.pointSize)
      issue("instrument", "Enter point size for historical spread.");
    if (rules.marketClosures.some((closure) => Date.parse(closure.from) >= Date.parse(closure.to)))
      issue("marketClosures", "Closure end must be after its start.");
    if (rules.dataSource.kind !== "mt5" && !rules.instrument)
      issue("instrument", "Enter the instrument contract and lot specifications.");
    if (
      rules.dataSource.kind === "inguardy" &&
      !rules.dataSource.zeroConfirmed &&
      (!rules.spread || !rules.commission || !rules.slippage || !rules.swap || !rules.swap.long || !rules.swap.short)
    )
      issue("dataSource", "Confirm zero or omitted execution costs in Advanced settings.");
    const periods = [rules, ...(rules.outOfSample ? [rules.outOfSample] : [])];
    for (const { startDate, endDate } of periods) {
      const start = Date.parse(startDate),
        end = Date.parse(endDate) + 86_400_000;
      if (!(end > start) || end > Date.now()) issue("endDate", "Choose an ordered UTC date range ending before today.");
      if ((end - start) / historicalFrameMs[rules.timeframe] > (rules.dataSource.kind === "inguardy" ? 29000 : 24000))
        issue("endDate", "Shorten the date range to fit the candle limit.");
    }
    if (rules.outOfSample && rules.outOfSample.startDate <= rules.endDate)
      issue("outOfSample", "The out-of-sample period must start after the main period ends.");
    const ids = new Map(rules.indicators.map((item) => [item.id, item]));
    if (ids.has("close")) issue("indicators", "Use a different ID from close.");
    if (ids.size !== rules.indicators.length) issue("indicators", "Indicator IDs must be unique.");
    for (const item of rules.indicators) {
      if (item.kind.startsWith("session") && !rules.session) issue("session", "Specify strategy session hours.");
      if (item.timeframe && historicalFrameMs[item.timeframe] < historicalFrameMs[rules.timeframe])
        issue("indicators", "Indicator timeframe must be the selected timeframe or higher.");
    }
    for (const clause of [rules.longEntry, rules.shortEntry, rules.exitRules.long, rules.exitRules.short].flat(2)) {
      for (const operand of [clause.left, clause.right]) {
        if (operand.type === "indicator" && !ids.has(operand.id))
          issue("indicators", `Unknown indicator ${operand.id}.`);
      }
    }
    for (const level of [rules.stopLoss, rules.takeProfit]) {
      if (level?.unit === "atr" && ids.get(level.indicator)?.kind !== "ATR")
        issue("indicators", "ATR distance must reference an ATR indicator.");
    }
  });

export const candleSchema = z
  .object({
    time: z.iso.datetime(),
    closeAt: z.iso.datetime().optional(),
    realVolume: z.number().nonnegative().optional(),
    spreadPoints: z.number().nonnegative().max(1e8).optional(),
    open: positive,
    high: positive,
    low: positive,
    close: positive,
    volume: z.number().min(0).optional(),
  })
  .refine(
    (bar) => bar.high >= Math.max(bar.open, bar.close) && bar.low <= Math.min(bar.open, bar.close),
    "Invalid OHLC prices.",
  );

export const runRequestSchema = z.strictObject({
  extractionId: z.string().uuid(),
  settings: settingsSchema,
  strategy: strategySchema,
  csv: z.string().min(1).max(2_500_000).nullable(),
  reuseRunId: z.string().uuid().nullable().optional(),
  responseLanguage: responseLanguageSchema.optional(),
  approved: z.literal(true),
});
export const extractRequestSchema = z
  .strictObject({
    source: marketSchema,
    text: z.string().max(10000),
    playbookId: z.string().max(128).nullable(),
    answers: z.array(z.strictObject({ question: note, answer: note })).max(12),
    language: responseLanguageSchema,
  })
  .refine((input) => input.text.trim() || input.playbookId, "Enter a strategy or select a Playbook.");

export type Rules = z.infer<typeof rulesSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Strategy = z.infer<typeof strategySchema>;
export type Extraction = z.infer<typeof extractionSchema>;
export type Instrument = z.infer<typeof instrumentSchema>;
export type Operand = z.infer<typeof operand>;
export type Expression = z.infer<typeof expression>;
export type ExtractRequest = z.infer<typeof extractRequestSchema>;

export function normalizeStrategyNumbers(text: string) {
  return text
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/٫/g, ".")
    .replace(/٬(?=\d)/g, "");
}
