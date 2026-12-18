import {
  quoteKind,
  quoteCredit,
  requireUpgrade,
  upgradeInclude,
  decodeQuote,
  validQuote,
  upgradeEnabled,
} from "./upgrade";
import { windowMs, upgradeVariant } from "../whop-core";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { day, whopEnabled } from "@/lib/billing";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { lockPaymentUser } from "../activate-payment";
import {
  account,
  client,
  environment,
  provider,
  syncOne,
  validOffer,
} from "./catalog";
import { PaymentError } from "../nowpayments/config";

const input = z.strictObject({
  slug: z.string().regex(/^(COACH|FULL_PATH)_(30|90|180|365)D$/),
  key: z.uuid(),
  acceptedDue: z.number().int().positive().optional(),
});
// Reuse the same verified hosted session on retries. Whop serves the
// checkout configuration directly at this URL, including its order metadata.
function hosted(orderId: string, sessionId: string) {
  if (!/^ch_[a-zA-Z0-9_-]{1,190}$/.test(sessionId))
    throw new PaymentError("checkout_unavailable", 503);
  return {
    orderId,
    sessionId,
    purchaseUrl: "https://whop.com/checkout/" + sessionId + "/",
  };
}
export async function checkout(userId: string, body: unknown) {
  const parsed = input.safeParse(body);
  if (!whopEnabled() || !parsed.success)
    throw new PaymentError("checkout_unavailable", 400);
  const { slug, key, acceptedDue } = parsed.data;
  const plan = await prisma.plan.findUnique({ where: { slug } });
  if (!plan?.isActive || !validOffer(plan) || !(await syncOne(plan)))
    throw new PaymentError("checkout_unavailable", 409);
  const a = await prisma.$transaction(async (tx) => {
    await lockPaymentUser(tx, userId);
    const latest = await tx.plan.findUniqueOrThrow({ where: { id: plan.id } });
    if (
      !latest.isActive ||
      latest.syncError ||
      latest.whopVariant !== plan.whopVariant ||
      latest.whopProduct !== plan.whopProduct ||
      !latest.priceUSDT.eq(plan.priceUSDT)
    )
      throw new PaymentError("checkout_unavailable", 409);
    const periods = await tx.subscription.findMany({
      where: {
        userId,
        status: { in: ["ACTIVE", "MANUAL"] },
        expiresAt: { gt: new Date() },
      },
      include: upgradeInclude,
    });
    const now = Date.now();
    if (plan.tier === "COACH" && periods.some(p=>p.plan.tier==="FULL_PATH"))
      throw new PaymentError("checkout_unavailable",409);
    const upgrade =
      plan.tier === "FULL_PATH" && periods.some((p) => p.plan.tier === "COACH");
    if (
      upgrade !== (acceptedDue !== undefined) ||
      (upgrade && !upgradeEnabled())
    )
      throw new PaymentError("checkout_unavailable", 409);
    const pending = await tx.checkoutAttempt.findFirst({
      where: {
        provider,
        environment,
        order: { userId, fulfilledAt: null },
        status: { in: ["creating", "pending"] },
        expiresAt: { gt: new Date(now) },
        events: { some: { kind: quoteKind } },
      },
      include: { order: true, events: { where: { kind: quoteKind } } },
    });
    if (pending) {
      const q = decodeQuote(pending.events[0].detail);
      if (
        !upgrade ||
        pending.order.planId !== plan.id ||
        !q ||
        !validQuote(q, periods, now) ||
        !pending.order.total.eq(acceptedDue! / 100)
      )
        throw new PaymentError("upgrade_pending", 409);
    }
    const replay = await tx.checkoutKey.findUnique({
      where: { userId_key: { userId, key } },
      include: { attempt: { include: { order: true } } },
    });
    if (replay) {
      const r = replay.attempt;
      if (
        r.provider !== provider ||
        r.order.planId !== plan.id ||
        r.environment !== environment ||
        !["creating", "pending"].includes(r.status) ||
        (upgrade
          ? r.id !== pending?.id
          : !r.order.total.eq(plan.priceUSDT) ||
            r.whopVariant !== plan.whopVariant ||
            now - +r.createdAt >= day) ||
        r.order.fulfilledAt
      )
        throw new PaymentError("checkout_unavailable", 409);
      return r;
    }
    if (pending) {
      await tx.checkoutKey.create({
        data: { userId, key, attemptId: pending.id },
      });
      return pending;
    }
    const price = Math.round(Number(plan.priceUSDT) * 100);
    const quote = upgrade
      ? requireUpgrade(quoteCredit(periods, now), price, acceptedDue)
      : null;
    const due = plan.priceUSDT.minus((quote?.credit ?? 0) / 100);
    let attempt = upgrade
      ? null
      : await tx.checkoutAttempt.findFirst({
          where: {
            provider,
            environment,
            whopVariant: plan.whopVariant,
            status: { in: ["creating", "pending"] },
            createdAt: { gt: new Date(Date.now() - day) },
            order: {
              userId,
              planId: plan.id,
              fulfilledAt: null,
              total: plan.priceUSDT,
            },
          },
          include: { order: true },
        });
    if (!attempt) {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true },
      });
      const order = await tx.checkoutOrder.create({
        data: {
          userId,
          planId: plan.id,
          planName: plan.name,
          durationDays: plan.durationDays,
          original: plan.priceUSDT,
          // valid_quote stores the total reduction. The immutable quote separates credit from promotions.
          discount: plan.priceUSDT.minus(due),
          total: due,
          currency: "usd",
        },
      });
      attempt = await tx.checkoutAttempt.create({
        data: {
          orderId: order.id,
          accountEmail: user.email,
          provider,
          environment,
          payCurrency: "usd",
          network: "whop",
          fixedRate: false,
          expected: due,
          expiresAt: quote ? new Date(quote.at + windowMs) : null,
          whopVariant: plan.whopVariant,
          whopProduct: plan.whopProduct,
          status: "creating",
        },
        include: { order: true },
      });
      if (quote)
        await tx.checkoutEvent.create({
          data: {
            attemptId: attempt.id,
            kind: quoteKind,
            fingerprint: "upgrade-quote:" + attempt.id,
            detail: JSON.stringify(quote),
            processedAt: new Date(),
          },
        });
    }
    await tx.checkoutKey.create({
      data: { userId, key, attemptId: attempt.id },
    });
    return attempt;
  });
  if (a.invoiceId) return hosted(a.orderId, a.invoiceId);
  const upgrading = acceptedDue !== undefined;
  const configuration = await client(a.orderId)
    .checkoutConfigurations.create({
      account_id: account,
      ...(upgrading
        ? {
            variant: upgradeVariant(
              a.whopProduct!,
              a.order.durationDays,
              Math.round(Number(a.order.total) * 100),
            ),
            payment_method_configuration: {
              enabled: ["card" as const],
              disabled: [],
              include_platform_defaults: false,
            },
          }
        : { variant_id: a.whopVariant }),
      mode: "payment",
      metadata: { inguardy_order: a.orderId, inguardy_attempt: a.id },
      redirect_url:
        getConfiguredSiteUrl() +
        "/premium?days=" +
        a.order.durationDays +
        "&order=" +
        a.orderId,
    })
    .catch(async (e: unknown) => {
      const denied =
        typeof e === "object" && e && "statusCode" in e && e.statusCode === 403;
      await prisma.checkoutAttempt.updateMany({
        where: { id: a.id, status: "creating" },
        data: {
          review: denied
            ? "Check checkout_configuration:create"
            : "Configuration creation failed",
        },
      });
      throw new PaymentError("checkout_unavailable", 503);
    });
  const v = configuration.variant;
  if (
    configuration.account_id !== account ||
    !v ||
    (upgrading
      ? !/^plan_[a-zA-Z0-9_-]+$/.test(v.id) || v.id === a.whopVariant
      : v.id !== a.whopVariant) ||
    v.billing_type !== "one_time" ||
    v.expiration_days !== a.order.durationDays ||
    v.currency !== "usd" ||
    !a.order.total.eq(v.initial_price) ||
    !configuration.id ||
    configuration.purchase_url !==
      hosted(a.orderId, configuration.id).purchaseUrl
  )
    throw Error("Invalid configuration");
  if (upgrading) {
    const inline = await client().plans.retrieve({ id: v.id });
    if (
      inline.account?.id !== account ||
      inline.product?.id !== a.whopProduct ||
      inline.id !== v.id ||
      inline.visibility !== "hidden" ||
      inline.billing_type !== "one_time" ||
      inline.expiration_days !== a.order.durationDays ||
      inline.currency !== "usd" ||
      !a.order.total.eq(inline.initial_price) ||
      inline.allow_multiple_quantity ||
      inline.unlimited_stock ||
      inline.stock !== 1
    )
      throw new PaymentError("invalid_upgrade_variant", 409);
  }
  await prisma.checkoutAttempt.updateMany({
    where: { id: a.id, status: "creating" },
    data: {
      invoiceId: configuration.id,
      whopVariant: v.id,
      status: "pending",
      review: null,
    },
  });
  const saved = await prisma.checkoutAttempt.findUniqueOrThrow({
    where: { id: a.id },
  });
  if (saved.invoiceId !== configuration.id)
    throw Error("Configuration changed");
  return hosted(a.orderId, saved.invoiceId);
}
