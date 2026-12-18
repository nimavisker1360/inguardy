import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addDays, PAID_SUBSCRIPTION_STATUSES } from "@/lib/payment-period";

const paymentDetails = {
  user: { select: { id: true, name: true, email: true } },
  plan: true,
  subscription: { include: { plan: true } },
} as const;

export function lockPaymentUser(tx: Prisma.TransactionClient, userId: string) {
  return tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}

export async function activatePayment(id: string, confirmedTronTxid?: string) {
  return prisma.$transaction(async (tx) => {
    const owner = await tx.payment.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!owner) return { kind: "missing" } as const;

    // Serialize renewals for the same user, including payments on different networks.
    await lockPaymentUser(tx, owner.userId);
    const payment = await tx.payment.findUnique({
      where: { id },
      include: paymentDetails,
    });
    if (!payment) return { kind: "missing" } as const;

    const automatic = payment.tronAddressIndex !== null;
    if (automatic !== Boolean(confirmedTronTxid))
      return { kind: "wrongMethod" } as const;
    if (payment.status === "CONFIRMED" && payment.subscription) {
      return {
        kind: "alreadyConfirmed",
        payment,
        subscription: payment.subscription,
      } as const;
    }
    const allowed = automatic ? ["PENDING"] : ["UNDER_REVIEW", "WAITING_TXID"];
    if (!allowed.includes(payment.status))
      return { kind: "invalidStatus" } as const;

    const durationDays =
      payment.quotedDurationDays ?? payment.plan.durationDays;
    if (!Number.isInteger(durationDays) || durationDays <= 0)
      return { kind: "invalidDuration" } as const;

    const now = new Date();
    const changed = await tx.payment.updateMany({
      where: { id, status: payment.status },
      data: {
        status: "CONFIRMED",
        confirmedAt: now,
        rejectedAt: null,
        rejectionReason: null,
        nextVerificationAt: null,
        tronVerifiedTxid: confirmedTronTxid,
      },
    });
    if (!changed.count) return { kind: "invalidStatus" } as const;

    const subscription = await grantPaidPeriod(
      tx,
      payment,
      durationDays,
      now,
      id,
    );
    const updated = await tx.payment.findUniqueOrThrow({
      where: { id },
      include: paymentDetails,
    });
    return { kind: "confirmed", payment: updated, subscription } as const;
  });
}

// Both providers call this inside their fulfillment transaction, after locking the user.
export async function grantPaidPeriod(
  tx: Prisma.TransactionClient,
  payment: { userId: string; planId: string },
  durationDays: number,
  now: Date,
  legacyPaymentId?: string,
) {
  if (!Number.isInteger(durationDays) || durationDays <= 0)
    throw new Error("Invalid period");
  const existing = await tx.subscription.findFirst({
    where: {
      userId: payment.userId,
      status: { in: [...PAID_SUBSCRIPTION_STATUSES] },
      expiresAt: { gt: now },
    },
    orderBy: { expiresAt: "desc" },
  });
  const startsAt = existing?.expiresAt ?? now;

  await tx.subscription.updateMany({
    where: {
      userId: payment.userId,
      status: { in: ["TRIAL", "FREE"] },
      expiresAt: { gt: now },
    },
    data: { status: "CANCELED", canceledAt: now },
  });
  return tx.subscription.create({
    data: {
      userId: payment.userId,
      planId: payment.planId,
      paymentId: legacyPaymentId,
      status: "ACTIVE",
      startedAt: startsAt,
      expiresAt: addDays(startsAt, durationDays),
    },
    include: { plan: true, payment: true },
  });
}
