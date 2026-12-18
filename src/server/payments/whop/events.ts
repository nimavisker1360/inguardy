import { unwrapWebhook } from "@whop/sdk/helpers";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { client, account, environment, provider } from "./catalog";
import { settle } from "./settle";

export const cancellationChange = "membership.cancel_at_period_end_changed";
const supported = new Set([
  cancellationChange,
  "payment.created",
  "payment.succeeded",
  "payment.failed",
  "payment.pending",
  "payment.canceled",
  "membership.activated",
  "membership.deactivated",
  "refund.created",
  "refund.updated",
  "dispute.created",
  "dispute.updated",
]);
const schema = z.object({
  id: z.string().max(160).optional(),
  type: z.string(),
  account_id: z.string().nullish(),
  company_id: z.string().nullish(),
  data: z.object({
    id: z.string(),
    account_id: z.string().nullish(),
    company_id: z.string().nullish(),
    cancel_at_period_end: z.boolean().nullish(),
    payment_id: z.string().nullish(),
    payment: z.object({ id: z.string() }).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    status: z.string().nullish(),
  }),
});
export function decode(
  raw: string,
  headers: Record<string, string>,
  key = process.env.WHOP_WEBHOOK_SECRET,
) {
  const e = schema.parse(unwrapWebhook(raw, { headers, key }));
  const id = e.id || headers["webhook-id"];
  if (
    !id ||
    [e.account_id, e.company_id, e.data.account_id, e.data.company_id].some(
      (i) => i && i !== account,
    )
  )
    throw Error("Wrong account");
  if (!supported.has(e.type)) return null;
  const payment = e.type.startsWith("payment.")
    ? e.data.id
    : (e.data.payment_id ?? e.data.payment?.id);
  const attempt = e.data.metadata?.inguardy_attempt;
  // Keep only the flag and membership reference. Never follow a payment attached to this event.
  const detail =
    e.type === cancellationChange
      ? JSON.stringify({
          object: e.data.id,
          cancelAtPeriodEnd: e.data.cancel_at_period_end ?? null,
          action: "audit_only",
        })
      : JSON.stringify({
          payment,
          attempt: typeof attempt === "string" ? attempt : null,
          status: e.data.status,
          object: e.data.id,
        });
  return {
    fingerprint: "whop:" + id,
    kind: e.type,
    detail,
    retryAt: new Date(),
  };
}
export function cancelFlag(kind: string, detail: string | null) {
  if (kind !== cancellationChange || !detail) return null;
  try {
    const { cancelAtPeriodEnd } = JSON.parse(detail);
    return typeof cancelAtPeriodEnd === "boolean" ? cancelAtPeriodEnd : null;
  } catch {
    return null;
  }
}

export function retryDelay(retries: number) {
  return Math.min(3600, 15 * 2 ** retries) * 1000;
}

export async function dispatch(id: string) {
  const e = await prisma.checkoutEvent.findUniqueOrThrow({ where: { id } });
  if (e.processedAt || !e.fingerprint?.startsWith("whop:")) return;
  try {
    if (e.kind === cancellationChange) {
      await prisma.checkoutEvent.updateMany({
        where: { id, processedAt: null, kind: cancellationChange },
        data: { processedAt: new Date(), retryAt: null },
      });
      return;
    }
    const { payment, attempt, status } = JSON.parse(e.detail!);
    let attemptId: string | null = null;
    if (payment) {
      const p = await client().payments.retrieve({ id: payment });
      if (p.id !== payment) throw Error("Wrong receipt");
      if (e.kind === "payment.succeeded" && p.status !== "paid")
        throw Error("Awaiting settlement");
      attemptId = await settle(
        p,
        e.kind,
        e.kind.startsWith("dispute.") ? (status ?? "review") : undefined,
      );
    } else if (e.kind.startsWith("membership.")) {
      // One-time grants belong to verified receipts. Old membership events never cancel them.
      if (attempt)
        attemptId =
          (
            await prisma.checkoutAttempt.findFirst({
              where: { id: attempt, provider, environment },
            })
          )?.id ?? null;
    } else throw Error("Missing receipt");
    await prisma.checkoutEvent.update({
      where: { id },
      data: { attemptId, processedAt: new Date(), retryAt: null },
    });
  } catch {
    const queued = await prisma.checkoutEvent.updateMany({
      where: { id, processedAt: null },
      data: {
        retries: { increment: 1 },
        retryAt: new Date(Date.now() + retryDelay(e.retries)),
      },
    });
    if (queued.count)
      console.error("Whop delivery queued for retry", {
        eventId: e.id,
        kind: e.kind,
        retries: e.retries + 1,
      });
  }
}
export async function reconcile() {
  const events = await prisma.checkoutEvent.findMany({
    where: { retryAt: { lte: new Date() }, processedAt: null },
    orderBy: { retryAt: "asc" },
    take: 40,
  });
  for (const e of events) await dispatch(e.id);
}
export async function refreshPayments() {
  const oldest = await prisma.checkoutAttempt.findFirst({
    where: { provider },
    orderBy: { createdAt: "asc" },
  });
  if (!oldest) return;
  const c = client();
  for await (const p of await c.payments.list({
    account_id: account,
    first: 100,
    created_after: oldest.createdAt.toISOString(),
  })) {
    if (p.metadata?.inguardy_attempt) await settle(p, "reconciliation");
  }
}
