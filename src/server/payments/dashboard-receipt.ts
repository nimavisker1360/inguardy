import { liveDetails, receiptEvents, accessWindow } from "./receipt-details";
import type { Details } from "@/lib/receipt-details";
import prisma from "@/lib/prisma";
import { whopEnabled } from "@/lib/billing";
import { enabled as dnaEnabled } from "@/server/dna/model";
import { entitlement, personalSandbox } from "./whop-sandbox/personal";
import { configuration } from "./whop-sandbox/api";
import { database } from "./whop-sandbox/store";
import { environment, provider } from "./whop/catalog";
import { getActiveSubscription } from "@/lib/active-subscription";

export type Receipt = {
  key: string;
  details: Details;
  test: boolean;
  tier: string;
  days: number;
  amount: number;
  refund: number;
  reference: string;
  method: string;
  date: Date;
  start: Date;
  end: Date;
  active: boolean;
  paymentStatus?: string;
  accessStatus?: "Scheduled" | "Expired" | "Active" | "Revoked";
  remaining?: number;
  totalEnd?: Date | null;
  tax?: number | null;
  clock?: number;
  confirmation?: string;
};
type Result =
  | Receipt
  | "declined"
  | "insufficient"
  | "cancelled"
  | "expired"
  | "disputed"
  | "pending"
  | "failed"
  | "refunded"
  | "missing";
type Params = {
  launch?: string;
  order?: string;
  returned?: string;
  payment_id?: string;
  receipt_id?: string;
};
const orderPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const paymentPattern = /^pay_[a-zA-Z0-9_-]{1,150}$/;

export function returnReference(p: Params) {
  if (typeof p.order === "string" && orderPattern.test(p.order)) {
    return { key: "live." + p.order, query: "order=" + p.order };
  }
  if (p.returned === "1" && p.launch !== undefined) {
    if (
      typeof p.launch !== "string" ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(p.launch)
    )
      return null;
    return { key: "test." + p.launch, query: "returned=1&launch=" + p.launch };
  }
  const id = p.payment_id || p.receipt_id;
  if (p.returned === "1" && typeof id === "string" && paymentPattern.test(id))
    return { key: "payment." + id, query: "returned=1&payment_id=" + id };
  return null;
}

export async function receiptFor(
  userId: string,
  key?: string,
): Promise<Result> {
  const owner = personalSandbox(userId);
  if (owner && key?.startsWith("live.")) return "missing";
  if (
    key !== undefined &&
    !/^(live\.[a-zA-Z0-9_-]{1,100}|payment\.pay_[a-zA-Z0-9_-]{1,150}|test\.[a-fA-F0-9-]{36})$/.test(
      key,
    )
  )
    return "missing";
  if (
    key?.startsWith("test.") ||
    key?.startsWith("payment.") ||
    (!key && owner)
  ) {
    if (!owner || !configuration()) return "missing";
    const r = database().personalReceipt(
      owner,
      key?.startsWith("payment.")
        ? { payment: key.slice(8) }
        : key
          ? { launch: key.slice(5) }
          : undefined,
    );
    if (
      !r &&
      key?.startsWith("test.") &&
      database().ownsLaunch(owner, key.slice(5))
    ) {
      const db = database(),
        id = key.slice(5),
        order = db.order(id);
      if (order?.state === "cancelled") return "cancelled";
      if (
        order?.state === "expired" ||
        (order && Date.now() - order.created >= 1800000)
      )
        return "expired";

      if (
        !order &&
        db.timeline(owner).find((x) => x.launch === id)?.status === "expired"
      )
        return "expired";
    }
    if (!r)
      return key?.startsWith("test.") &&
        database().ownsLaunch(owner, key.slice(5))
        ? "pending"
        : "missing";
    if (!r.started && r.status !== "paid" && r.status !== "partial")
      return r.status;
    if (!r.started || !r.expires) return "pending";
    const db = database(),
      s = db.summary(owner),
      grant = db.grant(r.launch);
    const details = db.details(owner, r.launch, r.payment, s);
    const active = s.current?.launch === r.launch;
    const revoked =
      !["paid", "partial"].includes(r.status) || db.spent(r.launch);
    const status = revoked
      ? "Revoked"
      : active
        ? "Active"
        : r.expires <= s.now
          ? "Expired"
          : r.started > s.now
            ? "Scheduled"
            : "Revoked";
    return {
      key: "test." + r.launch,
      test: true,
      details,
      tier: r.tier,
      days: r.days,
      amount: grant ? grant.total / 100 : r.price,
      tax: grant?.tax == null ? null : grant.tax / 100,
      paymentStatus: r.status,
      accessStatus: status,
      remaining: s.remainingDays,
      totalEnd: s.end ? new Date(s.end) : null,
      clock: s.now,
      confirmation: grant?.confirmation,
      refund: r.refund / 100,
      reference: r.payment,
      method:
        db.order(r.launch)?.source === "Internal"
          ? "Internal mock"
          : "Whop Sandbox · Card",
      date: new Date(details.actual ?? r.updated),
      start: new Date(r.started),
      end: new Date(r.expires),
      active,
    };
  }
  if (!whopEnabled()) return "missing";
  const order = await prisma.checkoutOrder.findFirst({
    where: {
      userId,
      ...(key
        ? { id: key.slice(5), attempts: { some: { provider, environment } } }
        : {
            fulfilledAt: { not: null },
            winner: {
              provider,
              environment,
              status: { in: ["paid", "partial_refund"] },
            },
            subscription: {
              userId,
              status: "ACTIVE",
              expiresAt: { gt: new Date() },
            },
          }),
    },
    orderBy: { fulfilledAt: "desc" },
    select: {
      id: true,
      durationDays: true,
      original: true,
      discount: true,
      currency: true,
      fulfilledAt: true,
      plan: { select: { tier: true } },
      winner: {
        select: {
          events: receiptEvents,
          provider: true,
          environment: true,
          status: true,
          providerId: true,
          confirmedAt: true,
          paid: true,
          refunded: true,
          method: true,
        },
      },
      subscription: {
        select: {
          userId: true,
          startedAt: true,
          expiresAt: true,
          status: true,
        },
      },
      attempts: {
        where: { provider, environment },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, createdAt: true },
      },
    },
  });
  if (!order) return "missing";
  const a = order.winner,
    sub = order.subscription;
  const status = a?.status ?? order.attempts[0]?.status;
  if (
    status === "failed" ||
    status === "refunded" ||
    status === "expired" ||
    status === "cancelled"
  )
    return status;
  if (status === "canceled") return "cancelled";
  if (
    !a &&
    order.attempts[0] &&
    ["pending", "creating"].includes(status ?? "") &&
    +order.attempts[0].createdAt < Date.now() - 86400000
  )
    return "expired";
  if (
    !a ||
    a.provider !== provider ||
    a.environment !== environment ||
    !["paid", "partial_refund"].includes(a.status) ||
    !a.confirmedAt ||
    !a.providerId ||
    !a.paid ||
    !order.fulfilledAt ||
    !sub ||
    sub.userId !== userId ||
    !order.plan.tier
  )
    return "pending";
  const now = Date.now();
  const access = accessWindow(
    await prisma.subscription.findMany({
      where: {
        userId,
        status: { in: ["MANUAL", "ACTIVE"] },
        expiresAt: { gt: new Date(now) },
      },
      select: { startedAt: true, expiresAt: true },
    }),
    now,
  );
  return {
    details: liveDetails({ ...a, order }, access),
    paymentStatus: a.status,
    remaining: access.end ? Math.ceil((access.end - now) / 86400000) : 0,
    totalEnd: access.end ? new Date(access.end) : null,
    key: "live." + order.id,
    test: false,
    tier: order.plan.tier,
    days: order.durationDays,
    amount: Number(a.paid),
    refund: Number(a.refunded ?? 0),
    reference: a.providerId,
    method: (a.method || "Whop").replaceAll("_", " "),
    date: a.confirmedAt,
    start: sub.startedAt,
    end: sub.expiresAt,
    active: sub.status === "ACTIVE",
  };
}

// Display only. Never use this projection in subscription or quota authorization.
export function sandboxDisplay(userId: string, now = Date.now()) {
  const t = entitlement(userId, now);
  if (!t || !configuration()) return null;
  const { current: active, end, next } = t.summary;
  if (!active || !end) return null;
  const name = (tier: string) =>
    tier === "COACH" ? "Inguardy Coach" : "Inguardy Full Path";
  const scheduled = next
    ? { name: name(next.tier), start: new Date(next.started) }
    : undefined;
  return {
    key: "test." + active.launch,
    slug: active.tier + "_" + active.days + "D",
    current: {
      plan: name(active.tier),
      tier: active.tier,
      status: "SANDBOX",
      start: new Date(active.started),
      end: new Date(end),
      periodEnd: new Date(active.expires),
      remainingDays: t.summary.remainingDays,
      renewals: t.summary.renewals.length,
    },
    scheduled,
  };
}

export async function dashboardReceipt(userId: string, key?: string) {
  try {
    const r = await receiptFor(userId, key);
    return typeof r === "object" ? r : null;
  } catch {
    console.error("Dashboard receipt temporarily unavailable");
    return null;
  }
}

export async function gettingStarted(userId: string) {
  const [account, trade, lesson, assessment, subscription] = await Promise.all([
    prisma.tradingAccount.findFirst({
      where: { userId },
      select: { id: true },
    }),
    prisma.trade.findFirst({ where: { userId }, select: { id: true } }),
    prisma.academyProgress.findFirst({
      where: { userId, completedAt: { not: null } },
      select: { lessonId: true },
    }),
    dnaEnabled()
      ? prisma.dnaAttempt.findFirst({
          where: {
            userId,
            kind: "initial_assessment",
            submittedAt: { not: null },
          },
          select: { id: true },
        })
      : null,
    getActiveSubscription(userId),
  ]);
  return {
    account: !!account,
    trade: !!trade,
    lesson: !!lesson,
    assessment: !!assessment,
    access: !!subscription,
  };
}
