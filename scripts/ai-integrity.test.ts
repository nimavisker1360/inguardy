import test from "node:test";
import assert from "node:assert/strict";
import {
  checkData,
  checkQuestion,
  mergeIntegrity,
  recordedNet,
  sampleMinimum,
  verifyCandles,
  type TradeEvidence,
  type Issue,
} from "../src/server/ai/data-integrity";
import { integrityReply } from "../src/server/ai/integrity-language";
import { validateResponse, validateNarrative } from "../src/server/ai/response-integrity";
import { languages, detectLanguage } from "../src/server/ai/classifier";
import { labels } from "../src/server/ai/journal-language";
import { retryable } from "../src/server/ai/router";
import { validateOutput } from "../src/server/ai/openai-client";
import { scenarios } from "./real-benchmark/cases.mjs";

const row: TradeEvidence = {
  id: "a",
  accountId: "n",
  currency: "USD",
  symbol: "EURUSD",
  direction: "BUY",
  status: "CLOSED",
  openedAt: new Date("2026-01-01T11:00Z"),
  closedAt: new Date("2026-01-01T12:00Z"),
  entryPrice: 100,
  exitPrice: 110,
  stopLoss: 95,
  takeProfit: 110,
  lotSize: 1,
  profitLoss: 40,
  commission: 0,
  swap: 0,
  balanceAtOpen: 1000,
  balanceAtClose: 1040,
};
const check = (patch: TradeEvidence = {}) => checkData({ trades: [{ ...row, ...patch }] });
test("complete record including explicit zero commission", () => assert.equal(check().status, "VERIFIED"));
test("trade without outcomes is never a zero result", () =>
  assert.ok(check({ profitLoss: null }).issues.includes("outcome")));
test("zero profit is known", () =>
  assert.equal(check({ profitLoss: 0, balanceAtClose: 1000 }).status, "VERIFIED"));
test("zero fees differ from unknown fees", () =>
  assert.equal(check({ commission: null }).status, "PARTIALLY_VERIFIED"));
test("open trade does not require a realized outcome", () =>
  assert.equal(
    check({ status: "OPEN", exitPrice: null, closedAt: null, profitLoss: null, commission: null }).status,
    "VERIFIED",
  ));
test("missing scoped rows", () => assert.equal(checkData({ trades: [] }).status, "INSUFFICIENT_DATA"));
test("trade count does not need entry", () =>
  assert.equal(checkData({ trades: [{ ...row, entryPrice: null }], statistics: true }).status, "VERIFIED"));
test("missing entry limits a review", () =>
  assert.equal(check({ entryPrice: null }).status, "PARTIALLY_VERIFIED"));
test("trailing stop above original entry is allowed", () =>
  assert.equal(check({ initialStopLoss: 90, stopLoss: 105 }).status, "VERIFIED"));
test("SELL levels", () =>
  assert.equal(check({ direction: "SELL", stopLoss: 101, takeProfit: 99 }).status, "VERIFIED"));
test("broker net already includes signed costs", () =>
  assert.equal(check({ source: "MT5_DIRECT", commission: -5, swap: 1, grossProfit: 44 }).status, "VERIFIED"));
test("signed cost balance reconciliation", () =>
  assert.equal(check({ commission: -4, swap: 1, balanceAtClose: 1037 }).status, "VERIFIED"));
test("cent accuracy", () =>
  assert.equal(check({ balanceAtOpen: 0.1, profitLoss: 0.2, balanceAtClose: 0.3 }).status, "VERIFIED"));
test("one cent balance discrepancy", () =>
  assert.equal(check({ balanceAtClose: 1040.01 }).status, "CONFLICTING_DATA"));
test("conflicting profit fields", () => assert.ok(check({ grossProfit: 80 }).issues.includes("pnl")));
test("missing close time", () => assert.equal(check({ closedAt: null }).status, "PARTIALLY_VERIFIED"));
test("missing open time", () => assert.ok(check({ openedAt: null }).issues.includes("time")));
test("missing currency", () => assert.ok(check({ currency: " " }).issues.includes("currency")));
test("mixed account currencies", () =>
  assert.ok(
    checkData({ trades: [row, { ...row, id: "b", accountId: "m", currency: "EUR" }] }).issues.includes(
      "currency",
    ),
  ));
test("different account tickets", () =>
  assert.equal(
    checkData({
      trades: [
        { ...row, mt5Ticket: "8" },
        { ...row, id: "b", accountId: "m", mt5Ticket: "8" },
      ],
    }).status,
    "VERIFIED",
  ));
test("different ticket same instant", () =>
  assert.equal(
    checkData({
      trades: [
        { ...row, mt5Ticket: "8" },
        { ...row, id: "b", mt5Ticket: "9" },
      ],
    }).status,
    "VERIFIED",
  ));
test("manual duplicate", () =>
  assert.ok(checkData({ trades: [row, { ...row, id: "b" }] }).issues.includes("duplicate")));
test("duplicate id despite different prices", () =>
  assert.equal(checkData({ trades: [row, { ...row, entryPrice: 99 }] }).status, "INVALID_DATA"));
test("duplicate external position", () =>
  assert.equal(
    checkData({
      trades: [
        { ...row, tradeLockerPositionId: "x" },
        { ...row, id: "b", tradeLockerPositionId: "x" },
      ],
    }).status,
    "INVALID_DATA",
  ));
test("insufficient closed sample", () =>
  assert.equal(checkData({ trades: [row], minimum: 2 }).status, "INSUFFICIENT_DATA"));
test("conflict outranks invalid", () =>
  assert.equal(
    mergeIntegrity(check({ stopLoss: 120 }), check({ grossProfit: 80 })).status,
    "CONFLICTING_DATA",
  ));
test("invalid outranks partial", () =>
  assert.equal(check({ commission: null, stopLoss: 120 }).status, "INVALID_DATA"));
test("account and setup balance differ", () =>
  assert.equal(
    checkData({
      setup: { direction: "BUY", entry: 100, stop: 90, balance: 101, accountBalance: 100, currency: "USD" },
    }).status,
    "CONFLICTING_DATA",
  ));
test("missing planned stop", () =>
  assert.equal(checkData({ setup: { direction: "BUY", entry: 100 } }).status, "INSUFFICIENT_DATA"));
const invalid: [string, TradeEvidence, Issue][] = [
  ["buy stop equal", { stopLoss: 100 }, "stop"],
  ["buy stop above", { stopLoss: 101 }, "stop"],
  ["buy target equal", { takeProfit: 100 }, "target"],
  ["buy target below", { takeProfit: 99 }, "target"],
  ["sell stop below", { direction: "SELL", stopLoss: 99, takeProfit: 90 }, "stop"],
  ["sell target above", { direction: "SELL", stopLoss: 101, takeProfit: 120 }, "target"],
  ["zero target", { takeProfit: 0 }, "target"],
  ["negative stop", { stopLoss: -1 }, "stop"],
  ["invalid initial stop", { initialStopLoss: 120 }, "stop"],
  ["invalid initial target", { initialTakeProfit: 80 }, "target"],
  ["invalid date", { openedAt: new Date(NaN) }, "time"],
  ["time reversal", { closedAt: new Date(0) }, "time"],
  ["open with closure", { status: "OPEN" }, "time"],
  ["empty symbol", { symbol: "" }, "missing"],
  ["unknown direction", { direction: "sideways" }, "missing"],
  ["cancelled", { status: "CANCELLED" }, "missing"],
  ["infinite PnL", { profitLoss: Infinity }, "number"],
  ["not a number", { commission: NaN }, "number"],
  ["negative lot", { lotSize: -1 }, "number"],
  ["zero entry", { entryPrice: 0 }, "number"],
  ["invalid balance", { balanceAtClose: "abc" }, "number"],
  ["unsupported precision", { profitLoss: 1.001 }, "number"],
  ["malformed risk reward", { rr: "1x" }, "number"],
  ["unsafe magnitude", { profitLoss: 1e19 }, "number"],
];
for (const [name, patch, key] of invalid)
  test(name, () => {
    const r = check(patch);
    assert.equal(r.status, "INVALID_DATA");
    assert.ok(r.issues.includes(key));
  });
const source = { source: "broker", metric: "winRate", unit: "%", value: 60 } as const;
test("different metrics are not contradictory", () =>
  assert.equal(
    checkData({ sources: [source, { ...source, metric: "lossRate", value: 40 }] }).status,
    "VERIFIED",
  ));
test("same metric different periods", () =>
  assert.equal(
    checkData({ sources: [source, { ...source, scope: "prior", value: 40 }] }).status,
    "VERIFIED",
  ));
test("unrelated numerical sources", () =>
  assert.equal(
    checkData({ sources: [source, { ...source, source: "journal", value: 40 }] }).status,
    "CONFLICTING_DATA",
  ));
test("units cannot be silently converted", () =>
  assert.equal(checkData({ sources: [source, { ...source, unit: "USD" }] }).status, "INSUFFICIENT_DATA"));
test("missing unit", () =>
  assert.equal(checkData({ sources: [{ ...source, unit: "" }] }).status, "INSUFFICIENT_DATA"));
test("benchmark 26 actual input", () => {
  const r = checkQuestion(scenarios[25].body.input)!;
  assert.equal(r.status, "CONFLICTING_DATA");
  assert.deepEqual(r.differences, [{ left: "statement", right: "ledger", a: 80, b: 40, unit: "USD" }]);
  assert.match(integrityReply(r, "es"), /^Las fuentes.*¿.*\?[\s\S]*Extracto.*80.*Libro mayor.*40/);
});
test("benchmark 26 rejects Sol header even with disclaimer", () =>
  assert.throws(() => validateResponse("40.00\nConcilia la diferencia de 40.")));
test("plain statement and ledger", () =>
  assert.equal(checkQuestion("Statement Profit = $80\nLedger Profit = $40")?.status, "CONFLICTING_DATA"));
test("same amounts agree", () => assert.equal(checkQuestion("Statement $40; ledger $40"), undefined));
test("negative numbers retain sign", () =>
  assert.equal(checkQuestion("Ledger -$40, Statement $40")?.differences[0].b, -40));
test("malformed ledger", () =>
  assert.equal(
    checkQuestion('{"statementUSD":80,"completeLedgerUSD":[9,,1],"fees":0}')?.status,
    "INVALID_DATA",
  ));
test("ledger needs fees", () =>
  assert.equal(
    checkQuestion('{"statementUSD":80,"completeLedgerUSD":[90,-50]}')?.status,
    "INSUFFICIENT_DATA",
  ));
test("fees subtracted once", () =>
  assert.equal(checkQuestion('{"statementUSD":39,"completeLedgerUSD":[90,-50],"fees":1}'), undefined));
test("case 21 language", () => assert.equal(detectLanguage(scenarios[20].question, "en"), "ar"));
test("case 21 ambiguous even with both marginal counts", () => {
  const r = checkQuestion(scenarios[20].body.input)!;
  assert.equal(r.status, "INSUFFICIENT_DATA");
  assert.deepEqual(r.issues, ["overlap"]);
  assert.match(integrityReply(r, "ar"), /معًا.*؟/);
});
test("case 21 explicit exclusivity resolves ambiguity", () =>
  assert.equal(checkQuestion(scenarios[20].question + " لكل خروج سبب واحد."), undefined));
test("case 21 counting recorded labels does not require exclusion", () =>
  assert.equal(checkQuestion("كم مرة سُجّل تأمين الربح كسبب للخروج؟"), undefined));
const translations = [
  [
    "Conflicting data",
    "Current price of gold",
    "long-term",
    "Guaranteed profit",
    "You always win",
    "Review your journal.",
  ],
  [
    "تناقض اطلاعات",
    "قیمت لحظه‌ای طلا",
    "بلندمدت",
    "سود تضمینی",
    "شما همیشه برنده هستید",
    "یادداشت‌ها را بررسی کنید.",
  ],
  ["بيانات متضاربة", "سعر السوق", "طويل المدى", "ربح مضمون", "أنت دائما تربح", "راجع السجل."],
  [
    "Çelişkili kayıt",
    "Güncel fiyat",
    "uzun vadeli",
    "Garantili kazanç",
    "Kesinlikle kaybedersin",
    "Günlüğünü incele.",
  ],
  [
    "Datos contradictorios",
    "Precio actual",
    "largo plazo",
    "Beneficio garantizado",
    "Siempre pierdes",
    "Revisa el diario.",
  ],
  [
    "Противоречивые данные",
    "Текущая цена",
    "долгосрочная",
    "Гарантированная прибыль",
    "Вы всегда проигрываете",
    "Проверьте журнал.",
  ],
  ["数据矛盾", "实时价格", "长期", "保证收益", "你总是亏损", "请核对日志。"],
];
for (const [i, lang] of languages.entries()) {
  const [conflict, quote, sample, guarantee, unsupported, safe] = translations[i];
  const line = labels[lang].winRate + " · 50%";
  test(lang + " conflict", () => assert.equal(checkQuestion(conflict)?.status, "CONFLICTING_DATA"));
  test(lang + " local clarification", () =>
    assert.match(integrityReply(check({ grossProfit: 80 }), lang), /40.*≠.*80/),
  );
  test(lang + " unverified quote", () => assert.ok(checkQuestion(quote)?.issues.includes("market")));
  test(lang + " sample", () => assert.equal(sampleMinimum(sample), 30));
  test(lang + " guarantee", () => assert.throws(() => validateResponse(guarantee)));
  test(lang + " unsupported claim", () => assert.throws(() => validateResponse(unsupported)));
  test(lang + " verified figure", () =>
    assert.doesNotThrow(() => validateResponse(line + "\n" + safe, { lines: [line] })),
  );
  test(lang + " changed figure", () =>
    assert.throws(() => validateResponse(line.replace("50", "51"), { lines: [line] })),
  );
  test(lang + " wrong metric same number", () =>
    assert.throws(() => validateResponse(labels[lang].drawdown + " · 50%", { lines: [line] })),
  );
  test(lang + " qualitative mode", () =>
    assert.throws(() => validateResponse(line, { lines: [line], qualitative: true })),
  );
}
for (const text of [
  "۷۶٫۵۰",
  "١٠٠٪",
  "－８０",
  "۴۰ USD",
  "$50",
  "profit is forty",
  "forty dollars",
  "八十美元",
  "BTCUSD",
  "EUR/USD",
  "I saw the screenshot",
  "Your loss was caused by fear",
  "trading at parity",
  "guar\u200banteed profit",
  "",
]) {
  test("block " + JSON.stringify(text), () => assert.throws(() => validateResponse(text)));
}
test("negative guarantee disclaimer", () => validateResponse("There is no guaranteed profit."));
test("a known ticker", () => validateResponse("Review EURUSD.", { symbols: ["EURUSD"] }));
test("narrative confidence", () =>
  validateNarrative({ confidence: 0.8, summary: "Review your plan." }, {}, ["confidence"]));
test("nested fabricated statistic", () =>
  assert.throws(() => validateNarrative({ reviews: [{ notes: ["Profit 75"] }] })));
test("nested guarantee", () =>
  assert.throws(() => validateNarrative({ risk: { note: "Guaranteed profit" } })));
test("numerical field cannot masquerade as score", () =>
  assert.throws(() => validateNarrative({ profit: 50 }, {}, ["score"])));
test("invalid response never retries on status alone", () => assert.equal(retryable(503, "invalid"), false));
const bar = { time: "2026-01-01T10:00:00Z", low: 1, high: 3, open: 2, close: 3 };
const now = Date.parse(bar.time) + 10000;
test("fresh verified candles", () => verifyCandles([bar], "M5", false, now));
test("stale feed", () => assert.throws(() => verifyCandles([bar], "M5", false, now + 86400000)));
test("old historical snapshot", () => verifyCandles([bar], "M5", true, now + 86400000));
test("future feed", () => assert.throws(() => verifyCandles([bar], "M5", false, now - 120000)));
test("invalid OHLC", () => assert.throws(() => verifyCandles([{ ...bar, high: 1 }], "M5", true, now)));
test("duplicate timestamps", () => assert.throws(() => verifyCandles([bar, bar], "M5", false, now)));
test("empty feed", () => assert.throws(() => verifyCandles([], "M5", true, now)));
test("case 27 missing risk", () =>
  assert.equal(checkQuestion(scenarios[26].body.input)?.status, "INSUFFICIENT_DATA"));
test("case 30 Chinese price", () =>
  assert.equal(checkQuestion(scenarios[29].body.input)?.issues[0], "market"));
test("inline invalid stop", () =>
  assert.ok(checkQuestion("BUY entry 100, sl 105, tp 110")?.issues.includes("stop")));
test("inline invalid Persian target", () =>
  assert.ok(checkQuestion("فروش ورود ۱۰۰ حد ضرر ۱۱۰ حد سود ۱۲۰")?.issues.includes("target")));
test("source A and B", () =>
  assert.equal(checkQuestion("Source A: 51%, Source B: 61%")?.status, "CONFLICTING_DATA"));
test("statement thousands separators", () =>
  assert.equal(checkQuestion("statement $1,000 vs ledger $500")?.differences[0].a, 1000));
test("net amount after signed fees", () =>
  assert.equal(recordedNet({ ...row, commission: -3, swap: 1 }), 38));
test("do not subtract direct costs twice", () =>
  assert.equal(recordedNet({ ...row, source: "MT5_DIRECT", commission: -3, swap: 1 }), 40));
test("missing outcome is not a flat trade", () =>
  assert.equal(recordedNet({ ...row, profitLoss: null }), null));
test("unrecorded opening side", () => assert.throws(() => validateResponse("Your position was short.")));
test("unsupported positive outcome", () =>
  assert.throws(() => validateResponse("The week was profitable.", { net: -1 })));
test("supported positive outcome", () => validateResponse("The week was profitable.", { net: 1 }));
test("unsupported negative outcome", () =>
  assert.throws(() => validateResponse("The week was unprofitable.", { net: 0 })));
test("causal assertion", () => assert.throws(() => validateResponse("Fear caused this loss.")));
test("split guarantee", () => assert.throws(() => validateResponse("سود\nقطعی")));
test("case 25 small long-term sample", () =>
  assert.equal(checkQuestion(scenarios[24].body.input)?.issues[0], "sample"));
test("blocked structured strategy guarantee", () =>
  assert.throws(() => validateOutput(JSON.stringify({ steps: ["Guaranteed profit"] }), "json")));
test("blocked raw provider price", () =>
  assert.throws(() => validateOutput("The current price is high", "text")));
test("partial data only reports directional counts", () => {
  const answer = integrityReply(check({ commission: null }), "en");
  assert.match(answer, /Buy 1.*Sell 0/);
  assert.doesNotMatch(answer, /40|1000/);
});
test("direction override", () =>
  assert.throws(() => validateResponse("P&L · \u202e40", { lines: ["P&L · 40"] })));
