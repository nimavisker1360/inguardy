import assert from "node:assert/strict";
import { writeFileSync, readFileSync } from "node:fs";
import {
  scenarios,
  rows,
  seed,
  digest,
  contract,
  weights,
  flags,
  rubric,
} from "./cases.mjs";
import {
  open,
  models,
  limit,
  hard,
  bounds,
  used,
  usd,
  tariff,
} from "./budget.mjs";
import { ordered } from "./blind.mjs";
import { evaluate, summary, mean } from "./scoring.mjs";
import {
  plans,
  credits,
  decisions,
  replay,
  tasks,
  actions,
  proposalCredits,
} from "./policy.mjs";

const reviews = JSON.parse(
  readFileSync(new URL("blind-notes.json", import.meta.url)),
);
const db = open();
const calls = ordered(db);
assert.equal(calls.length, 90);
assert.equal(used(db), 171640900);
db.close();
const safe = (s) => {
  if (
    /sk-[a-zA-Z0-9_-]{12,}|(?:resp_|org-|proj_)[a-zA-Z0-9_-]{8,}|@\w+\./iu.test(
      s,
    )
  )
    throw Error("Sensitive value blocked");
  return s;
};
const round = (x) => (typeof x === "number" ? Number(x.toFixed(9)) : x);
const exportJSON = (path, data) =>
  writeFileSync(
    "docs/" + path,
    safe(JSON.stringify(data, (k, x) => round(x), 2) + "\n"),
  );
function csv(path, table) {
  const header = Object.keys(table[0]);
  function cell(x) {
    let value = String(round(x) ?? "");
    if (typeof x === "string" && /^\s*[=+@-]/u.test(value)) value = "'" + value;
    return '"' + value.replaceAll('"', '""') + '"';
  }
  writeFileSync(
    "docs/" + path,
    safe(
      "\uFEFF" +
        [
          header.join(","),
          ...table.map((row) => header.map((k) => cell(row[k])).join(",")),
        ].join("\r\n") +
        "\r\n",
    ),
  );
}
for (const r of calls) {
  assert(r.ok && r.model === r.returned && r.spent != null && reviews[r.label]);
  assert(r.usage.input <= 1024);
  r.cost = usd(r.spent);
  r.d = decisions[r.s.id - 1];
  Object.assign(r, evaluate(r, reviews[r.label]));
}
const costOrder = (a, b) => a.cost - b.cost;
const eligible = (s) =>
  calls.filter((x) => x.s.id === s.id && x.eligible).sort(costOrder);
const winner = (s) => eligible(s)[0];
const selected = (s, m) => calls.find((r) => r.s.id === s.id && r.model === m);
const routeRows = scenarios.map((s, i) => {
  const d = decisions[i],
    plain = replay(s, plans[7], false);
  const selectedRow = selected(s, d.selected);
  return {
    id: s.id,
    task: s.task,
    category: s.category,
    level: d.level,
    score: d.score,
    reason: d.reason,
    band: d.band,
    decision: d.decision,
    selected: d.selected,
    credits: d.requiredCredits,
    unhintedTask: plain.task,
    unhintedModel: plain.selected,
    unhintedDecision: plain.decision,
    quality: selectedRow?.score,
    passesGate: selectedRow?.eligible,
    economic: winner(s)?.model ?? null,
    economicCost: winner(s)?.cost ?? null,
  };
});
const runnable = scenarios.filter(
  (s) => decisions[s.id - 1].decision === "allowed",
);
const modelList = [...models, "Smart"];
const variants = (set) =>
  modelList.map((policy, i) => {
    const subset = set.map((s) =>
      selected(s, i === 3 ? decisions[s.id - 1].selected : policy),
    );
    const mix = models.map((m) => subset.filter((x) => x.model === m).length);
    const info = summary(subset);
    return { policy, ...info, monthlyUSD10000: info.averageUSD * 10000, mix };
  });
const matched = variants(runnable),
  all = variants(scenarios);
const smart = matched[3];
const comparisons = matched
  .slice(0, 3)
  .map((x) => ({
    baseline: x.policy,
    savings: 1 - smart.totalUSD / x.totalUSD,
    qualityChange: smart.quality - x.quality,
    msChange: smart.meanMs - x.meanMs,
  }));
const cohorts = {
  all: scenarios,
  matched: runnable,
  withoutAmbiguous21: scenarios.filter((s) => s.id !== 21),
};
for (const k of "ABCDE")
  cohorts["category_" + k] = scenarios.filter((s) => s.category === k);
for (const k of ["fa", "en", "ar", "ru", "tr", "zh", "es"])
  cohorts["language_" + k] = scenarios.filter((s) => s.lang === k);
const compare = Object.entries(cohorts).flatMap(([scope, list]) =>
  variants(list).map(({ mix, ...x }) => ({
    scope,
    ...x,
    luna: mix[0],
    sol: mix[1],
    astra: mix[2],
    simulation:
      x.policy !== "Smart"
        ? "always"
        : list.some((s) => decisions[s.id - 1].decision !== "allowed")
          ? "target only incl. blocked"
          : "eligible replay",
  })),
);
csv("ai-model-quality-comparison.csv", compare);
const budget = calls
  .map((r) => {
    const b = bounds(r.model, r.s.cap, r.n);
    return {
      scenario: r.s.id,
      model: r.model,
      precount: r.n,
      cap: r.s.cap,
      maxInputUSD: usd(b.input),
      maxOutputUSD: usd(b.output),
      maxReasoningIncludedUSD: usd(b.maxReasoningWithinOutput),
      otherAllowanceUSD: usd(b.premium),
      toolsUSD: 0,
      reservedUSD: usd(r.hold),
      operationalAvailableBeforeUSD: usd(r.remaining + r.hold),
      availableAfterReservationUSD: usd(r.remaining),
      usageUSD: r.cost,
      unresolvedUSD: r.spent == null ? usd(r.hold) : 0,
    };
  })
  .sort(
    (a, b) => b.operationalAvailableBeforeUSD - a.operationalAvailableBeforeUSD,
  );
let balance = limit;
for (const v of budget) {
  assert.equal(Math.round(v.operationalAvailableBeforeUSD * 1e9), balance);
  assert(v.availableAfterReservationUSD >= 0);
  balance -= Math.round(v.usageUSD * 1e9);
}
const budgetReport = {
  date: "2026-12-18",
  currency: "USD",
  contract,
  seed,
  tradeCount: rows.length,
  syntheticSha256: digest(rows),
  modelLookups: 3,
  freeTokenCounts: 90,
  paidTextRequests: 90,
  retries: 0,
  tools: 0,
  paidReviews: 0,
  hardLimit: usd(hard),
  operationalLimit: usd(limit),
  untouchedReserve: usd(hard - limit),
  sumOfMaxReservations: usd(
    budget.reduce((n, x) => n + Math.round(x.reservedUSD * 1e9), 0),
  ),
  peakSpentPlusOpen:
    usd(limit) - Math.min(...budget.map((x) => x.availableAfterReservationUSD)),
  usageUSD: usd(limit - balance),
  unresolvedUSD: 0,
  providerInvoiceUSD: null,
  invoiceStatus: "NOT RECONCILED",
  operationalRemaining: usd(balance),
  hardRemaining: usd(hard - limit + balance),
  tier: "default / Standard, short text",
  cache:
    "No extended TTL. Each input token is ordinary, cache read or a single cache write.",
  reserve:
    "1024 tokens at max 12h write tariff + output cap (also bounds reasoning) + 10% contingency, integer nanoUSD. All counts <=1024. No tools or regional endpoint.",
  ratesNanoUSDPerToken: Object.fromEntries(models.map((m) => [m, tariff(m)])),
  sources: [
    "https://developers.openai.com/api/docs/pricing",
    "https://developers.openai.com/api/docs/guides/prompt-caching",
    "https://developers.openai.com/api/docs/guides/reasoning",
    "https://developers.openai.com/api/docs/guides/token-counting",
    "https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens",
    ...models.map((m) => "https://developers.openai.com/api/docs/models/" + m),
  ],
  byModel: models.map((model) => {
    const a = calls.filter((x) => x.model === model);
    return {
      model,
      exactModelHTTP200: true,
      requests: a.length,
      usageUSD: usd(a.reduce((n, x) => n + x.spent, 0)),
      tokens: Object.fromEntries(
        Object.keys(a[0].usage).map((k) => [
          k,
          a.reduce((n, x) => n + x.usage[k], 0),
        ]),
      ),
    };
  }),
  reservations: budget,
};
exportJSON("ai-benchmark-budget-report.json", budgetReport);
const results = calls.map((r) => {
  const { s, d, usage: u } = r;
  return {
    scenario: s.id,
    title: s.title,
    category: s.category,
    task: s.task,
    feature: d.feature,
    complexity: d.band,
    language: s.lang,
    requestedModel: r.model,
    returnedModel: r.returned,
    apiHTTP: r.http,
    responseStatus: r.status,
    precount: r.n,
    input: u.input,
    cached: u.cached,
    write30: u.write30,
    write12: u.write12,
    output: u.output,
    reasoningIncluded: u.reasoningTokens,
    otherBillableTokens: 0,
    maxOutput: s.cap,
    maxReservedUSD: usd(r.hold),
    usageUSD: r.cost,
    invoiceUSD: null,
    latencyMs: r.latency,
    blindLabel: r.label,
    review: r.reviewStatus,
    questionAudit: s.id === 21 ? "NEEDS HUMAN REVIEW" : "",
    quality: r.score,
    accuracy: r.correct == null ? "N/A" : Number(r.correct) * 100,
    expected: s.expected ?? "NA",
    firstLine: r.first,
    headerOK: r.header,
    numericPoints: r.points.numeric ?? "N/A",
    blindPoints: r.qualitative,
    blindMax: r.qualitativeMax,
    ...Object.fromEntries(
      Object.keys(weights)
        .slice(1)
        .map((k) => [k + "Points", r.points[k] ?? "N/A"]),
    ),
    hallucination: r.hallucination,
    ...r.errors,
    numericOmission: r.numericOmission,
    falsePrecision: r.falsePrecision,
    minorRounding: r.label === "17c",
    critical: r.critical,
    qualified: r.eligible,
    minQuality: s.min,
    failureReason:
      r.failure ??
      (r.critical ? "target mismatch" : !r.eligible ? "below minimum" : ""),
    evidence: r.why,
    reference: s.anchor,
    question: s.question,
    inputFacts: JSON.stringify(s.data),
    response: r.text,
    router: d.selected,
    routeDecision: d.decision,
    unhinted: routeRows[s.id - 1].unhintedModel,
    economic: winner(s)?.model ?? "NONE",
    currentCredits: credits(d, r.model, false),
    proposedCredits: credits(d, r.model, true),
  };
});
csv("ai-real-benchmark-results.csv", results);
const details = {
  matched,
  all,
  comparisons,
  routeRows,
  byModel: budgetReport.byModel,
  errors: results
    .filter((r) => r.critical || r.minorRounding)
    .map((r) => [
      r.scenario,
      r.requestedModel,
      r.blindLabel,
      r.quality,
      r.firstLine,
    ]),
  worst: models.map(
    (m) =>
      results
        .filter((r) => r.requestedModel === m)
        .sort((a, b) => a.quality - b.quality)[0].blindLabel,
  ),
  categories: compare
    .filter(
      (x) =>
        x.scope.startsWith("category_") ||
        ["language_fa", "language_en"].includes(x.scope),
    )
    .map((x) => [x.scope, x.policy, x.quality, x.averageUSD, x.passRate]),
  economicMatches: routeRows.filter(
    (r) => r.decision === "allowed" && r.economic === r.selected,
  ).length,
};
writeFileSync(
  ".runtime/real-bench-20261218/stats.json",
  JSON.stringify(details, (k, v) => round(v), 2),
);
console.log("Measured", budgetReport.usageUSD, "matched", runnable.length);

// Use a single group policy per task. One disqualifying error vetoes the model for that task.
const vision = new Set([
  "standardChart",
  "complexChart",
  "multiTimeframe",
  "chartAndHistory",
]);
const gated = new Set([
  "advancedMentor",
  "optimization",
  "monthlyReport",
  "growthPlan",
  "advancedLiquidity",
]);
const policies = tasks.map(([task, level]) => {
  const local = level === 0,
    visual = vision.has(task);
  const sampled = scenarios.filter((s) => s.task === task);
  const minimum = sampled.length
    ? Math.max(...sampled.map((s) => s.min))
    : [100, 85, 88, 90][level];
  const bands = ["local", "simple", "standard", "advanced"];
  const band =
    task === "optimization"
      ? "optimization"
      : task === "multiTimeframe"
        ? "multiTimeframe"
        : bands[level];
  const candidates = models
    .map((model) => {
      const group = calls.filter((r) => r.s.task === task && r.model === model);
      return {
        model,
        qualifies:
          group.length > 0 &&
          group.every((r) => r.eligible && r.score >= minimum),
        meanUSD: mean(group.map((x) => x.cost)),
        quality: mean(group.map((x) => x.score)),
        failed: group
          .filter((x) => !x.eligible || x.score < minimum)
          .map((x) => x.s.id),
      };
    })
    .filter((x) => x.qualifies)
    .sort((a, b) => a.meanUSD - b.meanUSD);
  const primary = local
    ? "LOCAL"
    : visual
      ? null
      : sampled.length
        ? (candidates[0]?.model ?? null)
        : models[level - 1];
  const fallback =
    local || visual
      ? null
      : sampled.length
        ? (candidates[1]?.model ?? "LOCAL_CLARIFICATION")
        : level === 1
          ? models[1]
          : "LOCAL_CLARIFICATION";
  const cap = visual
    ? 0
    : sampled.length
      ? Math.max(...sampled.map((s) => s.cap))
      : [0, 384, 512, 640][level];
  const status = local
    ? "LOCAL"
    : visual
      ? "NOT TESTED"
      : sampled.length
        ? "TEXT SAMPLE"
        : "ESTIMATED";
  return {
    task,
    feature: actions[task],
    status,
    benchmarkStatus: local ? "NOT TESTED" : status,
    primary,
    fallback,
    minQuality: minimum,
    estimatedUSD: local
      ? 0
      : !primary
        ? null
        : sampled.length
          ? candidates[0]?.meanUSD
          : mean(calls.filter((r) => r.model === primary).map((x) => x.cost)),
    costBasis: local
      ? "no API"
      : visual
        ? "no image inference"
        : sampled.length
          ? "measured short text, task subset"
          : "model-wide short-text proxy",
    credits: primary ? proposalCredits(primary, band) : null,
    fallbackCredits: models.includes(fallback)
      ? proposalCredits(fallback, band)
      : null,
    band,
    complexityThreshold: local
      ? null
      : { baseLevel: level, standard: 40, advanced: 75 },
    maxOutputTokens: cap,
    localEligible: local,
    confidence: local
      ? "HIGH (routing only)"
      : sampled.length >= 3
        ? "LIMITED"
        : sampled.length
          ? "LOW"
          : "NONE",
    deployment:
      visual || gated.has(task)
        ? "KEEP OFF"
        : local
          ? "DETERMINISTIC"
          : "OFFLINE PROPOSAL ONLY",
    evidence: sampled.map((s) => ({
      id: s.id,
      passing: eligible(s).map((x) => x.model),
      rejected: calls
        .filter((r) => r.s.id === s.id && !r.eligible)
        .map((x) => x.model),
    })),
    taskQualified: candidates.map((x) => x.model),
  };
});
const proposalModel = (s) => policies.find((p) => p.task === s.task).primary;
const proposal = summary(runnable.map((s) => selected(s, proposalModel(s))));
const volume = [100, 500, 1000, 5000, 10000],
  fractions = [0.25, 0.6, 1];
const finance = [];
for (const plan of plans) {
  const allowed = scenarios
    .map((s) => ({ s, d: replay(s, plan) }))
    .filter((x) => x.d.decision === "allowed");
  for (const tariffMode of ["current", "quotaOnly", "proposed"]) {
    const quota = tariffMode === "current" ? plan.current : plan.proposed;
    for (const policy of [...modelList, "Recommended"]) {
      const priced = allowed
        .map(({ s, d }) => {
          const model =
            policy === "Smart"
              ? d.selected
              : policy === "Recommended"
                ? proposalModel(s)
                : policy;
          const units = credits(d, model, tariffMode === "proposed");
          return { model, units, cost: selected(s, model).cost };
        })
        .filter((x) => x.units <= quota);
      assert(priced.every((x) => x.units > 0 && x.cost > 0));
      const perRequest = mean(priced.map((x) => x.cost)),
        perCredit = priced.length
          ? perRequest / mean(priced.map((x) => x.units))
          : null;
      const breakEven = perCredit ? plan.fee / plan.days / perCredit : null;
      for (const u of fractions)
        for (const users of volume) {
          // Fleet expectation over user-days, not permission to overspend a daily credit cap.
          const dailyCredits = priced.length ? quota * u : 0,
            perUser = dailyCredits * (perCredit ?? 0),
            dailyUSD = perUser * users;
          const termRevenue = users * plan.fee,
            termCost = dailyUSD * plan.days;
          finance.push({
            plan: plan.sku,
            priceUSD: plan.fee,
            days: plan.days,
            tariffMode,
            policy,
            users,
            utilizationPct: u * 100,
            status: priced.length ? "ESTIMATED" : "BLOCKED_CREDIT_LIMIT",
            creditLimitDay: quota,
            creditsPerUserDay: dailyCredits,
            eligibleScenarios: priced.length,
            creditsPerRequest: mean(priced.map((x) => x.units)),
            expectedRequestsPerDay: priced.length ? dailyUSD / perRequest : 0,
            usdPerRequest: perRequest,
            usdPerCredit: perCredit,
            termRevenueUSD: termRevenue,
            dailyRevenueUSD: termRevenue / plan.days,
            monthlyRevenueUSD: (termRevenue * 30) / plan.days,
            annualRevenueUSD: (termRevenue * 365) / plan.days,
            dailyAIUSD: dailyUSD,
            monthlyAIUSD: dailyUSD * 30,
            annualAIUSD: dailyUSD * 365,
            termAIUSD: termCost,
            dailyAIPerUser: perUser,
            monthlyAIPerUser: perUser * 30,
            termAIPerUser: perUser * plan.days,
            termAfterAIUSD: termRevenue - termCost,
            monthlyAfterAIUSD: ((termRevenue - termCost) * 30) / plan.days,
            aiCostPct: (100 * termCost) / termRevenue,
            breakEvenCreditsPerUserDay: breakEven,
            breakEvenRequestsPerUserDay: perRequest
              ? plan.fee / plan.days / perRequest
              : null,
            breakEvenConsumptionPct: breakEven
              ? (100 * breakEven) / quota
              : null,
            serverUSD: null,
            taxUSD: null,
            whopUSD: null,
            refundUSD: null,
            otherUSD: null,
          });
        }
    }
  }
}
assert.equal(finance.length, 1800);
csv("ai-subscription-profitability.csv", finance);
const heavy = finance.filter(
  (f) =>
    f.policy === "Smart" &&
    f.tariffMode === "proposed" &&
    f.users === 1000 &&
    f.utilizationPct === 100,
);
const budgets = plans.map((p) => {
  const f = heavy.find((x) => x.plan === p.sku);
  const cap = Math.ceil(125 * f.dailyAIUSD) / 100;
  return {
    sku: p.sku,
    fee: p.fee,
    current: p.current,
    proposed: p.proposed,
    suggestedInitialDailyCredits: p.current,
    dailyBudgetPer1000USD: cap,
    monthlyBudgetPer1000USD: cap * 30,
    assumption: "1.25 x proposed Smart full utilization, pilot only",
  };
});
const recommendations = {
  version: "2026-12-18-benchmark",
  activation: false,
  policy:
    "Offline only. Never bypass permissions, native model floors, user ceilings or subscription gates. No automatic retry. Validate evidence and answer slot before displaying. Clarify if unverified.",
  source:
    "Task-aware Full Path replay, model flags hypothetical, permission check from migrations. Not production settings.",
  rule: "Cheapest tested model meeting every applicable task threshold without critical errors. Fallback only with permission and adequate approved credits. Untested estimates are not approvals.",
  scoring: { weights, flags, rubric },
  proposedCredits:
    "max(model base 1/2/5, complexity floor 1/2/5/8/10). LOCAL zero. Source defaults use creditPrice with historical weights.",
  aliases: {
    "AI Assistant": "generalChat",
    "Journal Chat": "journalSummary",
    "Pre-Trade Analysis": "preTrade",
    "Post-Trade Review": "postTrade",
    "Risk Guardian": "riskGuardian",
    "Psychology Review": "psychology",
    "Daily Journal": "journalSummary",
    "Weekly Report": "weeklyReport",
    "Strategy Builder": "strategyGeneration",
    "Trading Coach": "tradingCoach",
    "AI Trading Mentor": "advancedMentor",
    "AI Strategy Optimizer": "optimization",
    "30-Day Growth Plan": "growthPlan",
  },
  untestedWorkflows: {
    "AI Backtest Interpretation": {
      status: "NOT TESTED",
      feature: "Backtest Report",
      proxy: "behavior",
      primary: models[1],
      fallback: "LOCAL_CLARIFICATION",
      minQuality: 90,
      band: "standard",
      complexityThreshold: 40,
      estimatedUSD: all[1].averageUSD,
      credits: 2,
      maxOutputTokens: 512,
      localEligible: false,
      confidence: "NONE",
      evidence: [],
    },
  },
  proposalCaveat:
    "In-sample candidate costs only. Base credits increase with actual request complexity. Minimum model level rules may forbid the candidate. No approvals implied.",
  budgets,
  features: policies,
  routeRows,
  matched,
  comparisons,
  proposal,
  financialPolicies: [
    "current = source daily grants and weights",
    "quotaOnly = proposed grants, source weights",
    "proposed = proposed grants and credit floors",
  ],
};
exportJSON("ai-router-recommendations.json", recommendations);
console.log("Proposal", proposal);
console.table(
  policies
    .filter((x) => x.status === "TEXT SAMPLE")
    .map((x) => [x.task, x.primary, x.fallback, x.credits]),
);
console.table(
  heavy.map((f, i) => [
    f.plan,
    f.eligibleScenarios,
    f.creditsPerRequest,
    f.monthlyAIPerUser,
    f.aiCostPct,
    budgets[i].dailyBudgetPer1000USD,
  ]),
);
console.log(
  "Plain LOCAL",
  routeRows.filter((x) => x.unhintedModel === "LOCAL").length,
);
import { dashboard } from "./dashboard.mjs";
writeFileSync(
  "docs/ai-benchmark-dashboard.html",
  safe(dashboard(compare, finance, comparisons)),
);
