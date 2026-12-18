import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { netTradePnl } from "@/lib/prop-firm-rule-sync";
import { realizedR, timing } from "@/lib/checklists/discipline";
import {
  defaults,
  dimensions,
  type Component,
  type Trade,
  type Rule,
  type Policy,
} from "@/lib/discipline/analytics";
import { z } from "zod";

const pct = z.number().int().min(0).max(100);
export const settings = z.strictObject({
  weights: z
    .strictObject({ strategy: pct, risk: pct, preTrade: pct, psychology: pct })
    .refine((w) => Object.values(w).reduce((s, x) => s + x, 0) === 100),
  minimum: pct,
  criticalCap: pct.nullable(),
});
export async function currentPolicy(userId: string): Promise<Policy> {
  const row = await prisma.disciplinePolicy.findFirst({ where: { userId }, orderBy: { version: "desc" } });
  return row ? { ...settings.parse(row.settings), version: row.version } : defaults;
}

const select = {
  id: true,
  accountId: true,
  account: { select: { currency: true, name: true } },
  symbol: true,
  session: true,
  timeframe: true,
  direction: true,
  source: true,
  status: true,
  openedAt: true,
  closedAt: true,
  profitLoss: true,
  commission: true,
  swap: true,
  riskAmount: true,
  balanceAtOpen: true,
  playbookId: true,
  psychologyReviewCompletedAt: true,
  checklistRun: {
    select: {
      userId: true,
      accountId: true,
      session: true,
      timeframe: true,
      playbookId: true,
      playbookName: true,
      strategyVersion: true,
      strategySnapshot: true,
      rules: true,
      checkedAt: true,
      completed: true,
    },
  },
  strategyReview: {
    select: {
      strategyId: true,
      strategyVersion: true,
      strategyNameSnapshot: true,
      strategySnapshot: true,
      updatedAt: true,
      ruleReviews: {
        select: {
          id: true,
          originalRuleId: true,
          ruleTitleSnapshot: true,
          ruleDescriptionSnapshot: true,
          ruleSectionSnapshot: true,
          isRequiredSnapshot: true,
          status: true,
          updatedAt: true,
        },
      },
    },
  },
  checklists: {
    select: {
      checklistTemplateId: true,
      categorySnapshot: true,
      titleSnapshot: true,
      templateVersion: true,
      stage: true,
      fromDefault: true,
      answers: {
        select: {
          id: true,
          checklistItemId: true,
          titleSnapshot: true,
          descriptionSnapshot: true,
          sectionSnapshot: true,
          isRequiredSnapshot: true,
          isCriticalSnapshot: true,
          checked: true,
          recordedAnswer: true,
          expectedAnswerSnapshot: true,
          answeredAt: true,
        },
      },
    },
  },
} satisfies Prisma.TradeSelect;
type Row = Prisma.TradeGetPayload<{ select: typeof select }>;
const frozen = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  description: z.string().nullish(),
  section: z.string().nullish(),
  isRequired: z.boolean(),
  isCritical: z.boolean(),
  allowNA: z.boolean().optional(),
  expectedAnswer: z.enum(["YES", "NO"]),
  answer: z.enum(["YES", "NO", "NA"]).nullable(),
  sources: z.array(z.string()).optional(),
});
const plan = z.object({
  riskPerTrade: z.number().positive().nullish(),
  maxTradesPerDay: z.number().int().positive().nullish(),
});
function component(section: string | null | undefined, fallback: Component): Component {
  switch (section?.trim().toLowerCase()) {
    case "risk":
    case "risk management":
    case "invalidation":
      return "risk";
    case "psychology":
      return "psychology";
    default:
      return fallback;
  }
}
function outcome(answer: string | null, expected: string): Rule["result"] {
  if (answer === "NA") return "na";
  if (answer !== "YES" && answer !== "NO") return "missing";
  return answer === expected ? "pass" : "fail";
}
export function project(row: Row, userId: string, books: Map<string, string>): Trade {
  const linked = row.checklistRun;
  const run =
    linked?.userId === userId && (!linked.accountId || linked.accountId === row.accountId) ? linked : null;
  const review = row.strategyReview;
  const book = review?.strategyId ?? run?.playbookId ?? row.playbookId ?? "none";
  const decision = run && (!run.playbookId || run.playbookId === book) ? run : null;
  const version = String(decision?.strategyVersion ?? review?.strategyVersion ?? "?");
  const limits = plan.safeParse(decision?.strategySnapshot ?? review?.strategySnapshot).data;
  const when = timing(decision?.checkedAt ?? null, row.openedAt);
  const rules = new Map<string, Rule>();
  // A stored decision takes priority over later snapshots of the same item.
  function add(id: string, definition: unknown[], rule: Omit<Rule, "key">) {
    const previous = rules.get(id);
    if (previous && (previous.result !== "missing" || rule.result === "missing")) return;
    const key = JSON.stringify([id, rule.title, rule.component, rule.critical, ...definition]);
    rules.set(id, { ...rule, key });
  }
  if (Array.isArray(decision?.rules))
    decision.rules.forEach((raw, i) => {
      const parsed = frozen.safeParse(raw);
      if (!parsed.success) return;
      const r = parsed.data,
        source = r.sources?.[0] || "Checklist";
      const isStrategy = source.endsWith(" · Strategy");
      const key = r.id || row.id + "#" + i;
      add(key, [r.description ?? null, r.section, r.expectedAnswer, r.isRequired, r.allowNA], {
        title: r.title,
        source,
        component: component(r.section, isStrategy ? "strategy" : "preTrade"),
        critical: r.isCritical,
        result: outcome(r.answer, r.expectedAnswer),
        late: when === "RETROSPECTIVE",
      });
    });
  if (review && (!decision?.strategyVersion || decision.strategyVersion === review.strategyVersion)) {
    for (const r of review.ruleReviews) {
      add(
        r.originalRuleId || r.id,
        [r.ruleDescriptionSnapshot, r.ruleSectionSnapshot, "YES", r.isRequiredSnapshot],
        {
          title: r.ruleTitleSnapshot,
          source: "Strategy review",
          component: component(r.ruleSectionSnapshot, "strategy"),
          critical: false,
          result:
            r.status === "FOLLOWED"
              ? "pass"
              : r.status === "VIOLATED"
                ? "fail"
                : r.status === "NOT_APPLICABLE"
                  ? "na"
                  : "missing",
          late: timing(r.updatedAt, row.openedAt) === "RETROSPECTIVE",
        },
      );
    }
  }
  for (const c of row.checklists) {
    if (decision && c.fromDefault && !c.answers.some((a) => a.checked || a.recordedAnswer)) continue;
    for (const a of c.answers) {
      // Older forms submitted every unchecked box even when untouched.
      const answer = a.recordedAnswer ?? (a.checked ? "YES" : null);
      const origin = c.stage === "BEFORE" || c.categorySnapshot === "Pre Trade" ? "preTrade" : "strategy";
      add(
        a.checklistItemId || a.id,
        [
          a.descriptionSnapshot,
          a.sectionSnapshot,
          a.expectedAnswerSnapshot,
          a.isRequiredSnapshot,
          c.categorySnapshot,
          c.stage,
        ],
        {
          title: a.titleSnapshot,
          source: c.titleSnapshot + " · v" + (c.templateVersion ?? "?"),
          component: component(a.sectionSnapshot, component(c.categorySnapshot, origin)),
          critical: a.isCriticalSnapshot,
          result: outcome(answer, a.expectedAnswerSnapshot),
          late: timing(a.answeredAt, row.openedAt) === "RETROSPECTIVE",
        },
      );
    }
  }
  const risk = Number(row.riskAmount),
    balance = Number(row.balanceAtOpen);
  const net = row.status === "CLOSED" && row.profitLoss != null ? netTradePnl(row) : null;
  return {
    id: row.id,
    accountId: row.accountId,
    currency: row.account.currency.trim().toUpperCase(),
    book,
    name: books.get(book) ?? review?.strategyNameSnapshot ?? decision?.playbookName ?? "No playbook",
    version,
    symbol: row.symbol,
    session: row.session || decision?.session || "Unknown",
    timeframe: row.timeframe || decision?.timeframe || "Unknown",
    direction: row.direction,
    source: row.source,
    opened: row.openedAt?.toISOString() ?? null,
    closed: row.status === "CLOSED" ? (row.closedAt?.toISOString() ?? null) : null,
    net,
    r: realizedR(net, risk),
    rules: [...rules.values()],
    pre: when === "UNKNOWN" ? null : when === "PRE_TRADE" && !!decision?.completed,
    riskExceeded:
      limits?.riskPerTrade && risk > 0 && balance > 0 ? risk * 100 > balance * limits.riskPerTrade : null,
    dailyLimit: limits?.maxTradesPerDay ?? null,
    psychologyReviewed: !!row.psychologyReviewCompletedAt,
    lateReview: when === "RETROSPECTIVE",
  };
}

export async function journal(userId: string, accountId?: string, since?: Date) {
  const [data, books] = await Promise.all([
    prisma.trade.findMany({
      where: {
        userId,
        account: { userId },
        accountId,
        status: { not: "CANCELLED" },
        openedAt: since ? { gte: since } : undefined,
      },
      select,
      orderBy: [{ openedAt: "desc" }, { id: "asc" }],
    }),
    prisma.playbookStrategy.findMany({ where: { userId }, select: { id: true, name: true } }),
  ]);
  const names = new Map(books.map((b) => [b.id, b.name]));
  const accounts = new Map(data.map((t) => [t.accountId, t.account.name + " · " + t.account.currency]));
  const all = data.map((t) => project(t, userId, names));
  const options = dimensions.map((key) => ({
    key,
    values: [...new Set(all.map((t) => t[key]))].sort().map((value) => ({
      value,
      label:
        key === "book"
          ? (names.get(value) ?? "No playbook")
          : key === "accountId"
            ? accounts.get(value)!
            : value,
    })),
  }));
  return { all, options };
}
