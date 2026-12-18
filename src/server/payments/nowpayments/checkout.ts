import { whopEnabled } from "@/lib/billing";
import { prisma } from "@/lib/prisma";
import { lockPaymentUser } from "../activate-payment";
import { configuration, provider, PaymentError } from "./config";
import { createRemote, paymentId, preflight } from "./client";
import { verify, reason, evidence } from "./verification";
import { z } from "zod";

export const checkoutInput = z
  .object({
    planId: z.string().min(1).max(100),
    billingPeriod: z.union([
      z.enum(["monthly", "quarterly", "yearly"]),
      z.number().int().positive(),
    ]),
    couponCode: z.null().optional(),
    idempotencyKey: z.string().regex(/^[\w-]{12,100}$/),
  })
  .strict();
function matches(days: number, period: string | number) {
  if (typeof period === "number") return days === period;
  const [low, high] =
    period === "monthly"
      ? [28, 31]
      : period === "quarterly"
        ? [89, 93]
        : [360, 366];
  return days >= low && days <= high;
}
export async function checkout(userId: string, raw: unknown) {
  const input = checkoutInput.safeParse(raw);
  if (!input.success) throw new PaymentError("invalid_checkout");
  const { planId, billingPeriod, idempotencyKey: key } = input.data;
  const c = configuration();
  if (whopEnabled() || !c?.enabled) throw new PaymentError("disabled", 503);
  const environment = c.environment;
  const { a, fresh } = await prisma.$transaction(async (tx) => {
    await lockPaymentUser(tx, userId);
    const replay = await tx.checkoutKey.findUnique({
      where: { userId_key: { userId, key } },
      include: { attempt: { include: { order: true } } },
    });
    if (replay) {
      const a = replay.attempt;
      if (
        a.environment !== environment ||
        a.provider !== provider ||
        a.order.planId !== planId ||
        !matches(a.order.durationDays, billingPeriod)
      )
        throw new PaymentError("key_conflict", 409);
      return { a, fresh: false };
    }
    const plan = await tx.plan.findFirst({
      where: {
        id: planId,
        tier: null,
        isActive: true,
        isFree: false,
        isTrial: false,
        priceUSDT: { gt: 0 },
        durationDays: { gt: 0 },
      },
    });
    if (!plan || !matches(plan.durationDays, billingPeriod))
      throw new PaymentError("invalid_plan");
    const previous = await tx.checkoutAttempt.findFirst({
      where: {
        provider,
        environment,
        order: { userId, planId, fulfilledAt: null },
      },
      orderBy: { createdAt: "desc" },
      include: { order: true },
    });
    if (
      previous &&
      (!["expired", "failed"].includes(previous.status) ||
        previous.review ||
        previous.paid?.gt(0))
    ) {
      await tx.checkoutKey.create({
        data: { userId, key, attemptId: previous.id },
      });
      return { a: previous, fresh: false };
    }
    // The plan catalog has one net price per duration and no subscription coupon program.
    const order =
      previous &&
      previous.order.total.eq(plan.priceUSDT) &&
      previous.order.durationDays === plan.durationDays
        ? previous.order
        : await tx.checkoutOrder.create({
            data: {
              userId,
              planId,
              planName: plan.name,
              durationDays: plan.durationDays,
              original: plan.priceUSDT,
              discount: 0,
              total: plan.priceUSDT,
              currency: "usd",
            },
          });
    const a = await tx.checkoutAttempt.create({
      data: {
        provider,
        environment,
        orderId: order.id,
        network: "TRC20",
        payCurrency: "usdttrc20",
        fixedRate: c.fixed,
        status: "creating",
        nextCheck: new Date(Date.now() + 90000),
        keys: { create: { userId, key } },
        events: { create: { kind: "reserved" } },
      },
      include: { order: true },
    });
    return { a, fresh: true };
  });
  if (!fresh) return a.id;
  let sent = false;
  try {
    const minimum = await preflight(c, a.order.total);
    sent = true;
    const p = await createRemote(c, a, a.order.total);
    const id = paymentId(p.payment_id);
    await prisma.$transaction(async (tx) => {
      await lockPaymentUser(tx, userId);
      const row = await tx.checkoutAttempt.findUniqueOrThrow({
        where: { id: a.id },
      });
      if (row.status !== "creating") return;
      const result = verify(
        { ...a, providerId: id },
        p,
        c,
        new Date(),
        minimum,
      );
      const review =
        row.providerId && row.providerId !== id ? "identity" : result.review;
      await tx.checkoutAttempt.update({
        where: { id: a.id },
        data: {
          providerId: id,
          ...(review ? evidence(p) : result.values),
          status: review
            ? "review"
            : result.status === "waiting"
              ? "waiting"
              : "processing",
          review,
          nextCheck: new Date(),
          events: {
            create: { kind: "created", detail: review ?? result.status },
          },
        },
      });
    });
  } catch (error) {
    const failure = reason(error);
    // A definitive request rejection has no remote invoice. Never retry ambiguous POSTs.
    if (
      error instanceof PaymentError &&
      ["provider_error", "rate_limit"].includes(error.code) &&
      [400, 401, 403, 404, 422, 429].includes(error.status)
    )
      sent = false;
    await prisma.$transaction(async (tx) => {
      const updated = await tx.checkoutAttempt.updateMany({
        where: { id: a.id, status: "creating" },
        data: {
          status: sent ? "uncertain" : "failed",
          failure,
          nextCheck: sent ? new Date() : null,
        },
      });
      if (updated.count)
        await tx.checkoutEvent.create({
          data: {
            attemptId: a.id,
            kind: sent ? "uncertain" : "preflight_failed",
            detail: failure,
          },
        });
    });
    if (!sent) throw new PaymentError(failure, 422);
  }
  return a.id;
}
