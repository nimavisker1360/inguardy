import { paymentMetadata } from "../receipt-details";
import { createHash } from "node:crypto";
import { unwrapWebhook } from "@whop/sdk/helpers";
import type { Whop } from "@whop/sdk";
import { z } from "zod";
import { message, options, receipt, SandboxError, settings } from "./api";
import type { Delivery, SandboxStore, Receipt } from "./store";
import catalog from "./catalog.json";

// Old sessions can still receive refunds. Never offer retired IDs at checkout.
const receiptOptions = options.flatMap((o) =>
  o.tier === "COACH" && o.days === 30
    ? [
        o,
        ...catalog.COACH.retiredPlans[30].map((variant) => ({ ...o, variant })),
      ]
    : [o],
);

const envelope = z.object({
  id: z.string().min(1).max(160).optional(),
  type: z.string(),
  account_id: z.string().nullish(),
  company_id: z.string().nullish(),
  data: z.object({
    id: z.string(),
    status: z.string().nullish(),
    payment_id: z.string().nullish(),
    payment: z.object({ id: z.string() }).nullish(),
    account_id: z.string().nullish(),
    company_id: z.string().nullish(),
  }),
});
export function decode(
  raw: string,
  headers: Record<string, string>,
): Delivery | null {
  const { secret, company } = settings();
  const e = envelope.parse(unwrapWebhook(raw, { headers, key: secret }));
  const id = e.id ?? headers["webhook-id"];
  if (
    !id ||
    id.length > 160 ||
    [e.account_id, e.company_id, e.data.account_id, e.data.company_id].some(
      (x) => x && x !== company,
    )
  )
    throw Error();
  if (
    ![
      "payment.succeeded",
      "payment.failed",
      "payment.canceled",
      "refund.created",
      "refund.updated",
      "dispute.created",
      "dispute.updated",
      "payment.pending",
    ].includes(e.type)
  )
    return null;
  const payment = !e.type.startsWith("payment.")
    ? (e.data.payment_id ?? e.data.payment?.id)
    : e.data.id;
  if (!payment || !/^pay_[a-zA-Z0-9_-]{1,150}$/.test(payment)) throw Error();
  return {
    id,
    kind: e.type,
    payment,
    refundReference:
      e.type.startsWith("refund.") && /^[a-zA-Z0-9_-]{1,160}$/.test(e.data.id)
        ? e.data.id
        : null,
    resolution: e.type === "dispute.updated" ? e.data.status : null,
  };
}
import { usdCents } from "../whop-core";
const cents = (value: Whop.Money | null) => usdCents(value) ?? NaN;
export async function dispatch(db: SandboxStore, d: Delivery) {
  if (!db.claim(d)) return db.processed(d.id);
  try {
    const p = await receipt(d.payment);
    const q = db.quote(
      p.variant_id ?? "",
      p.metadata?.inguardy_sandbox,
      p.checkout_configuration_id,
    );
    const order = q && db.order(q.id);
    const offer = receiptOptions.find(
      (o) =>
        o.product === p.product_id &&
        (o.variant === p.variant_id ||
          (order?.source === "Whop Sandbox" &&
            order.credit > 0 &&
            o.tier === "FULL_PATH" &&
            o.slug === order.slug &&
            o.days === q?.days)),
    );
    if (q) db.linkEvent(d.id, q.id);
    if (
      p.id !== d.payment ||
      p.account_id !== settings().company ||
      !offer ||
      order?.source === "Internal"
    ) {
      db.finish(d.id, "ignored", "Unrelated Sandbox receipt");
      return true;
    }
    if (
      !q ||
      q.tier !== offer.tier ||
      q.days !== offer.days ||
      p.currency !== "usd" ||
      cents(p.subtotal) !== Math.round(q.price * 100) ||
      (p.payment_method_type && p.payment_method_type !== "card")
    ) {
      db.finish(d.id, "ignored", "Checkout, card or price mismatch");
      return true;
    }
    if (d.kind === "payment.pending") {
      if (order && order.state === "pending")
        db.state(order.owner, q.id, "processing");
      db.finish(d.id, "processed", null);
      return true;
    }
    const refund = p.refunded_amount ? cents(p.refunded_amount) : 0;
    const paidAt = Date.parse(p.paid_at ?? "");
    const total = cents(p.total);
    const buyer = p.user?.id || p.member_id || p.customer_email?.toLowerCase();
    let status: Receipt["status"];
    if (d.kind === "payment.failed" || d.kind === "payment.canceled") {
      if (p.status === "paid") {
        db.finish(d.id, "ignored", "Already paid");
        return true;
      }
      if (
        !["failed", "blocked", "canceled", "uncollectible"].includes(
          p.substatus,
        )
      )
        throw new SandboxError("Awaiting failure confirmation");
      const reason = [p.decline_code, p.failure_message].join(" ");
      status =
        p.substatus === "canceled"
          ? "cancelled"
          : /insufficient/i.test(reason)
            ? "insufficient"
            : p.substatus === "blocked" ||
                p.decline_code ||
                /declin/i.test(reason)
              ? "declined"
              : "failed";
    } else {
      if (!Number.isFinite(refund) || !(total > 0) || refund > total)
        throw new SandboxError("Invalid receipt totals");
      if (d.kind.startsWith("refund.") && !refund)
        throw new SandboxError("Awaiting confirmed refund");
      if (refund === total) status = "refunded";
      else {
        if (
          p.status !== "paid" ||
          !Number.isFinite(paidAt) ||
          !buyer ||
          p.payment_method_type !== "card" ||
          total -
            (p.tax_behavior === "exclusive" && p.tax_amount
              ? cents(p.tax_amount)
              : 0) !==
            cents(p.subtotal)
        )
          throw new SandboxError("Awaiting verified card settlement");
        status =
          (d.kind.startsWith("dispute.") || p.dispute_created_at) &&
          !["won", "prevented"].includes(d.resolution ?? "")
            ? "disputed"
            : refund
              ? "partial"
              : "paid";
      }
    }
    db.apply(d.id, q, {
      payment: p.id,
      metadata: paymentMetadata(p),
      refundReference: d.refundReference,
      total: Number.isFinite(total) ? total : undefined,
      tax:
        p.tax_amount && Number.isFinite(cents(p.tax_amount))
          ? cents(p.tax_amount)
          : null,
      resolution: d.resolution,
      variant: q.variant,
      buyer: createHash("sha256")
        .update(buyer || p.id)
        .digest("hex"),
      status,
      paidAt:
        d.kind === "payment.succeeded" && Number.isFinite(paidAt)
          ? paidAt
          : null,
      refund,
    });
    return true;
  } catch (e) {
    db.finish(d.id, "retry", message(e));
    return false;
  }
}
