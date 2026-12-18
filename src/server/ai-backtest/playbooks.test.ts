import test from "node:test";
import assert from "node:assert/strict";
import {
  blueprintSchema,
  ready,
  commitSchema,
  composeSchema,
  fromSimulation,
  pickStrategy,
} from "@/lib/playbooks/blueprint";
import { assertStrategyText, validateBlueprint, strictShape } from "./interpret";
import { normalizeStrategyNumbers, type Rules } from "@/lib/ai-backtest/rules";
const strategy: Rules = {
  schemaVersion: 1,
  originalText:
    "روی XAUUSD در تایم‌فریم M5 وقتی EMA 9 از پایین EMA 21 را به سمت بالا قطع کرد و کندل بسته شد، در شروع کندل بعدی خرید انجام بده. حد ضرر ۳ واحد قیمت و حد سود ۶ واحد قیمت باشد. حجم ۰.۱ لات باشد. فقط بین ساعت ۸ تا ۱۶ لندن معامله کن. هم‌زمان فقط یک معامله باز باشد.",
  detectedLanguage: "fa",
  symbol: "XAUUSD",
  market: "forex",
  timeframe: "M5",
  indicators: [
    { id: "fast", kind: "EMA", period: 9, timeframe: "M5" },
    { id: "slow", kind: "EMA", period: 21, timeframe: "M5" },
  ],
  longEntry: [
    [
      {
        left: { type: "indicator", id: "fast" },
        operator: "crossesAbove",
        right: { type: "indicator", id: "slow" },
      },
    ],
  ],
  shortEntry: [],
  exitRules: { long: [], short: [] },
  positionSizing: { type: "fixedLots", value: 0.1 },
  stopLoss: { unit: "price", value: 3 },
  takeProfit: { unit: "price", value: 6 },
  session: { start: "08:00", end: "16:00", closeAtEnd: false },
  timezone: "Europe/London",
  maxConcurrentPositions: 1,
  maxTradesPerDay: 100,
  orderType: "market",
  entryTiming: "nextOpenAfterClose",
  allowSameOpenReentry: false,
  unresolvedQuestions: [],
  unsupportedConcepts: [],
  assumptions: [],
  startDate: "2026-06-13",
  endDate: "2026-09-12",
  dataSource: { kind: "inguardy", provider: "reference", version: "test" },
  accountCurrency: "USD",
  quoteToAccountRate: null,
  commission: 0,
  slippage: 0,
  spread: 0,
  initialCapital: 10000,
  outOfSample: null,
  priceBasis: "bid",
  instrument: null,
  marketClosures: [],
  customMarketHours: null,
};
test("Persian numeric input and EMA, lots, price units and London window round-trip", () => {
  assert.match(normalizeStrategyNumbers(strategy.originalText), /0\.1/);
  const b = validateBlueprint(fromSimulation(strategy));
  assert(ready(b));
  assert.equal(b.riskRewardRatio, 2);
  assert.deepEqual(pickStrategy(b.extraction), { ...pickStrategy(strategy), name: b.name });
  assert.equal(b.direction, "BUY_ONLY");
  assert.equal(b.riskPercentage, null);
  assert(b.checklist.some((i) => i.title.includes("EMA 9 M5 crosses above EMA 21 M5")));
  assert(b.checklist.some((i) => i.title.includes("0.1 lots")));
  assert.equal(b.extraction.statedPeriod?.startDate, strategy.startDate);
});
test("Structured output rejects arbitrary payloads and unresolved indicator references", () => {
  const b = fromSimulation(strategy);
  assert.equal(strictShape(blueprintSchema).additionalProperties, false);
  assert(!blueprintSchema.safeParse({ ...b, script: "anything" }).success);
  assert.throws(() => validateBlueprint({ ...b, extraction: { ...b.extraction, indicators: [] } }));
  assert.throws(() =>
    validateBlueprint({ ...b, extraction: { ...b.extraction, longEntry: [[{ operator: "eval" }]] } }),
  );
});
test("Unresolved decisions, discretionary rules and contradictory risk cannot run", () => {
  const b = fromSimulation(strategy);
  assert(!ready(validateBlueprint({ ...b, newsFilters: ["event window"] })));
  assert(!ready(validateBlueprint({ ...b, riskPercentage: 1 })));
  assert(!ready(validateBlueprint({ ...b, ambiguousConditions: ["چند کندل؟"] })));
  assert(!ready({ ...b, unsupportedBacktestRules: ["Discretionary"] }));
  assert(!ready({ ...b, timeframes: ["M5", "M15"] }));
  assert(!ready({ ...b, extraction: { ...b.extraction, positionSizing: null } }));
});
test("Composition bounds and credential rejection apply before queuing", () => {
  for (const text of [
    "رمز عبور ۱۲۳",
    "API_KEY=example",
    "sk-proj-1234567890123456789",
    "account number 1234",
    "пароль example",
    "login: trader",
    "user@example.com",
  ])
    assert.throws(() => assertStrategyText({ text }));
  for (const text of [
    strategy.originalText,
    "الذهب M5",
    "Oro al alza",
    "Altın kısa",
    "黄金交易",
    "Купить золото",
    "Trade gold",
  ]) {
    assertStrategyText(text);
    assert(composeSchema.safeParse({ text }).success);
  }
  assert(!composeSchema.safeParse({ text: "a".repeat(6001) }).success);
});
test("Confirmation, checklist importance and job ownership inputs are constrained", () => {
  const data = {
    jobId: "3c2c2d03-68a7-40d0-a879-44663cc93f5b",
    name: "test",
    mode: "new",
    templateIds: [],
    createChecklist: false,
    items: [],
    checklistTitle: "",
  };
  assert(!commitSchema.safeParse(data).success);
  assert(commitSchema.safeParse({ ...data, confirmed: true }).success);
  assert(!commitSchema.safeParse({ ...data, confirmed: true, userId: "another" }).success);
  assert(
    !commitSchema.safeParse({ ...data, confirmed: true, items: [{ title: "Test", importance: "unknown" }] })
      .success,
  );
});
