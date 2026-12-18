import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "@/lib/prisma";
import { sendTransactionalEmail } from "@/lib/mail-core";
import { grantPaidPeriod, lockPaymentUser } from "../activate-payment";
import { lookup, type Payload } from "./client";
import { configuration, provider, PaymentError, type Config } from "./config";
import { evidence, verify, reason } from "./verification";

const minute = 60000;
async function commit(id: string, lease: Date, c: Config, p: Payload) {
  await prisma.$transaction(async (tx) => {
    const { order } = await tx.checkoutAttempt.findUniqueOrThrow({
      where: { id },
      select: { order: { select: { userId: true } } },
    });
    await lockPaymentUser(tx, order.userId);
    await tx.$queryRaw`SELECT id FROM "CheckoutAttempt" WHERE id=${id} FOR UPDATE`;
    const a = await tx.checkoutAttempt.findUniqueOrThrow({
      where: { id },
      include: { order: { include: { plan: true } } },
    });
    if (a.leaseUntil?.getTime() !== lease.getTime()) return;
    const now = new Date();
    const o = a.order;
    const { status, values, review: problem } = verify(a, p, c, now);
    const review =
      problem ||
      (o.plan.isFree ||
      o.plan.isTrial ||
      o.durationDays <= 0 ||
      o.userId !== order.userId
        ? "invalid_plan"
        : null);
    const won = o.fulfilledBy === id;
    const stale =
      (won && status !== "refunded" && status !== "finished") ||
      (a.status === "refunded" && status !== "refunded") ||
      (["expired", "failed"].includes(a.status) && status === "waiting") ||
      (a.detectedAt && status === "waiting");
    const valid = !review && !stale;
    const activate = valid && status === "finished" && !o.fulfilledBy;
    const state = stale
      ? a.status
      : status === "refunded"
        ? "refunded"
        : review
          ? "review"
          : status;
    const terminal = [
      "failed",
      "expired",
      "finished",
      "refunded",
      "review",
    ].includes(state);
    const age = now.getTime() - a.createdAt.getTime();
    const stuck = !terminal && age > 48 * 60 * minute;
    const next =
      terminal && age > 7 * 24 * 60 * minute
        ? null
        : new Date(
            Date.now() +
              (terminal || stuck
                ? 60 * minute
                : age > 30 * minute
                  ? 3 * minute
                  : 30000),
          );
    const changed =
      a.status !== state ||
      a.providerStatus !== values.providerStatus ||
      a.review !== review ||
      (!a.paid?.eq(values.paid ?? 0) && !!values.paid);
    await tx.checkoutAttempt.update({
      where: { id },
      data: {
        ...(!stale ? evidence(p) : {}),
        ...(valid ? values : {}),
        ...(!stale &&
        !valid &&
        p.order_id === a.orderId + "_" + id &&
        values.paid
          ? { paid: values.paid }
          : {}),
        status: state,
        review: stale ? a.review : stuck ? "stuck" : review,
        failure: state === "failed" ? "failed" : null,
        confirmedAt:
          a.confirmedAt ??
          (valid && ["confirmed", "sending", "finished"].includes(status)
            ? now
            : null),
        failures: 0,
        leaseUntil: null,
        nextCheck: a.nextCheck && a.nextCheck < lease ? a.nextCheck : next,
        events:
          changed || activate
            ? {
                create: {
                  kind: activate
                    ? "fulfilled"
                    : stale
                      ? "stale"
                      : review
                        ? "review"
                        : "verified",
                  detail: [
                    status,
                    review,
                    values.paid?.toFixed(),
                    values.txHash,
                  ]
                    .filter(Boolean)
                    .join(" "),
                },
              }
            : undefined,
      },
    });
    if (!activate) return;
    const sub = await grantPaidPeriod(tx, o, o.durationDays, now);
    const receipt = await tx.checkoutOrder.updateMany({
      where: { id: o.id, fulfilledBy: null },
      data: {
        fulfilledBy: id,
        fulfilledAt: now,
        subscriptionId: sub.id,
        noticeStatus: "pending",
      },
    });
    if (receipt.count !== 1) throw new Error("Order already fulfilled");
  });
}
export async function recheck(id: string, force = false) {
  const c = configuration();
  if (!c) throw new PaymentError("disabled", 503);
  const now = new Date(),
    lease = new Date(Date.now() + 60000);
  const claim = await prisma.checkoutAttempt.updateMany({
    where: {
      id,
      provider,
      environment: c.environment,
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      ...(!force ? { nextCheck: { lte: now } } : {}),
    },
    data: { leaseUntil: lease, nextCheck: lease },
  });
  if (!claim.count) return false;
  const a = await prisma.checkoutAttempt.findUniqueOrThrow({ where: { id } });
  try {
    if (
      !a.providerId ||
      (a.status === "creating" && Date.now() - a.createdAt.getTime() < 60000)
    )
      throw new PaymentError("awaiting_id");
    const p = await lookup(c, a.providerId);
    await commit(id, lease, c, p);
    return true;
  } catch (error) {
    const failures = a.failures + 1;
    const failure = error instanceof PaymentError ? reason(error) : "retry";
    const invalid = [
      "invalid_amount",
      "invalid_id",
      "invalid_response",
    ].includes(failure);
    const review = invalid || failures >= 6;
    await prisma.checkoutAttempt.updateMany({
      where: { id, leaseUntil: lease },
      data: {
        leaseUntil: null,
        failures,
        failure,
        status:
          a.status === "creating" && !a.providerId ? "uncertain" : undefined,
        review: review ? (a.review ?? failure) : undefined,
        nextCheck: new Date(
          Date.now() + Math.min(3600, 15 * 2 ** Math.min(8, failures)) * 1000,
        ),
      },
    });
    if (review && failures <= 6)
      await prisma.checkoutEvent.create({
        data: { attemptId: id, kind: "check_failed", detail: failure },
      });
    return false;
  }
}

// Claim once after commit. SMTP has no idempotency key. Ambiguous sends require review.
export async function notices(send = sendTransactionalEmail) {
  const c = configuration();
  if (!c) return;
  const pending = await prisma.checkoutOrder.findMany({
    where: {
      noticeStatus: "pending",
      winner: { provider, environment: c.environment },
    },
    take: 10,
    include: { user: { select: { email: true } }, subscription: true },
  });
  for (const o of pending) {
    if (
      !(
        await prisma.checkoutOrder.updateMany({
          where: { id: o.id, noticeStatus: "pending" },
          data: { noticeStatus: "sending" },
        })
      ).count
    )
      continue;
    let result = "sent";
    const text =
      "Inguardy · " +
      o.id +
      " · " +
      o.total.toFixed(2) +
      " USD · " +
      o.durationDays +
      " days / روز · " +
      o.subscription?.expiresAt.toISOString();
    try {
      await send({
        to: o.user.email,
        subject: "Inguardy | Payment receipt · رسید پرداخت",
        text,
        html: "<p>" + text + "</p>",
      });
    } catch {
      result = "delivery_review";
    }
    await prisma.checkoutOrder.update({
      where: { id: o.id },
      data: { noticeStatus: result },
    });
    await prisma.checkoutEvent.create({
      data: { attemptId: o.fulfilledBy, kind: result },
    });
  }
}
export async function batch(send = sendTransactionalEmail) {
  const c = configuration();
  if (!c) return;
  const due = await prisma.checkoutAttempt.findMany({
    where: {
      environment: c.environment,
      provider,
      nextCheck: { lte: new Date() },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
    },
    select: { id: true },
    orderBy: { nextCheck: "asc" },
    take: 15,
  });
  for (const row of due) {
    await recheck(row.id);
    await sleep(400);
  }
  await notices(send);
}
