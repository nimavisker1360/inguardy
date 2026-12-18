import { Prisma } from "@prisma/client";
import {
  liveDetails,
  storedInfo,
  receiptEvents,
  accessWindow,
} from "@/server/payments/receipt-details";
import prisma from "@/lib/prisma";
import { authorize, respond } from "@/server/payments/nowpayments/http";
import {
  refreshPayments,
  reconcile,
  cancelFlag,
} from "@/server/payments/whop/events";
import { day } from "@/lib/billing";
import { PaymentError } from "@/server/payments/nowpayments/config";
const cell = (x: unknown) => {
  const v = x instanceof Date ? x.toISOString() : String(x ?? "");
  return (
    '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"'
  );
};
export function GET(req: Request) {
  return respond(async () => {
    await authorize(req, "billingReport", 100, true);
    const q = new URL(req.url).searchParams,
      term = q.get("q")?.trim().slice(0, 120),
      status = q.get("status"),
      slug = q.get("plan"),
      csv = q.has("csv"),
      page = Math.min(
        100000,
        Math.max(0, Math.floor(Number(q.get("page")) || 0)),
      );
    const from = q.get("from"),
      to = q.get("to");
    if (
      [from, to].some(
        (d) =>
          d &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(d) ||
            !Number.isFinite(Date.parse(d)) ||
            new Date(d).toISOString().slice(0, 10) !== d),
      ) ||
      (from && to && from > to)
    )
      throw new PaymentError("invalid_dates", 400);
    const filter: Prisma.CheckoutAttemptWhereInput = {
      provider: "whop",
      environment: "production",
      order: { plan: { slug: slug || undefined } },
      createdAt: {
        gte: from ? new Date(from) : undefined,
        lt: to ? new Date(Date.parse(to) + day) : undefined,
      },
    };
    const staleAt = new Date(Date.now() - day);
    if (status === "dispute") filter.dispute = { not: null };
    else if (status === "review") filter.review = { not: null };
    else if (status === "pending")
      filter.AND = [
        {
          status: { in: ["creating", "pending"] },
          createdAt: { gte: staleAt },
        },
      ];
    else if (status === "expired")
      filter.AND = [
        {
          OR: [
            { status: "expired" },
            {
              status: { in: ["creating", "pending"] },
              createdAt: { lt: staleAt },
            },
          ],
        },
      ];
    else if (status) filter.status = status;
    if (term) {
      const contains = { contains: term, mode: "insensitive" as const };
      filter.OR = [
        { orderId: contains },
        { providerId: contains },
        { whopReceiptId: contains },
        { invoiceId: contains },
        { accountEmail: contains },
        { whopEmail: contains },
        { order: { user: { email: contains } } },
        { order: { user: { name: contains } } },
      ];
    }
    const now = new Date();
    const [attempts, total, all, subs, legacy, prior, events, plans] =
      await Promise.all([
        prisma.checkoutAttempt.findMany({
          where: filter,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: csv ? undefined : 20,
          skip: csv ? 0 : page * 20,
          include: {
            order: {
              include: {
                plan: true,
                subscription: true,
                user: { select: { email: true, name: true } },
              },
            },
            events: {
              orderBy: { createdAt: "desc" },
              select: {
                detail: true,
                kind: true,
                createdAt: true,
                retries: true,
                processedAt: true,
                fingerprint: true,
              },
            },
          },
        }),
        prisma.checkoutAttempt.count({ where: filter }),
        prisma.checkoutAttempt.findMany({
          where: filter,
          select: {
            events: receiptEvents,
            createdAt: true,
            paid: true,
            net: true,
            refunded: true,
            confirmedAt: true,
            status: true,
            dispute: true,
            method: true,
            order: { select: { plan: { select: { slug: true } } } },
          },
        }),
        prisma.subscription.findMany({
          where: {
            status: { in: ["ACTIVE", "MANUAL", "EXPIRED"] },
            plan: { isTrial: false, isFree: false },
          },
          select: {
            userId: true,
            startedAt: true,
            expiresAt: true,
            status: true,
            plan: { select: { tier: true } },
          },
        }),
        prisma.payment.findMany({
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            network: true,
            createdAt: true,
            status: true,
            user: { select: { email: true } },
            amount: true,
            currency: true,
          },
        }),
        prisma.checkoutAttempt.findMany({
          where: { provider: { not: "whop" } },
          select: {
            orderId: true,
            status: true,
            provider: true,
            createdAt: true,
            order: {
              select: {
                total: true,
                currency: true,
                user: { select: { email: true } },
              },
            },
          },
        }),
        prisma.checkoutEvent.findMany({
          where: { fingerprint: { startsWith: "whop:" } },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            kind: true,
            fingerprint: true,
            retries: true,
            processedAt: true,
            createdAt: true,
            attemptId: true,
            detail: true,
          },
        }),
        prisma.plan.findMany({
          where: { tier: { not: null } },
          select: { slug: true },
        }),
      ]);
    const rows = attempts.map((a) => ({
      details: liveDetails(
        a,
        accessWindow(
          subs.filter(
            (s) => s.userId === a.order.userId && s.status !== "EXPIRED",
          ),
          +now,
        ),
      ),
      order: a.orderId,
      userId: a.order.userId,
      providerStatus: a.providerStatus,
      user: a.order.user.name,
      email: a.accountEmail ?? a.order.user.email,
      currentEmail: a.order.user.email,
      whopEmail: a.whopEmail,
      payment: a.providerId ?? a.whopReceiptId,
      checkout: a.invoiceId,
      created: a.createdAt,
      confirmed: a.confirmedAt,
      product: a.whopProduct,
      plan: a.order.plan.slug,
      variant: a.whopVariant,
      amount: Number(a.paid ?? a.order.total),
      currency: a.order.currency,
      method: a.method,
      status:
        ["creating", "pending"].includes(a.status) && a.createdAt < staleAt
          ? "expired"
          : a.status,
      purchased: a.confirmedAt ?? a.createdAt,
      expires: a.order.subscription?.expiresAt,
      provider: a.provider,
      refund: Number(a.refunded ?? 0),
      dispute: a.dispute,
      review: a.review,
      checked: a.checkedAt,
      deliveries: a.events
        .filter((e) => e.fingerprint?.startsWith("whop:"))
        .map((e) => ({ ...e, detail: undefined })),
    }));
    if (csv) {
      const keys = Object.keys(rows[0] ?? {}).filter(
        (k) => k !== "deliveries" && k !== "details",
      );
      return new Response(
        [
          [
            ...keys,
            "original",
            "discount",
            "credit",
            "subtotal",
            "tax",
            "totalPaid",
            "refundable",
            "localAmount",
            "localCurrency",
          ].join(","),
          ...rows.map((row) =>
            [
              ...keys.map((k) => row[k as keyof typeof row]),
              row.details.original,
              row.details.discount,
              row.details.credit,
              row.details.subtotal,
              row.details.tax,
              row.details.total,
              row.details.refundable,
              row.details.local?.amount,
              row.details.local?.currency,
            ]
              .map(cell)
              .join(","),
          ),
        ].join("\r\n"),
        {
          headers: {
            "content-type": "text/csv;charset=utf-8",
            "content-disposition": "attachment; filename=whop.csv",
            "cache-control": "private,no-store",
          },
        },
      );
    }
    const paid = all.filter((a) => a.confirmedAt);
    const sum = (k: "net" | "paid" | "refunded") =>
      paid.reduce((n, a) => n + Math.round(Number(a[k] ?? 0) * 100), 0) / 100;
    const active = subs.filter(
      (s) => s.status !== "EXPIRED" && s.startedAt <= now && s.expiresAt > now,
    );
    const users = (list: typeof subs) => new Set(list.map((s) => s.userId));
    const last = new Map<string, number>();
    for (const s of subs)
      last.set(s.userId, Math.max(last.get(s.userId) ?? 0, +s.expiresAt));
    const taxes = paid.map((a) => storedInfo(a)?.tax ?? null);
    const knownFees =
      paid.length > 0 &&
      paid.every(
        (a) =>
          a.net !== null &&
          a.paid !== null &&
          Number(a.net) <= Number(a.paid) &&
          !a.dispute &&
          !Number(a.refunded),
      );
    const totals = {
      tax:
        taxes.length && taxes.every((t) => t !== null)
          ? taxes.reduce((n, t) => n + Math.round(t * 100), 0) / 100
          : null,
      fees: knownFees
        ? Math.round((sum("paid") - sum("net")) * 100) / 100
        : null,
      gross: sum("paid"),
      revenue: Math.round((sum("paid") - sum("refunded")) * 100) / 100,
      net:
        paid.length &&
        paid.every((p) => p.net !== null && !Number(p.refunded) && !p.dispute)
          ? sum("net")
          : null,
      active: users(active).size,
      expired: [...last.values()].filter((end) => end <= +now).length,
      coach: users(active.filter((s) => s.plan.tier === "COACH")).size,
      fullPath: users(active.filter((s) => s.plan.tier === "FULL_PATH")).size,
      successful: paid.length,
      paid: all.filter((a) => a.status === "paid").length,
      pending: all.filter(
        (x) =>
          x.createdAt >= staleAt && ["creating", "pending"].includes(x.status),
      ).length,
      failed: all.filter((x) => x.status === "failed").length,
      refunds: paid.filter((x) => Number(x.refunded) > 0).length,
      refunded: sum("refunded"),
      disputes: all.filter((x) => x.dispute).length,
      expiring7d: [...last.values()].filter(
        (end) => end > +now && end <= +now + 7 * day,
      ).length,
      scheduled: subs.filter((s) => s.startedAt > now && s.status === "ACTIVE")
        .length,
    };
    const group = (key: (x: (typeof paid)[number]) => string) => {
      const map = new Map<string, number>();
      for (const a of paid) {
        const k = key(a);
        map.set(k, (map.get(k) ?? 0) + Math.round(Number(a.paid) * 100));
      }
      return [...map].map(([k, n]) => [k, n / 100]);
    };
    return {
      plans: plans.map((x) => x.slug),
      totals,
      total,
      rows,
      events: events.map(({ detail, ...event }) => ({
        ...event,
        cancelAtPeriodEnd: cancelFlag(event.kind, detail),
      })),
      breakdown: [
        group((a) => a.order.plan.slug),
        group((a) => a.confirmedAt!.toISOString().slice(0, 10)),
        group((a) => a.method ?? "—"),
      ],
      history: [
        ...legacy.map((x) => ({
          id: x.id,
          provider: x.network,
          status: x.status,
          date: x.createdAt,
          email: x.user.email,
          amount: x.amount,
          currency: x.currency,
        })),
        ...prior.map((a) => ({
          id: a.orderId,
          provider: a.provider,
          status: a.status,
          date: a.createdAt,
          email: a.order.user.email,
          amount: a.order.total,
          currency: a.order.currency,
        })),
      ],
    };
  });
}
export function POST(req: Request) {
  return respond(async () => {
    await authorize(req, "billingRecheck", 3, true);
    await reconcile();
    await refreshPayments();
    return { ok: true };
  });
}
