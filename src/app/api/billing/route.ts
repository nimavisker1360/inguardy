import {
  liveDetails,
  receiptEvents,
  accessWindow,
} from "@/server/payments/receipt-details";
import { quoteCredit, upgradeEnabled } from "@/server/payments/whop/upgrade";
import prisma from "@/lib/prisma";
import { day, whopEnabled } from "@/lib/billing";
import { getActiveSubscription } from "@/lib/active-subscription";
import { entitlement } from "@/server/payments/whop-sandbox/personal";
import { database } from "@/server/payments/whop-sandbox/store";
import { sandboxDisplay } from "@/server/payments/dashboard-receipt";
import { planGuide, memberSummary } from "@/server/plan-guide";
import { offerRows, offers } from "@/server/payments/whop/catalog";
import { authorize, respond } from "@/server/payments/nowpayments/http";

export async function GET(req: Request) {
  return respond(async () => {
    if (!whopEnabled()) return { enabled: false };
    const account = new URL(req.url).searchParams.has("account");
    const userId = account ? await authorize(req, "billing", 50) : null;
    const rows = await offerRows();
    const [plans, guide] = await Promise.all([offers(rows), planGuide(rows)]);
    for (const plan of plans) {
      if (
        (guide.protectedFull && plan.tier === "COACH") ||
        (!guide.upgrade &&
          guide.activeTier === "COACH" &&
          plan.tier === "FULL_PATH" &&
          !userId)
      )
        plan.enabled = false;
    }
    const catalog = {
      enabled: true,
      plans,
      videos: guide.technical.videos,
      guide,
    };
    if (!userId) return catalog;
    const test = entitlement(userId);
    if (test) {
      const db = database(),
        info = sandboxDisplay(userId),
        terms = db.personalTerms(test.owner, test.now);
      const history = db.timeline(test.owner);
      const previous = history.find((r) => r.expires && r.expires <= test.now);
      for (const p of plans) {
        const { credit, replaces } = db.upgrade(test.owner, p.tier, test.now);
        p.methods = ["card"];
        if (replaces.length) {
          p.credit = credit / 100;
          p.difference = Math.max(0, Math.round(p.price * 100 - credit) / 100);
        }
        p.expires = new Date(
          Math.max(
            test.now,
            ...terms
              .filter((t) => !replaces.includes(t.launch))
              .map((t) => t.expires),
          ) +
            p.durationDays * day,
        ).toISOString();
      }
      return {
        ...catalog,
        member: info?.current ? await subscriptionDetails(userId) : null,
        serverTime: new Date(test.now),
        access: test.summary,
        current: info?.current ?? null,
        scheduled: info?.scheduled ?? null,
        expired: !info && previous?.expires ? new Date(previous.expires) : null,
        notices: [],
        receipts: history.map((r) => ({
          id: r.launch,
          provider: r.source,
          status: r.status,
          amount: r.details.total,
          details: r.details,
          currency: "USD",
          name:
            (r.tier === "COACH" ? "Inguardy Coach" : "Inguardy Full Path") +
            " · " +
            r.days +
            "d",
          date: new Date(r.details.actual ?? r.created),
        })),
      };
    }
    const now = new Date();
    const [current, grants, attempts, history, notices, previous] =
      await Promise.all([
        getActiveSubscription(userId),
        prisma.subscription.findMany({
          where: {
            userId,
            status: { in: ["ACTIVE", "MANUAL"] },
            expiresAt: { gt: now },
          },
          include: { plan: true, checkoutOrder: { include: { winner: true } } },
          orderBy: { startedAt: "asc" },
        }),
        prisma.checkoutAttempt.findMany({
          where: { order: { userId } },
          include: {
            events: receiptEvents,
            order: { include: { subscription: true } },
          },
          orderBy: { createdAt: "desc" },
        }),
        prisma.payment.findMany({
          where: { userId },
          include: { plan: true },
          orderBy: { createdAt: "desc" },
        }),
        prisma.billingNotice.findMany({
          where: { userId, dueAt: { lte: now }, mail: { not: "suppressed" } },
          orderBy: { dueAt: "desc" },
          take: 12,
          select: { id: true, kind: true, dueAt: true },
        }),
        prisma.subscription.findFirst({
          where: { userId, expiresAt: { lte: now } },
          orderBy: { expiresAt: "desc" },
          select: { expiresAt: true },
        }),
      ]);
    const coaches = grants.filter((g) => g.plan.tier === "COACH");
    const quote = quoteCredit(grants, +now);
    const credit = (quote?.credit ?? 0) / 100;
    const last = grants.at(-1);
    // A null tier is an existing entitlement, not a shared tier for all legacy plans.
    let end = current?.expiresAt;
    let scheduled;
    let renewals = 0;
    for (const grant of grants) {
      if (!current || grant.id === current.id || grant.startedAt <= now)
        continue;
      const continues = current.plan.tier
        ? grant.plan.tier === current.plan.tier
        : grant.planId === current.planId;
      if (!continues || !end || +grant.startedAt !== +end) {
        scheduled = { name: grant.plan.name, start: grant.startedAt };
        break;
      }
      end = grant.expiresAt;
      renewals++;
    }
    for (const offer of plans) {
      const upgrade = coaches.length && offer.tier === "FULL_PATH";
      offer.expires = new Date(
        (upgrade ? +now : last ? +last.expiresAt : +now) +
          offer.durationDays * day,
      ).toISOString();
      if (upgrade) {
        offer.credit = credit;
        offer.difference =
          Math.max(0, Math.round(offer.price * 100) - (quote?.credit ?? 0)) /
          100;
        offer.enabled =
          offer.enabled && upgradeEnabled() && !!quote && offer.difference > 0;
      }
    }
    const access = accessWindow(grants, +now);
    const receipts = [
      ...attempts.map((a) => ({
        id: a.orderId,
        provider: a.provider,
        status:
          a.provider === "whop" &&
          ["creating", "pending"].includes(a.status) &&
          +a.createdAt < +now - day
            ? "expired"
            : a.status,
        details: a.provider === "whop" ? liveDetails(a, access) : undefined,
        amount:
          a.provider === "whop"
            ? a.paid === null
              ? null
              : Number(a.paid)
            : Number(a.order.total),
        currency: a.order.currency,
        name: a.order.planName,
        date: a.confirmedAt ?? a.createdAt,
        expires: a.order.subscription?.expiresAt,
      })),
      ...history.map((h) => ({
        id: h.id,
        provider: h.network,
        status: h.status,
        amount: Number(h.amount),
        currency: h.currency,
        name: h.plan.name,
        date: h.createdAt,
        expires: null,
      })),
    ].sort((a, b) => +b.date - +a.date);

    return {
      ...catalog,
      member: current ? await subscriptionDetails(userId, current) : null,
      notices,
      receipts,
      serverTime: now,
      expired: !current && previous?.expiresAt,
      current: current && {
        plan: current.plan.name,
        tier: current.plan.tier,
        status: current.status,
        start: current.startedAt,
        periodEnd: current.expiresAt,
        renewals,
        remainingDays: Math.max(
          0,
          Math.ceil((+(end ?? current.expiresAt) - +now) / day),
        ),
        end,
      },
      scheduled: scheduled ?? null,
    };
  });
}

async function subscriptionDetails(
  userId: string,
  sub?: Awaited<ReturnType<typeof getActiveSubscription>>,
) {
  try {
    const current = sub ?? (await getActiveSubscription(userId));
    return current ? await memberSummary(userId, current) : null;
  } catch {
    // A temporary reporting failure must not block receipts or renewals.
    console.error("Subscription usage unavailable");
    return null;
  }
}
