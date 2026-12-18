export const tracks = [
  "learning",
  "risk",
  "psychology",
  "checklist",
  "strategy",
  "journal",
  "replay",
] as const;
export type Focus = (typeof tracks)[number];
export const names: Record<Focus, string> = {
  learning: "Learning path",
  risk: "Risk controls",
  psychology: "Psychology",
  checklist: "Checklist habits",
  strategy: "Strategy review",
  journal: "Journal practice",
  replay: "Market Replay",
};
export const weeks = [
  ["Awareness & assessment", "Build a baseline and name one habit to change."],
  [
    "Discipline & risk management",
    "Define a stopping rule and rehearse it without placing an order.",
  ],
  [
    "Strategy consistency",
    "Use one playbook and record why a setup qualifies or fails.",
  ],
  [
    "Performance review & improvement",
    "Compare your evidence and test one change in simulation.",
  ],
  [
    "Final review",
    "Compare your starting point and choose your next 30-day focus.",
  ],
];
export const week = (day: number) => Math.floor((day - 1) / 7);
export type Metrics = {
  score: number | null;
  compliance: number | null;
  reviewed: number;
  trades: number;
  lifetime: boolean;
  critical: number | null;
  risk: number;
  breaches: number;
  psych: number;
  checklist: number | null;
  checks: number;
  dna: string[];
  experience: string | null;
  placement: number | null;
  gap: string | null;
  lessons: number;
  quizzes: number;
  coach: string | null;
  policy: number;
};
export type Task = {
  kind: Focus | "review";
  title: string;
  prompt: string;
  href?: string;
  focus: Focus;
};
export type Evidence = {
  date: string;
  at: string;
  source: string;
  note?: string;
  action?: string;
  metrics: Metrics;
};
export type Reminder = "daily" | "weekly" | "off";
export type Plan = {
  id: string;
  version: number;
  startedAt: string;
  focus: Focus;
  paused: boolean;
  reminder: Reminder;
  baseline: Metrics;
  schedule: Task[];
  entries: Evidence[];
};
export const utc = (date: Date) => date.toISOString().slice(0, 10);
export function phase(p: Plan, today: string) {
  const count = p.entries.length,
    done = count === 30,
    logged = p.entries.at(-1)?.date;
  const waiting = !!logged && logged >= today && !done;
  const day = done ? 30 : waiting ? count : count + 1;
  return {
    day,
    count,
    done,
    waiting,
    available: !done && !waiting && !p.paused,
  };
}
export function shouldRemind(
  paused: boolean,
  reminder: Reminder,
  n: number,
  last: string | null,
  today: string,
) {
  return (
    !paused &&
    n < 30 &&
    (!last || last < today) &&
    (reminder === "daily" || (reminder === "weekly" && (n + 1) % 7 === 0))
  );
}
export function priorities(m: Metrics, previous?: Plan) {
  const reasons: { focus: Focus; text: string }[] = [];
  const add = (focus: Focus, text: string) => {
    if (!reasons.some((x) => x.focus === focus)) reasons.push({ focus, text });
  };
  if (m.risk || m.breaches || m.critical)
    add(
      "risk",
      m.risk +
        " Guardian alerts · " +
        m.breaches +
        " risk overruns · " +
        (m.critical ?? 0) +
        " critical rule misses",
    );
  if (!m.lifetime || m.experience === "never" || m.experience === "under6m")
    add(
      "learning",
      !m.lifetime
        ? "Start with paper exercises and the first available lesson."
        : "Build a foundation with short practice sessions.",
    );
  if (m.checklist !== null && m.checklist < 90)
    add(
      "checklist",
      "Average checklist compliance is " +
        Math.round(m.checklist) +
        "% across " +
        m.checks +
        " completed checks.",
    );
  if (m.compliance !== null && m.compliance < 90)
    add("strategy", "Review missed rules in your saved trade reviews.");
  if (m.trades > m.psych)
    add(
      "psychology",
      m.psych + " of " + m.trades + " recent trades have a psychology review.",
    );
  const axes: Record<string, Focus> = {
    R: "risk",
    T: "strategy",
    K: "learning",
    E: "psychology",
    D: "checklist",
  };
  for (const k of m.dna)
    if (axes[k])
      add(
        axes[k],
        "Trader DNA flagged " + names[axes[k]].toLowerCase() + " for practice.",
      );
  if (m.gap || (m.placement !== null && m.placement < 70))
    add(
      "learning",
      m.gap
        ? "Placement area to revisit · " + m.gap
        : "Revisit the foundations from your placement test.",
    );
  if (m.coach)
    add(
      coachFocus(m.coach),
      "Review your accepted AI Coach commitment · " + m.coach,
    );
  if (previous) {
    const issue = previous.schedule[previous.entries.length]?.focus;
    if (issue)
      add(issue, "Carry over the unfinished exercise from your last plan.");
    else
      add(
        previous.focus === "strategy" ? "replay" : "strategy",
        "Apply your last plan’s work to a new practice setting.",
      );
  }
  if (!m.checks) add("checklist", "Practice one checklist on a paper setup.");
  add("journal", "Capture one decision you can repeat.");
  return reasons;
}
function coachFocus(s: string): Focus {
  if (/risk|stop|size/i.test(s)) return "risk";
  if (/emotion|psych|tilt|revenge/i.test(s)) return "psychology";
  if (/check|discipline/i.test(s)) return "checklist";
  return "strategy";
}
const practice: Record<Focus, [string, string, string]> = {
  learning: [
    "Study one concept",
    "Use the next unlocked lesson or write a paper example of a concept you find difficult. Attempt a quiz only if the academy has unlocked it.",
    "/dashboard/academy",
  ],
  risk: [
    "Rehearse a stopping rule",
    "Review a Guardian alert or imagine reaching a paper loss limit. Describe the trigger and how you would stop the session.",
    "/dashboard/risk-guardian",
  ],
  psychology: [
    "Map a trigger",
    "Review a past decision or imagine missing a setup. Name the emotion and a cooling-off step.",
    "/journal",
  ],
  checklist: [
    "Test a checklist",
    "Apply your checklist to a past or hypothetical setup. Record a failed or uncertain condition and your response.",
    "/journal/checklists",
  ],
  strategy: [
    "Review one setup",
    "Compare an old or paper setup to one playbook. Identify the rule that would invalidate it.",
    "/journal/playbooks",
  ],
  journal: [
    "Write a journal entry",
    "Document a previous decision or a day spent observing. Include one specific lesson and a repeatable habit.",
    "/dashboard/daily-journal",
  ],
  replay: [
    "Practice a no-trade decision",
    "Step through historical candles or sketch a scenario on paper. Identify one signal to wait for and one reason to skip.",
    "/dashboard/backtest",
  ],
};
const sequence: (Focus | "focus")[] = [
  "journal",
  "learning",
  "focus",
  "psychology",
  "checklist",
  "focus",
  "journal",
  "risk",
  "checklist",
  "focus",
  "psychology",
  "risk",
  "focus",
  "journal",
  "strategy",
  "replay",
  "focus",
  "checklist",
  "strategy",
  "focus",
  "journal",
  "journal",
  "psychology",
  "focus",
  "replay",
  "learning",
  "focus",
  "journal",
  "journal",
  "journal",
];
export const growthDays = sequence.length;
const reviews: Record<number, string> = {
  7: "Which pattern did you notice most often? Choose one risk boundary for next week.",
  14: "Which stopping rule or cooling-off step could you follow? Identify a condition that made it difficult.",
  21: "Compare two paper or past examples. Which playbook rule gave the most consistent decision?",
  28: "Review the first three weekly notes. What changed in your process and what still needs work?",
  29: "Compare your baseline and current report. Identify one improvement or an area without enough evidence.",
  30: "Choose one habit to keep and one measurable practice goal for your next plan.",
};
export function schedule(m: Metrics, focus: Focus): Task[] {
  return sequence.map((slot, i) => {
    const day = i + 1;
    if (reviews[day])
      return {
        kind: "review",
        title:
          day === 30
            ? "Next plan recommendation"
            : day === 29
              ? "Final review & progress comparison"
              : "Week " + (week(day) + 1) + " review",
        prompt:
          reviews[day] +
          " Review your " +
          names[focus].toLowerCase() +
          " practice.",
        focus,
      };
    const kind = slot === "focus" ? focus : slot;
    const [title, prompt, href] = practice[kind];
    const angle = [
      "Describe your starting point.",
      "Write an if–then rule.",
      "Test a counterexample.",
      "Compare with a previous entry.",
    ][week(day)];
    const drill: Record<number, string> = {
      3: "Name the earliest sign of a problem.",
      6: "Describe how you would detect it tomorrow.",
      8: "Identify the first warning sign before the limit is reached.",
      10: "Write a response to a broken rule.",
      12: "Practice ending a simulated session early and explain why.",
      13: "Make that response practical under time pressure.",
      15: "Write down the minimum evidence for a valid example.",
      17: "List one exception you would reject.",
      19: "Remove one condition and explain how the decision changes.",
      20: "Compare the same rule on two examples.",
      24: "Look back at day 3. What is different?",
      27: "Identify a habit worth keeping for another month.",
    };
    const contextual: Partial<Record<Focus, string>> = {
      psychology:
        m.trades > m.psych
          ? "Review one of your " +
            (m.trades - m.psych) +
            " decisions without a psychology review. "
          : undefined,
      checklist:
        m.checklist !== null && m.checklist < 90
          ? "Your checklist average was " +
            Math.round(m.checklist) +
            "%. Revisit a missed condition. "
          : undefined,
      strategy:
        m.compliance !== null && m.compliance < 90
          ? "Use one of your missed rules as a counterexample. "
          : undefined,
      learning: m.quizzes
        ? "Use a concept from a passed quiz as a starting point. "
        : undefined,
    };
    const context =
      day === 1
        ? m.lifetime
          ? "Review a previous entry. "
          : "Start with a paper decision. "
        : kind === "risk" && m.risk
          ? "Check your " + m.risk + " recent alerts. "
          : kind === "learning" && m.gap
            ? "Revisit " + m.gap + ". "
            : slot === "focus" && m.coach && coachFocus(m.coach) === kind
              ? "Review the AI Coach commitment on " + m.coach + ". "
              : (contextual[kind] ?? "");
    return {
      kind,
      title,
      prompt: context + prompt + " " + (drill[day] ?? angle),
      href,
      focus: kind,
    };
  });
}
export function changes(a: Metrics, b: Metrics) {
  const out: string[] = [];
  for (const [key, title] of [
    ["score", "Discipline"],
    ["compliance", "Rule compliance"],
    ["checklist", "Checklist average"],
    ["lessons", "Lessons completed"],
    ["quizzes", "Quizzes passed"],
  ] as const) {
    if (key === "score" && a.policy !== b.policy) continue;
    const x = a[key],
      y = b[key];
    if (x != null && y != null && Number((y - x).toFixed(1)) > 0)
      out.push(
        title +
          " +" +
          Number((y - x).toFixed(1)) +
          (key === "lessons" || key === "quizzes" ? "" : " pts"),
      );
  }
  return out;
}
export function badges(p: Plan) {
  const n = p.entries.length;
  return [
    n >= 1 && "First practice",
    n >= 7 && "Weekly reviewer",
    n >= 21 && "Consistent practice",
    n === 30 && "30 days of practice",
  ].filter((v): v is string => !!v);
}
