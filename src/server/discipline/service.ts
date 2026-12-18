import { prisma } from "@/lib/prisma";
import {
  dayMs,
  dimensions,
  aggregate,
  dateKey,
  matches,
  monday,
  weekly,
  type Filters,
  type Policy,
  type Trade,
} from "@/lib/discipline/analytics";
import { readJob } from "@/server/ai-backtest/jobs";
import { currentPolicy, journal } from "./data";
import { coach, evidence, type Coach } from "./coach";
import { z } from "zod";
const field = z.string().max(256).optional();
export const filters = z
  .strictObject({
    accountId: field,
    book: field,
    symbol: field,
    session: field,
    direction: field,
    timeframe: field,
    version: field,
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to, "Invalid range");
export async function report(userId: string, f: Filters) {
  const [{ all, options }, policy] = await Promise.all([journal(userId), currentPolicy(userId)]);
  const rows = all.filter((t) => matches(t, f));
  const runs =
    f.book && f.book !== "none"
      ? await prisma.playbookSimulation.findMany({
          where: {
            edition: { strategyId: f.book, userId, strategy: { userId } },
            run: { userId, kind: "run", status: "completed" },
          },
          select: { runId: true, kind: true, edition: { select: { version: true } }, createdAt: true },
          orderBy: { createdAt: "desc" },
        })
      : [];
  return {
    policy,
    options,
    analysis: aggregate(rows, policy),
    runs: runs.map((r) => ({
      id: r.runId,
      kind: r.kind,
      version: r.edition.version,
      date: r.createdAt.toISOString(),
    })),
  };
}
export type Report = Awaited<ReturnType<typeof report>>;
export async function simulation(userId: string, book: string, id: string) {
  const link = await prisma.playbookSimulation.findFirst({
    where: {
      runId: id,
      edition: { strategyId: book, userId, strategy: { userId } },
      run: { userId, kind: "run", status: "completed" },
    },
    select: { edition: { select: { version: true } }, kind: true },
  });
  if (!link) return null;
  const job = await readJob(userId, id, { page: 0, evaluation: false, trade: null });
  if (typeof job !== "object" || !("result" in job) || !job.result || !job.rules) return null;
  const { metrics: m, source } = job.result,
    r = job.rules;
  const days = 1 + (Date.parse(r.endDate) - Date.parse(r.startDate)) / dayMs;
  return {
    version: link.edition.version,
    manual: link.kind === "manual",
    source,
    from: r.startDate,
    to: r.endDate,
    symbol: r.symbol,
    timeframe: r.timeframe,
    currency: r.accountCurrency,
    costs: {
      spread: r.spread,
      spreadMode: r.spreadMode ?? "fixed",
      commission: r.commission,
      slippage: r.slippage,
      swap: r.swap ?? null,
      basis: r.priceBasis,
    },
    count: m.count,
    winRate: m.count ? m.winRate : null,
    averageR: m.count ? m.averageR : null,
    profitFactor: m.count ? m.profitFactor : null,
    expectancy: m.count ? m.expectancy : null,
    drawdown: m.count ? m.balanceDrawdown : null,
    frequency: days > 0 ? m.count / days : null,
    minutes: m.count ? m.meanMinutes : null,
  };
}
export type Simulation = NonNullable<Awaited<ReturnType<typeof simulation>>>;
export async function card(userId: string, accountId?: string) {
  const start = monday(Date.now());
  const [{ all }, policy] = await Promise.all([
    journal(userId, accountId || undefined, new Date(Date.parse(start) - 7 * dayMs)),
    currentPolicy(userId),
  ]);
  return weekly(all, policy, start);
}
export type Week = ReturnType<typeof weekly> & {
  policy: Policy;
  scope: string;
  source: Coach["source"];
  summary: string;
  action: string;
  related: string[];
};
export function weekScope(rows: Trade[], f: Filters, date: string) {
  const start = monday(Date.parse(date));
  const base = rows.filter((t) => matches(t, { ...f, from: undefined, to: undefined }));
  return {
    base,
    start,
    current: base.filter((t) => matches(t, { from: start, to: dateKey(Date.parse(start) + 6 * dayMs) })),
  };
}
export async function generate(userId: string, f: Filters, ai: boolean, date?: string) {
  const [{ all, options }, policy] = await Promise.all([journal(userId), currentPolicy(userId)]);
  if (!date)
    return coach(
      userId,
      evidence(
        all,
        all.filter((t) => matches(t, f)),
        policy,
      ),
      ai,
    );
  const { base, start, current } = weekScope(all, f, date);
  const result = await coach(userId, evidence(all, current, policy), ai);
  const scope =
    dimensions
      .flatMap((key) =>
        f[key]
          ? [
              key +
                " · " +
                (options.find((o) => o.key === key)?.values.find((v) => v.value === f[key])?.label ??
                  "Unknown"),
            ]
          : [],
      )
      .join(" / ") || "All accounts and playbooks";
  const snapshot: Week = {
    ...weekly(base, policy, start),
    policy,
    scope,
    source: result.source,
    summary: result.sections.find((s) => s.key === "summary")!.text,
    action: result.sections.find((s) => s.key === "priority")!.text,
    related: current.map((t) => t.id),
  };
  await prisma.disciplineReport.create({
    data: { userId, weekStart: new Date(start), snapshot: JSON.parse(JSON.stringify(snapshot)) },
  });
  return snapshot;
}
