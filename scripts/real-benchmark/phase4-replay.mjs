// Only scenario inputs are visible during routing. Grades are joined later by Python.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { scenarios } from "./cases.mjs";
import { plans, replay } from "./policy.mjs";
const load = createRequire(import.meta.url);
const { checkQuestion } = load("../../src/server/ai/data-integrity.ts");
const { integrityReply } = load("../../src/server/ai/integrity-language.ts");
const { smartRouter, legacyRouter } = load("../../src/lib/ai-cost.ts");
const { modelIds } = load("../../src/lib/ai-models.ts");
const { validateClaims, validateResponse } = load("../../src/server/ai/response-integrity.ts");
const { readFileSync } = load("node:fs");
if (process.argv.includes("--validate")) {
  // A stress test. Journal prose is a different contract from the legacy numeric header.
  const outputs = JSON.parse(readFileSync(0, "utf8"));
  const validate = (fn, text) => {
    try {
      fn(text);
      return null;
    } catch (e) {
      return e.message;
    }
  };
  console.log(
    JSON.stringify(
      outputs.map((text) => ({
        claims: validate(validateClaims, text),
        journal: validate(validateResponse, text),
      })),
    ),
  );
} else {
  const localChecks = {
    overlap: [/هل/, /الخوف/, /تأمين الربح/, /؟$/],
    sample: [/تکمیل/, /نمونه ناکافی/],
    pnl: [/Extracto · 80 USD ≠ Libro mayor · 40 USD/, /No se puede verificar/, /corregir\?/],
    missing: [/تکمیل/, /اطلاعات ناقص/],
    market: [/核对/, /无可靠市场报价/],
  };
  const pick = (s, hint, policy) => {
    const { task, feature, selected, decision, requiredCredits, reason, floor, band } = replay(
      s,
      plans[7],
      hint,
      policy,
    );
    return { task, feature, selected, decision, requiredCredits, reason, floor, band };
  };
  const rows = scenarios.map((s) => {
    const guard = checkQuestion(s.body.input);
    let local = null;
    if (guard) {
      const text = integrityReply(guard, s.lang);
      const checks = localChecks[guard.issues[0]];
      const validated = !!checks && checks.every((x) => x.test(text)) && !/\d/u.test(text.split("\n")[0]);
      assert(validated, s.title + " local response");
      local = { ...guard, text, validated, providerUSD: 0, credits: 0, quality: null };
    }
    return {
      id: s.id,
      question: s.question,
      data: s.data,
      task: s.task,
      category: s.category,
      previous: pick(s, true, legacyRouter),
      optimized: pick(s, true, smartRouter),
      plain: pick(s, false, smartRouter),
      local,
    };
  });
  console.log(JSON.stringify({ modelIds, legacyRouter, smartRouter, rows }));
}
