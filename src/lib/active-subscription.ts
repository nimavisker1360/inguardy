import type {Prisma} from "@prisma/client"
import prisma from "@/lib/prisma";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";

import { entitlement } from "@/server/payments/whop-sandbox/personal";

// Project only the active, verified term. Never persist this object in Subscription.
export async function getActiveSubscription(userId: string, db:Prisma.TransactionClient=prisma) {
  const sandbox = entitlement(userId);
  if (sandbox) {
    const { term, slug } = sandbox;
    if (!term || !slug) return null;
    const plan = await db.plan.findUnique({ where: { slug } });
    if (
      !plan ||
      plan.tier !== term.tier ||
      plan.durationDays !== term.days ||
      plan.isTrial ||
      plan.isFree
    )
      return null;
    const startedAt = new Date(term.started);
    return {
      id: "sandbox." + term.launch,
      userId,
      plan,
      planId: plan.id,
      status: "ACTIVE" as const,
      startedAt,
      expiresAt: new Date(sandbox.summary.end ?? term.expires),
      createdAt: startedAt,
      updatedAt: startedAt,
      canceledAt: null,
      paymentId: null,
      aiTrialUsedAt: null,
    };
  }
  return db.subscription.findFirst({
    where: { userId, ...activeSubscriptionWhere() },
    include: { plan: true },
    orderBy: [{ plan: { isTrial: "asc" } }, { expiresAt: "desc" }],
  });
}
