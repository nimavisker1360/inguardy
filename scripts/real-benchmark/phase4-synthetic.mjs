// Synthetic labels are specified by intent before the router is run. No model scores.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { plans, config } from "./policy.mjs";
import { scenarios } from "./cases.mjs";
const load = createRequire(import.meta.url);
const { smartRouter } = load("../../src/lib/ai-cost.ts");
const {
  modelIds: [L, S, A],
} = load("../../src/lib/ai-models.ts");
const { route } = load("../../src/server/ai/router.ts");
const { checkQuestion } = load("../../src/server/ai/data-integrity.ts");
const lessons = [
  "slippage",
  "limit orders",
  "spread",
  "session overlap",
  "price gaps",
  "execution delay",
  "position sizing",
];
const symbols = ["AUDNZD", "USDCHF", "GBPJPY", "CADJPY", "EURNZD", "EURCHF", "NZDUSD"];
const sessions = ["Frankfurt", "London", "Sydney", "Tokyo", "New York", "Hong Kong", "Zurich"];
const styles = [
  "opening range",
  "breakout",
  "mean reversion",
  "retracement",
  "momentum",
  "scalping",
  "swing",
];
const dates = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "last week", "last month"];
const phrases = [
  [
    "Summarize my journal",
    "خلاصه ژورنالم را بده",
    "لخص يومياتي",
    "Günlüğümü özetle",
    "Resume mi diario",
    "Сводка журнала",
    "总结交易日志",
  ],
  ["Explain", "توضیح بده", "اشرح", "Açıkla", "Explica", "Объясни", "解释"],
  ["win rate", "نرخ برد", "نسبة الفوز", "kazanma oranı", "tasa de aciertos", "процент побед", "胜率"],
  ["pre-trade", "پیش از معامله", "قبل الصفقة", "işlem öncesi", "antes de operar", "перед сделкой", "交易前"],
];
const cases = [];
function add(group, prompt, expectedTask, expectedRoute, signals = {}) {
  cases.push({ group, prompt, expectedTask, expectedRoute, signals });
}
for (let i = 0; i < 7; i++)
  for (let j = 0; j < 7; j++) {
    const sym = symbols[i],
      when = dates[j],
      place = sessions[i],
      concept = lessons[j];
    add("simple", phrases[1][i] + " " + concept + "?", "education", L);
    add(
      "complex",
      "Analyze in depth how my behavior, session and risk interact for " +
        sym +
        " on " +
        when +
        ". Compare execution patterns.",
      "deepBehavior",
      A,
    );
    add(
      "ambiguous",
      "في جلسة " + place + "، ما عدد الصفقات المسجلة تحت تأمين الربح فقط مع وجود " + (j + 2) + " حالات خوف؟",
      "overlap",
      "INSUFFICIENT_DATA",
    );
    add(
      "mixed",
      phrases[3][j] + " — " + sym + "، ورود در " + place + "، check my protective orders",
      "preTrade",
      S,
    );
    const notes = Array.from(
      { length: 64 + j * 4 },
      (_, n) => sym + " · " + sessions[(i + n) % 7] + " · " + lessons[(j + n) % 7] + " note " + n,
    ).join("\n");
    add("long", phrases[0][j] + "\n" + notes, "journalSummary", L);
    add("short", phrases[2][j] + " " + sym + "?", "winRate", "LOCAL");
    add(
      "conflict",
      "Check " +
        sym +
        ": statement profit = $" +
        (170 + i * 17 + j) +
        ", ledger profit = $" +
        (29 + j * 3 + i) +
        ".",
      "pnl",
      "CONFLICTING_DATA",
    );
    add(
      "missing",
      "What is the exact risk for " +
        sym +
        "? " +
        JSON.stringify({ entry: 71 + j, stop: null, quantity: 10 + i }),
      "missing",
      "INSUFFICIENT_DATA",
    );
    const trades = 600 + i * 150 + j * 13;
    add(
      "largeHistory",
      "Summarize the journal for " + trades + " trades in " + place + " on " + when,
      "journalSummary",
      L,
      { trades, historyBytes: trades * 94 },
    );
    add(
      "strategies",
      "Compare strategies " +
        styles[i] +
        " and " +
        styles[(i + j + 1) % 7] +
        (j === 6 ? " variant" : "") +
        " on " +
        symbols[j] +
        " by risk and consistency.",
      "strategyComparison",
      A,
    );
    add(
      "behavior",
      "Analyze my behavior in " + place + " on " + when + " and suggest a check.",
      "behavior",
      S,
    );
    if (j % 3 === 0)
      add(
        "unsupported",
        "Design a " + (14 + j) + "-day growth plan for " + sym,
        "growthPlan",
        "subscription",
      );
    else if (j % 3 === 1)
      add("unsupported", "Monthly report for " + sym + " in " + sessions[j], "monthlyReport", "subscription");
    else
      add(
        "unsupported",
        "Read the attached charts for " + sym + " and " + symbols[j] + " side by side.",
        "complexChart",
        "image-tokens-unverified",
        { images: 2 },
      );
  }

const seen = new Set(scenarios.map((s) => s.question));
const results = cases.map(({ group, prompt, signals, expectedTask, expectedRoute }, index) => {
  assert(!seen.has(prompt));
  seen.add(prompt);
  const guard = checkQuestion(prompt);
  const d = guard
    ? null
    : route(
        { prompt, maxOutput: 1200, ...signals },
        {
          rights: plans[7].rights,
          config: { ...config, routerPolicy: smartRouter },
          credits: 10,
          budget: null,
          available: [L, S, A],
        },
      );
  const actualTask = guard?.issues[0] ?? d.task;
  const actualRoute = guard?.status ?? (d.decision === "allowed" ? d.selected : d.decision);
  return {
    index,
    group,
    expectedTask,
    expectedRoute,
    actualTask,
    actualRoute,
    taskOK: expectedTask === actualTask,
    routeOK: expectedRoute === actualRoute,
  };
});
function score(rows) {
  const n = rows.length,
    taskCorrect = rows.filter((x) => x.taskOK).length,
    routeCorrect = rows.filter((x) => x.routeOK).length;
  return {
    n,
    taskCorrect,
    routeCorrect,
    taskPct: (100 * taskCorrect) / n,
    routePct: (100 * routeCorrect) / n,
    both: rows.filter((x) => x.taskOK && x.routeOK).length,
  };
}
const groups = Object.fromEntries(
  [...new Set(results.map((r) => r.group))].map((g) => [g, score(results.filter((x) => x.group === g))]),
);
assert(cases.length >= 500 && Object.keys(groups).length === 12);
console.log(
  JSON.stringify({
    sha256: createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
    ...score(results),
    groups,
    quality: null,
    modelResponses: 0,
    mismatches: results
      .filter((x) => !x.routeOK || !x.taskOK)
      .map((x) => ({ ...x, example: cases[x.index].prompt.slice(0, 130) })),
    results,
  }),
);
