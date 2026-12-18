import { infoKind, paymentMetadata } from "../receipt-details";
import type { Whop } from "@whop/sdk";
import type { Prisma, CheckoutOrder, CheckoutAttempt } from "@prisma/client";
import prisma from "@/lib/prisma";

import { account, provider, environment } from "./catalog";
import { lockPaymentUser } from "../activate-payment";

type Tx = Prisma.TransactionClient;
import { nextPeriod, refundCursor, usdCents as cents } from "../whop-core";
import { consume, decodeQuote, quoteKind } from "./upgrade";
export { cents };
export function amounts(p: Whop.Payment, order: CheckoutOrder, credit = 0) {
  // Presentment includes local FX. Reconcile in the seller's currency against the immutable quote.
  const base = cents(p.subtotal),
    total = cents(p.total),
    tax = p.tax_amount ? cents(p.tax_amount) : 0,
    refunded = p.refunded_amount ? cents(p.refunded_amount) : 0;
  if (
    p.currency !== "usd" ||
    base !== Math.round(Number(order.original) * 100) - credit ||
    !total ||
    tax === null ||
    refunded === null ||
    refunded > total
  )
    return null;
  const price = total - (p.tax_behavior === "exclusive" ? tax : 0);
  if (price <= 0 || price > base || (price < base && !p.promo_code_id))
    return null;
  if (
    p.line_items?.length &&
    (p.line_items.length !== 1 ||
      p.line_items[0].quantity !== 1 ||
      p.line_items[0].variant_id !== p.variant_id ||
      p.line_items[0].product_id !== p.product_id)
  )
    return null;
  return {
    total: total / 100,
    discount: (base - price) / 100,
    refunded: refunded / 100,
    net:
      p.amount_after_fees && cents(p.amount_after_fees) !== null
        ? Number(p.amount_after_fees.amount)
        : null,
  };
}
async function notice(
  tx: Tx,
  o: CheckoutOrder,
  kind: string,
  suffix = "",
  dueAt = new Date(),
) {
  await tx.billingNotice.createMany({
    data: [{ id: o.id + ":" + kind + suffix, userId: o.userId, kind, dueAt }],
    skipDuplicates: true,
  });
}
async function refund(tx: Tx, o: CheckoutOrder) {
  if (!o.subscriptionId) return;
  const sub = await tx.subscription.findUniqueOrThrow({
    where: { id: o.subscriptionId },
  });
  if (sub.status !== "ACTIVE") return;
  const now = new Date();
  await tx.billingNotice.updateMany({
    where: {
      id: { startsWith: o.id + ":" },
      kind: { in: ["activated", "upgraded", "renewed"] },
      mail: "queued",
    },
    data: { mail: "suppressed" },
  });
  await tx.subscription.update({
    where: { id: sub.id },
    data: { status: "CANCELED", canceledAt: now },
  });
  // Move only contiguous, unstarted grants forward. Never remove another purchase's time.
  let cursor = refundCursor(+now, +sub.startedAt),
    before = +sub.expiresAt;
  if (cursor >= before) return;
  const future = await tx.subscription.findMany({
    where: {
      userId: o.userId,
      status: "ACTIVE",
      startedAt: { gte: sub.expiresAt },
      checkoutOrder: { is: { winner: { is: { provider } } } },
    },
    orderBy: { startedAt: "asc" },
  });
  for (const s of future) {
    if (+s.startedAt !== before) break;
    const end = cursor + (+s.expiresAt - +s.startedAt);
    await tx.subscription.update({
      where: { id: s.id },
      data: { startedAt: new Date(cursor), expiresAt: new Date(end) },
    });
    cursor = end;
    before = +s.expiresAt;
  }
}
export function matches(p: Whop.Payment, a: CheckoutAttempt) {
  return (
    p.account_id === account &&
    p.product_id === a.whopProduct &&
    p.variant_id === a.whopVariant &&
    !!a.invoiceId &&
    p.checkout_configuration_id === a.invoiceId &&
    p.metadata?.inguardy_order === a.orderId &&
    p.metadata?.inguardy_attempt === a.id
  );
}
export async function settle(p: Whop.Payment, kind: string, dispute?: string) {
  const attemptId = p.metadata?.inguardy_attempt;
  if (typeof attemptId !== "string" || !p.id.startsWith("pay_")) return null;
  return prisma.$transaction(async (tx) => {
    const owner = await tx.checkoutAttempt.findFirst({
      where: { id: attemptId, provider, environment },
      select: { order: { select: { userId: true } } },
    });
    if (!owner) return null;
    await lockPaymentUser(tx, owner.order.userId);
    const a = await tx.checkoutAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: { order: true },
    });
    if (!a.invoiceId && a.status === "creating")
      throw Error("Configuration not persisted yet");
    if (!matches(p, a)) return null;
    const o = a.order;
    const save = async (data: Prisma.CheckoutAttemptUpdateInput) => {
      await tx.checkoutAttempt.update({
        where: { id: a.id },
        data: { checkedAt: new Date(), ...data },
      });
      return a.id;
    };
    if (a.providerId && a.providerId !== p.id) {
      if (p.status === "paid")
        return save({ review: "Additional payment requires review" });
      return a.id;
    }
    // Only trust a receipt matched above. A later retry can win with a different payer.
    const email = p.customer_email?.trim();
    const receipt = {
      whopReceiptId: p.id,
      whopEmail:
        email && email.length <= 320 && /^[^\s@]+@[^\s@]+$/.test(email)
          ? email
          : a.whopReceiptId === p.id
            ? a.whopEmail
            : null,
    };
    if (p.status !== "paid") {
      if (o.fulfilledAt || a.status === "refunded") return a.id;
      const failed =
        ["void", "uncollectible"].includes(p.status) ||
        kind === "payment.failed" ||
        kind === "payment.canceled";
      if (failed) await notice(tx, o, "failed");
      return save({
        ...receipt,
        method: p.payment_method_type ?? null,
        status: failed
          ? "failed"
          : a.status === "failed"
            ? "failed"
            : "pending",
        providerStatus: p.status,
      });
    }
    const saved = await tx.checkoutEvent.findUnique({
      where: { fingerprint: "upgrade-quote:" + a.id },
    });
    const upgrade = saved ? decodeQuote(saved.detail) : null;
    if (
      saved &&
      (!upgrade ||
        saved.attemptId !== a.id ||
        saved.kind !== quoteKind ||
        p.promo_code_id ||
        !a.expected?.eq(o.total))
    )
      return save({ ...receipt, review: "Invalid upgrade quote" });
    const values = amounts(p, o, upgrade?.credit);
    const paidAt = new Date(p.paid_at ?? "");
    if (
      !values ||
      !Number.isFinite(+paidAt) ||
      +paidAt > Date.now() + 300000 ||
      +paidAt < +o.createdAt - 300000
    )
      return save({
        ...receipt,
        review: "Check currency, amount or timestamp",
      });
    const { total, refunded, net, discount } = values;
    if (a.status === "refunded" || refunded < Number(a.refunded ?? 0))
      return !a.whopEmail && receipt.whopEmail ? save(receipt) : a.id;
    // Keep the verified receipt with the attempt, in the same settlement transaction.
    const info = paymentMetadata(p);
    if (info)
      await tx.checkoutEvent.createMany({
        data: [
          {
            attemptId: a.id,
            kind: infoKind,
            fingerprint: "amounts:" + a.id,
            detail: JSON.stringify(info),
            processedAt: new Date(),
          },
        ],
        skipDuplicates: true,
      });
    const full = refunded === total;
    const resolved = ["won", "lost", "prevented"].includes(a.dispute ?? "");
    const fields = {
      ...receipt,
      paid: total,
      net,
      refunded,
      providerId: p.id,
      method: p.payment_method_type,
      providerStatus: p.status,
      confirmedAt: paidAt,
      dispute: resolved
        ? a.dispute
        : (dispute ?? a.dispute ?? (p.dispute_created_at ? "review" : null)),
      review: dispute || p.dispute_created_at ? "Dispute review" : a.review,
      status: full ? "refunded" : refunded ? "partial_refund" : "paid",
    };
    if (refunded > Number(a.refunded ?? 0))
      await notice(tx, o, full ? "refunded" : "partial_refund", ":" + refunded);
    if (full) {
      await refund(tx, o);
      return save(fields);
    }
    if (!o.fulfilledAt) {
      if (
        upgrade &&
        (fields.dispute ||
          discount ||
          !(await consume(tx, a, o, upgrade, paidAt)))
      )
        return save({
          ...fields,
          status: "review",
          review:
            "Upgrade credit changed or expired. Check refund before granting access.",
        });
      const last = await tx.subscription.findFirst({
        where: {
          userId: o.userId,
          status: { in: ["ACTIVE", "MANUAL"] },
          expiresAt: { gt: paidAt },
        },
        orderBy: { expiresAt: "desc" },
        include: { plan: true },
      });
      const { start, end } = nextPeriod(
        +paidAt,
        last ? +last.expiresAt : null,
        o.durationDays,
      );
      const period = await tx.subscription.create({
        data: {
          userId: o.userId,
          planId: o.planId,
          status: "ACTIVE",
          startedAt: new Date(start),
          expiresAt: new Date(end),
        },
        include: { plan: true },
      });
      await tx.checkoutOrder.update({
        where: { id: o.id },
        data: {
          fulfilledBy: a.id,
          fulfilledAt: paidAt,
          discount: Math.round(discount*100+(upgrade?.credit??0))/100,
          total: o.original.minus(discount).minus((upgrade?.credit ?? 0) / 100),
          subscriptionId: period.id,
        },
      });
      await notice(tx, o, "paid");
      await notice(
        tx,
        o,
        upgrade
          ? "upgraded"
          : last?.plan.tier === period.plan.tier
            ? "renewed"
            : last?.plan.tier === "COACH"
              ? "upgraded"
              : "activated",
        "",
        last?.plan.tier !== period.plan.tier ? new Date(start) : new Date(),
      );
    }
    return save(fields);
  });
}
