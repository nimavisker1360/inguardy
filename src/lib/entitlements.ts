import { periods, tiers } from "./billing";
import { z } from "zod";
export const scopes = ["sandbox", "production"] as const;
export type Scope = (typeof scopes)[number];
export const columns = [
  "FREE",
  ...tiers.flatMap((t) => periods.map((d) => t + "_" + d + "D")),
];
export const modes = [
  "disabled",
  "included",
  "limited",
  "unlimited",
  "basic",
  "advanced",
  "shared",
  "quota",
] as const;
export type Mode = (typeof modes)[number];
const binary: Mode[] = ["disabled", "included"];
const counted: Mode[] = ["disabled", "quota", "unlimited"];
const levels: Mode[] = ["disabled", "basic", "advanced"];
const shared: Mode[] = ["disabled", "shared"];
export type Unit =
  | "access"
  | "AI pool"
  | "daily credits"
  | "history years"
  | "jobs / 24h"
  | "jobs / minute"
  | "concurrent jobs";
function def(
  name: string,
  group: string,
  action: string,
  options: Mode[] = binary,
  unit: Unit = "access",
  requires: string[] = [],
  ready = true,
) {
  return { name, group, action, options, unit, requires, ready };
}
const ai = (
  title: string,
  action: string,
  options = shared,
  requires: string[] = [],
) => def(title, "AI", action, options, "AI pool", ["credits", ...requires]);
const planned = (title: string) =>
  def(
    title,
    "Planned",
    "Implementation flag is off. No access or credit consumption.",
    ["disabled"],
    "access",
    [],
    false,
  );
const study = (title: string, action: string, ...needs: string[]) =>
  def(title, "Education", action, binary, "access", needs);
export const definitions = {
  dna: def(
    "Trader DNA",
    "Assessment",
    "Initial assessment and answers. Retakes follow the assessment schedule.",
  ),
  profile: def(
    "Trader Profile",
    "Assessment",
    "View the saved report and strengths.",
    binary,
    "access",
    ["dna"],
  ),
  recommendations: def(
    "Personalized recommendations",
    "Assessment",
    "Use the saved assessment to suggest a plan.",
    binary,
    "access",
    ["profile"],
  ),
  followUp: def(
    "Follow-up assessments",
    "Assessment",
    "Monthly and supplementary assessments.",
    binary,
    "access",
    ["profile"],
  ),
  journal: def(
    "Smart Journal",
    "Trading",
    "Record trades manually or by import. No record cap.",
    ["disabled", "unlimited"],
  ),
  trades: def(
    "Trade management",
    "Trading",
    "Manage positions, tags and trading accounts.",
    binary,
    "access",
    ["journal"],
  ),
  sync: def(
    "Account sync & MT5",
    "Trading",
    "Connect and synchronize broker accounts and the recorder.",
    binary,
    "access",
    ["trades"],
  ),
  daily: def(
    "Daily journal",
    "Trading",
    "Daily notes and pre-trade readiness.",
    binary,
    "access",
    ["journal"],
  ),
  images: def(
    "Trade screenshots",
    "Trading",
    "Upload and retrieve owned trade images.",
    binary,
    "access",
    ["journal"],
  ),
  playbooks: def(
    "Manual playbooks",
    "Trading",
    "Create and maintain strategies and versions.",
    ["disabled", "unlimited"],
  ),
  checklists: def(
    "Manual checklists",
    "Trading",
    "Templates, runs and trade checklists.",
    ["disabled", "unlimited"],
  ),
  risk: def(
    "Risk Guardian",
    "Trading",
    "Account monitoring, simulation and risk alerts.",
  ),
  tilt: def("Tilt Check", "Trading", "Open the guided cooldown tool."),
  prop: def(
    "Prop firm tools",
    "Trading",
    "Monitor evaluation and drawdown rules.",
  ),
  challenges: def(
    "Verified challenges",
    "Trading",
    "Join verified weekly challenges.",
    binary,
    "access",
    ["sync", "daily"],
  ),
  leaderboard: def(
    "Leaderboard",
    "Trading",
    "Read weekly rankings.",
    binary,
    "access",
    ["challenges"],
  ),
  replay: def(
    "Market Replay",
    "Market",
    "Replay sessions and candles from permitted sources.",
  ),
  history: def(
    "Historical market data",
    "Market",
    "Calendar years up to the last available closed day. Source, gaps and per-run candle limits apply.",
    ["disabled","included","quota"], "history years",
  ),
  radar: def(
    "Liquidity Radar",
    "Market",
    "Demo simulation. Basic adds owned MT5 and archive ranges. Advanced adds multi-window sweep and volatility analysis.",
    ["disabled", "limited", "basic", "advanced"],
  ),
  analytics: def(
    "Performance analytics",
    "Trading",
    "Analytics, calendar, performance and reports.",
  ),
  export: def("CSV export", "Trading", "Export reports and backtest data."),
  credits: def(
    "Shared AI credits",
    "AI",
    "Maximum shared requests per credit window.",
    counted,
    "daily credits",
  ),
  assistant: ai("AI Assistant", "Ask questions about the journal."),
  coach: ai("AI Coach", "Next-trade coaching and follow-up."),
  review: ai("AI trade review", "Review a recorded trade."),
  chat: ai("Trade chat", "Discuss a recorded trade."),
  strategy: ai(
    "AI strategy generator",
    "Limited creates a new draft. Advanced also revises existing versions.",
    ["disabled", "limited", "advanced"],
    ["playbooks", "parallel"],
  ),
  weekly: ai(
    "AI weekly report",
    "Basic gives the weekly summary. Advanced adds detailed breakdowns.",
    levels,
    ["analytics"],
  ),
  behavior: ai(
    "Behavioral analysis",
    "Basic reads discipline and coaching. Advanced includes custom weights, simulation and archived weeks.",
    levels,
    ["analytics"],
  ),
  scan: ai(
    "AI market scanner",
    "Analyze available symbols with a permitted provider.",
  ),
  zones: ai("AI chart analysis", "Analyze market zones from authorized data."),
  backtest: ai(
    "AI Backtest",
    "Basic analysis or advanced comparison and walk-forward optimization. Shared preserves existing access. Model actions use AI credits.",
    [...shared,"basic","advanced"],
    ["parallel"],
  ),
  explain: ai("AI backtest report", "Explain a completed simulation.", shared, [
    "backtest",
  ]),
  runs: def(
    "Simulation runs",
    "Usage",
    "New simulations. Retries retain the job identity.",
    counted,
    "jobs / 24h",
    ["backtest"],
  ),
  parallel: def(
    "Concurrent jobs",
    "Usage",
    "Backtest and strategy queue capacity.",
    counted,
    "concurrent jobs",
  ),
  drafts: def(
    "Draft rate",
    "Usage",
    "New generation jobs per rolling minute.",
    counted,
    "jobs / minute",
    ["strategy"],
  ),
  monthly: planned("AI monthly performance review"),
  mentor: process.env.INGUARDY_MENTOR === "true"
    ? def("AI Trading Mentor", "AI", "Evidence-based personal reviews", binary, "AI pool", ["credits", "behavior", "journal"])
    : planned("AI Trading Mentor"),
  optimizer: process.env.INGUARDY_OPTIMIZER === "true"
    ? def("AI strategy optimizer", "Backtesting", "Bounded simulations", binary, "access", ["backtest", "runs"])
    : planned("AI strategy optimizer"),
  improvement: def("My Growth Plan", "Education", "30 practice days, evidence, reviews and reminders. Full Path only. History survives expiry."),
  foundations: study(
    "Foundations of Trading",
    "Access published foundational lessons.",
  ),
  technical: study("Technical Analysis", "Access published technical lessons."),
  modules: study(
    "Advanced modules",
    "Access published technical modules.",
    "technical",
  ),
  foundationQuiz: study(
    "Foundational quizzes",
    "Open and submit foundational quizzes.",
    "foundations",
  ),
  technicalQuiz: study(
    "Technical quizzes",
    "Open and submit technical quizzes.",
    "technical",
    "modules",
  ),
  path: study(
    "Personalized learning path",
    "Use placement results to choose a starting point.",
    "placement",
    "foundations",
  ),
  certificate: study(
    "Completion certificate",
    "All existing course completion checks still apply.",
    "technicalQuiz",
    "foundationQuiz",
  ),
  placement: def(
    "Placement test",
    "Education",
    "Take the assessment without granting course access.",
  ),
};
export type Key = keyof typeof definitions;
export const keys = Object.keys(definitions) as Key[];
export type Rule = { mode: Mode; limit?: number };
export type Rights = Record<Key, Rule>;
export type Matrix = Record<string, Rights>;
export const toolMap: Record<string, Key> = {
  "AI Assistant": "assistant",
  "Trade Chat": "chat",
  "AI Coach": "coach",
  "AI Trading Mentor": "mentor",
  "Trade Review": "review",
  "Create with AI": "strategy",
  "Weekly Report": "weekly",
  "Discipline Coach": "behavior",
  "Market Radar": "scan",
  "Market Zones": "zones",
  "AI Backtest": "backtest",
  "Backtest Report": "explain",
  Other: "credits",
};
export const freeKeys: Key[] = [
  "dna",
  "profile",
  "recommendations",
  "placement",
  "radar",
];
export function optionsFor(column: string, k: Key): Mode[] {
  if (
    column.startsWith("COACH_") &&
    ["technical", "modules", "technicalQuiz", "path", "certificate", "improvement", "mentor", "optimizer"].includes(k)
  )
    return ["disabled"];
  if (column !== "FREE") return definitions[k].options;
  if (k === "radar") return ["disabled", "limited"];
  return freeKeys.includes(k) ? binary : ["disabled"];
}
export function enabled(r: Rights, key: Key): boolean {
  const d = definitions[key];
  return (
    !!d?.ready &&
    !!r[key] &&
    r[key].mode !== "disabled" &&
    d.requires.every((dep) => enabled(r, dep as Key))
  );
}
export function allowed(r: Rights, k: Key, minimum?: "basic" | "advanced") {
  return (
    enabled(r, k) &&
    (!minimum ||
      r[k].mode === "advanced" ||
      (minimum === "basic" && r[k].mode === "basic"))
  );
}
export function effective(r: Rights): Rights {
  return Object.fromEntries(
    keys.map((k) => [k, enabled(r, k) ? r[k] : { mode: "disabled" }]),
  ) as Rights;
}
export function value(r: Rule) {
  return r.mode === "quota" ? r.limit! : r.mode === "disabled" ? 0 : null;
}
export const matrixSchema = z
  .record(
    z.string(),
    z.record(
      z.enum(keys as [Key, ...Key[]]),
      z.strictObject({
        mode: z.enum(modes),
        limit: z.number().int().min(1).max(1000000).optional(),
      }),
    ),
  )
  .superRefine((m, ctx) => {
    const error = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    if (
      Object.keys(m).length !== columns.length ||
      columns.some((c) => !Object.hasOwn(m, c))
    )
      return error("Expected Free and all eight offers");
    for (const c of columns)
      for (const k of keys) {
        const r = m[c][k];
        if (
          !r ||
          !optionsFor(c, k).includes(r.mode) ||
          (r.mode === "quota") !== (r.limit !== undefined)
        )
          return error("Invalid " + c + " / " + k);
      }
  });
export type Version = {
  scope: Scope;
  revision: number;
  policy: Matrix;
  createdAt: Date;
  actor: string;
  reason: string;
  restoredFrom: number | null;
};
export type Delta = { column: string; key: Key; before: Rule; after: Rule };
export function diff(a: Matrix, b: Matrix): Delta[] {
  return columns.flatMap((column) =>
    keys
      .filter(
        (k) =>
          a[column][k].mode !== b[column][k].mode ||
          a[column][k].limit !== b[column][k].limit,
      )
      .map((key) => ({
        column,
        key,
        before: a[column][key],
        after: b[column][key],
      })),
  );
}
