import type { Whop } from "@whop/sdk";
import type { Details } from "@/lib/receipt-details";
import { z } from "zod";
const metadata = z.object({
  tax: z.number().nonnegative().nullable(),
  inclusive: z.boolean(),
  local: z
    .object({
      currency: z.string().regex(/^[A-Z]{3}$/),
      amount: z.string().regex(/^\d+(?:\.\d+)?$/),
    })
    .nullable(),
});
export function paymentMetadata(p: Whop.Payment) {
  const local = p.presentment_total;
  const data = metadata.safeParse({
    tax:
      p.tax_amount?.currency === p.currency
        ? Number(p.tax_amount?.amount ?? NaN)
        : null,
    inclusive: p.tax_behavior === "inclusive",
    local:
      local?.currency && local.currency !== p.currency
        ? { currency: local.currency.toUpperCase(), amount: local.amount }
        : null,
  });
  return data.success ? data.data : null;
}
import { quoteKind, decodeQuote } from "./whop/upgrade";
export const infoKind = "receipt.amounts.v1";
export const receiptEvents = {
  where: { kind: { in: [infoKind, quoteKind, "payment.succeeded"] } },
  select: { kind: true, detail: true, createdAt: true },
};
type Events = {
  events: { kind: string; detail: string | null; createdAt: Date }[];
};
export function storedInfo(a: Events) {
  const data = a.events.find((e) => e.kind === infoKind)?.detail;
  try {
    return data ? metadata.parse(JSON.parse(data)) : null;
  } catch {
    return null;
  }
}
export type Period = { startedAt: Date; expiresAt: Date };
export function accessWindow(periods: Period[], now = Date.now()) {
  const active = periods
    .filter((p) => +p.startedAt <= now && +p.expiresAt > now)
    .sort((a, b) => +b.startedAt - +a.startedAt)[0];
  let end = active ? +active.expiresAt : null;
  for (const s of [...periods].sort((a, b) => +a.startedAt - +b.startedAt)) {
    if (end === null || +s.startedAt > end) break;
    end = Math.max(end, +s.expiresAt);
  }
  return { periodEnd: active ? +active.expiresAt : null, end };
}
export function liveDetails(
  a: Events & {
    paid: unknown;
    refunded: unknown;
    confirmedAt: Date | null;
    order: {
      original: unknown;
      currency: string;
      discount: unknown;
      subscription: Period | null;
    };
  },
  access: ReturnType<typeof accessWindow>,
): Details {
  const credit =
    (decodeQuote(a.events.find((e) => e.kind === quoteKind)?.detail ?? null)
      ?.credit ?? 0) / 100;
  const info = storedInfo(a),
    o = a.order,
    sub = o.subscription;
  const total = a.paid == null ? null : Number(a.paid),
    refund = Number(a.refunded ?? 0),
    discount = Math.round((Number(o.discount)-credit)*100)/100,
    original = Number(o.original);
  const webhooks = a.events
    .filter((e) => e.kind === "payment.succeeded")
    .map((e) => +e.createdAt);
  return {
    currency: o.currency.toUpperCase(),
    original,
    discount,
    credit,
    subtotal: Math.round((original - discount - credit) * 100) / 100,
    tax: info?.tax ?? null,
    inclusive: info?.inclusive,
    local: info?.local ?? null,
    total,
    refund,
    refundable:
      total === null
        ? null
        : Math.max(0, Math.round((total - refund) * 100) / 100),
    actual: a.confirmedAt ? +a.confirmedAt : null,
    received: webhooks.length ? Math.min(...webhooks) : null,
    start: sub ? +sub.startedAt : null,
    expires: sub ? +sub.expiresAt : null,
    ...access,
  };
}
