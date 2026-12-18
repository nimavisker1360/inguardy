import prisma from "@/lib/prisma";
import { day } from "@/lib/billing";
import { getAdminEmails } from "@/lib/subscription-policy";
import type { Answers, Sample, Bank } from "./model";
import type { Report } from "./report";
type Event = { id: string; userId: string; submittedAt: Date | null };
type Paid = { id: string; userId: string; at: Date; tier: string | null };
type Cohort = Event & { kind: string; result: unknown };
export function conversions(
  rows: Cohort[],
  earlier: Event[],
  payments: Paid[],
) {
  const initial = rows.filter((r) => r.kind === "initial_assessment");
  const reports = new Map(
    initial.filter((r) => r.submittedAt).map((r) => [r.id, r]),
  );
  const byUser = new Map<string, Event[]>();
  for (const row of [...reports.values(), ...earlier]) {
    const events = byUser.get(row.userId) ?? [];
    events.push(row);
    byUser.set(row.userId, events);
  }
  for (const events of byUser.values())
    events.sort((a, b) => +b.submittedAt! - +a.submittedAt!);
  const purchased = new Map<string, string>();
  for (const p of [...payments].sort((a, b) => +a.at - +b.at)) {
    const last = byUser
      .get(p.userId)
      ?.find((a) => a.submittedAt && a.submittedAt <= p.at);
    if (
      last &&
      reports.has(last.id) &&
      !purchased.has(last.id) &&
      +p.at - +last.submittedAt! <= 7 * day
    )
      purchased.set(last.id, p.tier ?? "other");
  }
  const matrix = new Map<
    string,
    {
      version: string;
      plan: string;
      completed: number;
      coach: number;
      full: number;
      other: number;
    }
  >();
  for (const r of reports.values()) {
    const rec = (r.result as Report | null)?.recommendation;
    const version = rec?.version ?? "legacy",
      plan = rec?.plan ?? "compare";
    const key = version + "/" + plan;
    const item = matrix.get(key) ?? {
      version,
      plan,
      completed: 0,
      coach: 0,
      full: 0,
      other: 0,
    };
    item.completed++;
    const paid = purchased.get(r.id);
    if (paid)
      item[
        paid === "COACH" ? "coach" : paid === "FULL_PATH" ? "full" : "other"
      ]++;
    matrix.set(key, item);
  }
  return {
    started: initial.length,
    completed: reports.size,
    converted: purchased.size,
    rows: [...matrix.values()],
  };
}
export function attribute(
  rows: Event[],
  payments: { id: string; userId: string; at: Date }[],
  accepted = new Set(rows.map((r) => r.id)),
) {
  const counted = new Set<string>();
  const ordered = rows
    .filter((r) => r.submittedAt)
    .sort((a, b) => +b.submittedAt! - +a.submittedAt!);
  for (const p of payments) {
    const last = ordered.find(
      (a) => a.userId === p.userId && +a.submittedAt! <= +p.at,
    );
    if (last && accepted.has(last.id) && +p.at - +last.submittedAt! <= 7 * day)
      counted.add(p.id);
  }
  return counted.size;
}
export async function stats(days: number) {
  const since = new Date(Date.now() - days * day);
  const rows = await prisma.dnaAttempt.findMany({
    where: {
      excluded: false,
      startedAt: { gte: since },
      user: {
        role: "USER",
        email: { notIn: getAdminEmails(), mode: "insensitive" },
        NOT: { email: { endsWith: ".test" } },
      },
    },
    include: { _count: { select: { clicks: true } } },
  });
  const ids = [...new Set(rows.map((r) => r.userId))];
  const [revisions, orders, legacy] = await Promise.all([
    prisma.dnaRevision.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.revisionId))] } },
    }),
    prisma.checkoutOrder.findMany({
      where: {
        userId: { in: ids },
        fulfilledAt: { gte: since },
        total: { gt: 0 },
        winner: {
          environment: "production",
          status: { in: ["paid", "finished"] },
          confirmedAt: { not: null },
          review: null,
          paid: { gt: 0 },
        },
      },
      select: {
        id: true,
        userId: true,
        plan: { select: { tier: true } },
        winner: { select: { confirmedAt: true } },
      },
    }),
    prisma.payment.findMany({
      where: {
        userId: { in: ids },
        confirmedAt: { gte: since },
        status: "CONFIRMED",
        amount: { gt: 0 },
        OR: [{ txid: { not: null } }, { tronVerifiedTxid: { not: null } }],
      },
      select: {
        id: true,
        userId: true,
        confirmedAt: true,
        plan: { select: { tier: true } },
      },
    }),
  ]);
  const forms = new Map(
    revisions.map((r) => [r.id, r.form as unknown as Bank]),
  );
  const duration: number[] = [],
    drop = Array<number>(16).fill(0),
    recommendations: Record<string, number> = {},
    accuracy: Record<string, { n: number; right: number }> = {};
  let unknown = 0,
    partial = 0,
    clicks = 0;
  for (const r of rows) {
    if (!r.submittedAt) {
      drop[r.cursor]++;
      continue;
    }
    duration.push((+r.submittedAt - +r.startedAt) / 1000);
    const report = r.result as unknown as Report;
    if (report.total === null) partial++;
    const plan = report.recommendation?.plan ?? "compare";
    recommendations[plan] = (recommendations[plan] ?? 0) + 1;
    clicks += r._count.clicks;
    for (const { id } of r.sample as Sample) {
      const q = forms.get(r.revisionId)!.items.find((x) => x.id === id);
      if (!q?.correct) continue;
      const selected = (r.answers as Answers)[id];
      if (selected === "unknown") unknown++;
      const metric = (accuracy[id + " · v" + r.revisionId] ??= {
        n: 0,
        right: 0,
      });
      metric.n++;
      if (q.correct === selected) metric.right++;
    }
  }
  duration.sort((a, b) => a - b);
  const n = duration.length;
  // Include completions from earlier cohorts when locating the most recent report.
  const earlier = await prisma.dnaAttempt.findMany({
    where: {
      excluded: false,
      userId: { in: ids },
      startedAt: { lt: since },
      submittedAt: { gte: since },
    },
    select: { id: true, userId: true, submittedAt: true, kind: true },
  });
  const payments = [
    ...orders.map((o) => ({
      id: "order:" + o.id,
      tier: o.plan.tier,
      userId: o.userId,
      at: o.winner!.confirmedAt!,
    })),
    ...legacy.map((p) => ({
      id: "payment:" + p.id,
      tier: p.plan.tier,
      userId: p.userId,
      at: p.confirmedAt!,
    })),
  ];
  const purchases = attribute(
    [...rows, ...earlier],
    payments,
    new Set(rows.map((r) => r.id)),
  );
  return {
    conversion: conversions(
      rows,
      earlier.filter((r) => r.kind === "initial_assessment"),
      payments,
    ),
    started: rows.length,
    completed: n,
    percent: rows.length ? Math.round((n / rows.length) * 100) : 0,
    median: n
      ? Math.round(
          (duration[Math.floor(n / 2)] + duration[Math.floor((n - 1) / 2)]) / 2,
        )
      : 0,
    drop,
    unknown,
    partial,
    recommendations,
    accuracy,
    clicks,
    purchases,
  };
}
