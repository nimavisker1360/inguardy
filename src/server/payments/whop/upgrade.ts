import type { Prisma, CheckoutAttempt, CheckoutOrder } from "@prisma/client";
import { z } from "zod";
import { prorate, windowMs } from "../whop-core";
import { environment, provider } from "./catalog";
import { PaymentError } from "../nowpayments/config";

type Tx = Prisma.TransactionClient;
export const upgradeEnabled = () =>
  process.env.WHOP_UPGRADES_ENABLED === "true";
export const quoteKind = "upgrade.quote.v1",
  spendKind = "upgrade.spend.v1";
const int = z.number().int().nonnegative();
const schema = z.object({
  at: int,
  credit: int.positive(),
  items: z
    .array(z.object({ launch: z.string(), refund: int, cents: int }))
    .min(1),
});
export type UpgradeQuote = z.infer<typeof schema>;
export const upgradeInclude = {
  plan: true,
  checkoutOrder: { include: { winner: true } },
} as const;
type Period = Prisma.SubscriptionGetPayload<{ include: typeof upgradeInclude }>;
export function quoteCredit(grants: Period[], at: number) {
  const live = grants.filter(
    (t) => +t.expiresAt > at && ["ACTIVE", "MANUAL"].includes(t.status),
  );
  if (!live.length || !live.some((t) => +t.startedAt <= at)) return null;
  const terms = [];
  for (const t of live) {
    const order = t.checkoutOrder,
      a = order?.winner;
    if (
      t.plan.tier !== "COACH" ||
      t.status !== "ACTIVE" ||
      !order ||
      order.userId !== t.userId ||
      !a ||
      a.provider !== provider ||
      a.environment !== environment ||
      !["paid", "partial_refund"].includes(a.status) ||
      a.review ||
      a.dispute ||
      !a.confirmedAt ||
      !a.paid ||
      Number(a.paid) < Number(order.total) ||
      order.currency !== "usd"
    )
      return null;
    terms.push({
      launch: order.id,
      price: Number(order.total),
      refund: Math.round(Number(a.refunded ?? 0) * 100),
      started: +t.startedAt,
      expires: +t.expiresAt,
    });
  }
  terms.sort(
    (a, b) => a.started - b.started || a.launch.localeCompare(b.launch),
  );
  const { credit, items } = prorate(terms, at);
  return credit > 0 ? { at, credit, items } : null;
}
export function decodeQuote(detail: string | null) {
  try {
    return schema.parse(JSON.parse(detail ?? ""));
  } catch {
    return null;
  }
}
export function validQuote(
  quote: UpgradeQuote,
  periods: Period[],
  now: number,
) {
  if (
    now > quote.at + windowMs ||
    now < quote.at - 60000 ||
    periods.some((t) => +t.expiresAt <= now)
  )
    return false;
  const actual = quoteCredit(periods, quote.at);
  return (
    actual?.credit === quote.credit &&
    actual.items.length===quote.items.length &&
    actual.items.every((part,index)=>{
      const item=quote.items[index]
      return part.launch===item.launch&&part.cents===item.cents&&part.refund===item.refund
    })
  );
}
export function requireUpgrade(
  q: UpgradeQuote | null,
  price: number,
  accepted?: number,
) {
  if (
    !upgradeEnabled() ||
    !q ||
    price <= q.credit ||
    price - q.credit !== accepted
  )
    throw new PaymentError("upgrade_quote_changed", 409);
  return q;
}
export async function consume(
  tx: Tx,
  a: CheckoutAttempt,
  o: CheckoutOrder,
  q: UpgradeQuote,
  paidAt: Date,
) {
  const at = +paidAt;
  const active = await tx.subscription.findMany({
    where: {
      userId: o.userId,
      status: { in: ["ACTIVE", "MANUAL"] },
      expiresAt: { gt: new Date(q.at) },
    },
    include: upgradeInclude,
  });
  const fingerprints = q.items.map((i) => "upgrade-source:" + i.launch);
  if (
    !validQuote(q, active, at) ||
    !o.original.minus(o.total).eq(q.credit / 100) ||
    (await tx.checkoutEvent.count({
      where: { fingerprint: { in: fingerprints } },
    }))
  )
    return false;
  // Called only after verified payment, within the same per-user transaction as fulfillment.
  await tx.checkoutEvent.createMany({
    data: q.items.map((item, index) => ({
      attemptId: a.id,
      kind: spendKind,
      fingerprint: fingerprints[index],
      detail: JSON.stringify(item),
      processedAt: new Date(),
    })),
  });
  for (const s of active) {
    await tx.subscription.update({
      where: { id: s.id },
      data: { status: "CANCELED", canceledAt: paidAt },
    });
    await tx.billingNotice.updateMany({
      where: {
        userId: o.userId,
        id: { startsWith: s.checkoutOrder!.id + ":" },
        mail: "queued",
        kind: { in: ["activated", "renewed", "1", "3", "7", "expired"] },
      },
      data: { mail: "suppressed" },
    });
  }
  return true;
}
