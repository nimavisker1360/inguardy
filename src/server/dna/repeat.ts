import {canAccessFeature} from "@/server/entitlements"
import type { Prisma } from "@prisma/client";
import type { Kind } from "@/lib/dna";
import { entitlement } from "@/server/payments/whop-sandbox/personal";
import { day } from "@/lib/billing";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";
import { slots } from "./model";
import type { Report } from "./report";
import prisma from "@/lib/prisma";
export const kinds: Kind[] = ["initial_assessment", "supplement", "monthly"];
export function groups(kind: Kind, n: number) {
  if (kind === kinds[0]) return slots;
  return slots.filter(
    (s) => s[0] !== "P" && (s[0] !== "T" || (+s[1] - 1) % 2 === n % 2),
  );
}
export async function paid(db: Prisma.TransactionClient, userId: string) {
  if(!await canAccessFeature(userId,'followUp',undefined,db))return false
  const sandbox=entitlement(userId);
  if(sandbox)return !!sandbox.term;
  return !!(await db.subscription.findFirst({
    where: {
      userId,
      ...activeSubscriptionWhere(),
      plan: {
        tier: { in: ["COACH", "FULL_PATH"] },
        isTrial: false,
        isFree: false,
      },
    },
    select: { id: true },
  }));
}
type Row = { id: string; kind: string; submittedAt: Date | null };
export function schedule(rows: Row[], subscriber: boolean, now = Date.now()) {
  const first = rows.filter((r) => r.kind === kinds[0] && r.submittedAt);
  return kinds.flatMap((kind) => {
    if (kind !== kinds[0] && (!subscriber || !first.length)) return [];
    const previous = rows.filter((r) => r.kind === kind);
    const open = previous.find((r) => !r.submittedAt)?.id;
    const last = previous.find((r) => r.submittedAt)?.submittedAt;
    if (kind === "supplement" && !open && last && last >= first[0].submittedAt!)
      return [];
    const anchor =
      last ?? (kind === "monthly" ? first.at(-1)?.submittedAt : null);
    const date =
      kind !== "supplement" && anchor ? new Date(+anchor + 30 * day) : null;
    return [{ kind, open, date, ready: !!open || !date || +date <= now }];
  });
}
export async function trend(userId: string, id: string) {
  const a = await prisma.dnaAttempt.findFirst({
    where: { userId, id, submittedAt: { not: null } },
  });
  if (!a) return [];
  const rows = await prisma.dnaAttempt.findMany({
    where: {
      userId,
      kind: a.kind,
      algorithm: a.algorithm,
      revisionId: a.revisionId,
      submittedAt: { lte: a.submittedAt! },
    },
    orderBy: { submittedAt: "desc" },
    take: 12,
    select: { result: true, submittedAt: true },
  });
  return rows
    .flatMap((r) => {
      const v = r.result as unknown as Report;
      return v?.scores
        ? [
            {
              date: r.submittedAt!.toISOString(),
              scores: v.scores,
              total: v.total,
            },
          ]
        : [];
    })
    .reverse();
}
export async function notes(userId: string, until: Date) {
  if (!(await paid(prisma, userId))) return null;
  const from = new Date(+until - 30 * day);
  const rows = await prisma.trade.findMany({
    where: {
      userId,
      account: { userId },
      closedAt: { gte: from, lte: until },
      status: "CLOSED",
    },
    select: { notes: true },
  });
  if (rows.length < 5) return null;
  return {
    from: from.toISOString(),
    until: until.toISOString(),
    count: rows.length,
    noted: rows.filter((r) => r.notes?.trim()).length,
  };
}
