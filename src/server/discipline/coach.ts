import {
  bucket,
  classify,
  discipline,
  diff,
  evaluated,
  groups,
  ids,
  performance,
  ratio,
  ruleTable,
  type Policy,
  type Trade,
} from "@/lib/discipline/analytics";
import {invalidResult} from '@/server/ai/meter'
import { generateOpenAiJson, OpenAiClientError } from "@/server/ai/openai-client";
import { z } from "zod";

const actions = {
  review: [
    "Review each decision against the saved plan.",
    "At the end of each session, revisit unanswered conditions.",
    "Add a separate confirmation for each observable condition.",
  ],
  rule: [
    "Recheck this rule before recording the decision.",
    "Log exceptions beside that rule and review them at the end of the week.",
    "Move this rule near the top and phrase it as a yes or no question.",
  ],
  comparison: [
    "Compare like-for-like executions.",
    "Group the linked trades by market, session and version before comparing outcomes.",
    "Record market context before the decision.",
  ],
  losses: [
    "Record the plan again after consecutive losses.",
    "Review the next entry after each losing sequence against the same checklist.",
    "Add a prompt to recheck the plan after losses.",
  ],
  risk: [
    "Record planned risk and opening balance together.",
    "Audit measured risk against the saved limit after each session.",
    "Add a check for risk as a percentage of opening balance.",
  ],
  session: [
    "Record the session consistently.",
    "Review exceptions in the lowest-compliance session separately.",
    "Add a session confirmation.",
  ],
  limit: [
    "Keep a daily entry count per account and plan.",
    "Compare the running count with the saved daily limit each day.",
    "Show the remaining daily allowance in the pre-entry notes.",
  ],
  pre: [
    "Finish the pre-trade check before entry.",
    "Review missing and late checks at the end of each day.",
    "Mark essential pre-entry questions as required.",
  ],
  version: [
    "Keep strategy versions separate.",
    "Compare the same symbol and session across versions this week.",
    "Confirm the version before recording a decision.",
  ],
} as const;
type Topic = keyof typeof actions;
type Fact = {
  topic: Topic;
  label: string;
  values: Record<string, number | null>;
  ids: string[];
  tone: "strength" | "weakness" | "context";
};
export const numberText = (n: number | null) => (n == null ? "N/A" : Number(n.toFixed(2)).toString());
export function describe(f: Fact) {
  return (
    f.label +
    " · " +
    Object.entries(f.values)
      .map(([name, value]) => name + " " + numberText(value))
      .join(" · ")
  );
}
// Use full account history, even when the report is filtered by symbol or session.
export function context(all: Trade[]) {
  const after = new Set<string>(),
    excess = new Set<string>();
  for (const [, account] of bucket(all, (t) => t.accountId)) {
    const exits = account.filter((t) => t.closed).sort((a, b) => a.closed!.localeCompare(b.closed!));
    const entries = account
      .filter((t) => t.opened)
      .sort((a, b) => a.opened!.localeCompare(b.opened!) || a.id.localeCompare(b.id));
    let i = 0,
      losses = 0;
    const counts = new Map<string, number>();
    for (const t of entries) {
      while (i < exits.length && exits[i].closed! < t.opened!) {
        const n = exits[i++].net;
        losses = n != null && n < 0 ? losses + 1 : 0;
      }
      if (losses >= 2) after.add(t.id);
      if (t.book === "none") continue;
      const key = t.opened!.slice(0, 10) + "/" + t.book;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (t.dailyLimit != null && count > t.dailyLimit) excess.add(t.id);
    }
  }
  return { after, excess };
}
export function evidence(all: Trade[], rows: Trade[], policy: Policy) {
  const facts: Fact[] = [];
  const { after, excess } = context(all);
  const reviewed = rows.filter((t) => t.rules.some(evaluated));
  const { compliance, eligible, preTrade, critical } = discipline(rows, policy);
  function add(
    topic: Topic,
    label: string,
    values: Fact["values"],
    part: Trade[],
    tone: Fact["tone"] = "context",
  ) {
    facts.push({ topic, label, values, ids: ids(part), tone });
  }
  add(
    "review",
    "Recorded execution",
    {
      trades: rows.length,
      reviewed: reviewed.length,
      "compliance %": compliance,
      critical,
      "psychology reviews": rows.filter((t) => t.psychologyReviewed).length,
    },
    rows,
  );
  const rules = ruleTable(rows);
  for (const r of rules.filter((r) => r.failed).slice(0, 5)) {
    facts.push({
      topic: "rule",
      label: r.title + " · " + r.source,
      values: {
        failed: r.failed,
        evaluated: r.evaluated,
        "pass %": r.rate,
        "critical failures": r.critical ? r.failed : 0,
      },
      ids: r.violated,
      tone: "weakness",
    });
  }
  for (const r of rules
    .filter((r) => r.passed && !r.failed)
    .sort((a, b) => b.passed - a.passed)
    .slice(0, 3)) {
    facts.push({
      topic: "rule",
      label: r.title + " · " + r.source,
      values: { passed: r.passed, evaluated: r.evaluated },
      ids: r.followed,
      tone: "strength",
    });
  }
  const followed = rows.filter((t) => classify(t) === groups[0]);
  const violated = rows.filter(
    (t) =>
      !([groups[3], groups[4]] as string[]).includes(classify(t)) && t.rules.some((r) => r.result === "fail"),
  );
  const a = performance(followed),
    b = performance(violated);
  add(
    "comparison",
    "Fully compliant vs recorded violations · excludes retrospective reviews",
    {
      "closed compliant": a.count,
      "closed violated": b.count,
      "compliant R": a.averageR,
      "violated R": b.averageR,
      "R difference": diff(a.averageR, b.averageR),
      "compliant R sample": a.rCount,
      "violated R sample": b.rCount,
      "compliant win %": a.winRate,
      "violated win %": b.winRate,
      ...(a.currency && a.currency === b.currency
        ? { "mean compliant net": a.average, "mean violated net": b.average }
        : {}),
    },
    [...followed, ...violated],
  );
  const timed = reviewed.filter(
    (t) => t.opened && !t.lateReview && !t.rules.filter(evaluated).every((r) => r.late),
  );
  const rate = (part: Trade[]) =>
    ratio(part.filter((t) => t.rules.some((r) => r.result === "fail")).length, part.length);
  const loss = timed.filter((t) => after.has(t.id)),
    other = timed.filter((t) => !after.has(t.id));
  add(
    "losses",
    "Violation rate after consecutive closed losses vs other entries",
    {
      "after losses": loss.length,
      "violation %": rate(loss),
      other: other.length,
      "other %": rate(other),
      "difference (pp)": diff(rate(loss), rate(other)),
    },
    timed,
  );
  for (const [topic, label, part, failed] of [
    [
      "risk",
      "Risk amount vs saved percentage of opening balance",
      rows.filter((t) => t.riskExceeded != null),
      (t: Trade) => t.riskExceeded,
    ],
    [
      "limit",
      "Daily entries vs saved limit per account and playbook",
      rows.filter((t) => t.dailyLimit != null && t.opened && t.book !== "none"),
      (t: Trade) => excess.has(t.id),
    ],
  ] as const) {
    const breaches = part.filter(failed);
    add(
      topic,
      label,
      { exceeded: part.length ? breaches.length : null, measured: part.length },
      breaches.length ? breaches : part,
      !part.length ? "context" : breaches.length ? "weakness" : "strength",
    );
  }
  add(
    "pre",
    "Timely, complete checks",
    { eligible, "completion %": preTrade, "unknown timing": rows.length - eligible },
    rows.filter((t) => t.pre != null),
    !eligible ? "context" : preTrade === 100 ? "strength" : "weakness",
  );
  const sessions = bucket(reviewed, (t) => t.session)
    .map(([name, part]) => ({ name, part, rate: discipline(part, policy).compliance! }))
    .sort((x, y) => x.rate - y.rate);
  for (const s of sessions)
    add(
      "session",
      "Session · " + s.name,
      {
        reviewed: s.part.length,
        "compliance %": s.rate,
        "overall %": compliance,
        "difference (pp)": diff(s.rate, compliance),
      },
      s.part,
    );
  for (const [, part] of bucket(
    rows.filter((t) => t.version !== "?"),
    (t) => t.book,
  )) {
    const versions = bucket(part, (t) => t.version).sort(([a], [b]) => Number(a) - Number(b));
    for (const [i, [v, trades]] of versions.entries()) {
      const stats = performance(trades);
      const prior = versions[i - 1];
      const previous = performance(prior?.[1] ?? []);
      add(
        "version",
        part[0].name + " · version " + v + (prior ? " vs v" + prior[0] : ""),
        {
          version: Number(v),
          closed: stats.count,
          "average R": stats.averageR,
          "win %": stats.winRate,
          "compliance %": discipline(trades, policy).compliance,
          ...(prior
            ? {
                "previous version": Number(prior[0]),
                "prior closed": previous.count,
                "R change": diff(stats.averageR, previous.averageR),
                "win change (pp)": diff(stats.winRate, previous.winRate),
              }
            : {}),
        },
        [...trades, ...(prior?.[1] ?? [])],
      );
    }
  }
  return facts;
}
const selection = z.strictObject({
  summary: z.number().int(),
  strength: z.number().int(),
  weakness: z.number().int(),
  priority: z.number().int(),
  plan: z.number().int(),
  checklist: z.number().int(),
});
export function renderCoach(facts: Fact[], raw: unknown) {
  const enough = (facts[0].values.reviewed ?? 0) >= 10;
  const parsed = selection.safeParse(raw);
  const valid =
    parsed.success &&
    Object.entries(parsed.data).every(([key, index]) => {
      const tone = key === "strength" || key === "weakness" ? key : null;
      if (tone && !facts.some((f) => f.tone === tone)) return index === -1;
      const f = facts[index];
      return f && f.ids.length && (tone ? f.tone === tone : key === "summary" || f.tone !== "strength");
    });
  const source = !enough ? "insufficient" : valid ? "OpenAI" : "computed";
  const fallback = facts.findIndex((f) => f.tone === "weakness");
  const target = Math.max(0, fallback);
  const chosen =
    source === "OpenAI" && parsed.success
      ? parsed.data
      : {
          summary: 0,
          strength: facts.findIndex((f) => f.tone === "strength"),
          weakness: fallback,
          priority: target,
          plan: target,
          checklist: target,
        };
  const sections = Object.entries(chosen).map(([key, index]) => {
    const fact = facts[index];
    const step = key === "priority" ? 0 : key === "plan" ? 1 : key === "checklist" ? 2 : null;
    const text = !fact
      ? "No supported finding."
      : step == null
        ? describe(fact)
        : actions[fact.topic][step] + " · " + fact.label;
    return {
      key,
      index,
      text:
        (key === "summary" && !enough
          ? "Insufficient data for AI analysis. At least 10 reviewed trades are needed. "
          : "") + text,
    };
  });
  return { source, sections, facts };
}
export async function coach(userId: string, facts: Fact[], useAI: boolean) {
  if (!useAI || (facts[0].values.reviewed ?? 0) < 10) return renderCoach(facts, null);
  // The model can prioritize only measured findings. It cannot supply prose, numbers or trade identifiers.
  const candidates = facts
    .slice(0, 100)
    .map(({ topic, tone, values, ids }, index) => ({ index, topic, tone, values, available: !!ids.length }));
  try {
    const output = await generateOpenAiJson(JSON.stringify(candidates), { feature:"Discipline Coach", validate:raw=>selection.parse(JSON.parse(raw)),
      userId,
      timeoutMs: 30000,
      maxOutputTokens: 1300,
      systemInstruction:
        "Analyze discipline evidence by topic, including compliant vs violated outcomes, loss sequences, risk, session, daily limit, pre-entry and version changes. Compare rates only with sufficient samples. Do not infer causality, mental state, future performance or signals. Select the best supported available evidence index for summary, strength, weakness, priority habit, weekly plan and checklist change. Strength and weakness must match the given tone. Use -1 only if no candidate for that tone. For priority, plan and checklist focus on weaknesses or review gaps, never strengths. Prefer high sample sizes and critical repeated failures. Return only the requested indices.",
      schema: {
        type: "object",
        properties: Object.fromEntries(Object.keys(selection.shape).map((k) => [k, { type: "integer" }])),
        required: Object.keys(selection.shape),
        additionalProperties: false,
      },
    });
    const result=renderCoach(facts,JSON.parse(output))
    if(result.source!=="OpenAI")invalidResult()
    return result
  } catch (e) {
    if (e instanceof OpenAiClientError || e instanceof SyntaxError){invalidResult();return renderCoach(facts, null)}
    throw e;
  }
}
export type Coach = ReturnType<typeof renderCoach>;
