import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import type { Whop } from "@whop/sdk";
import prisma from "../src/lib/prisma";
import { day, pricing } from "../src/lib/billing";
import { checkout } from "../src/server/payments/whop/checkout";
import { decode, dispatch } from "../src/server/payments/whop/events";
import { account, mismatch } from "../src/server/payments/whop/catalog";
import { amounts, settle } from "../src/server/payments/whop/settle";
import { getActiveSubscription } from "../src/lib/active-subscription";
import {
  claimAiRequest,
  readAiAllowance,
  windowAt,
} from "../src/server/ai/daily-quota";
import { deliver, reminders } from "../src/server/payments/whop/notices";
import { audience, eligible } from "../src/server/academy/catalog";

async function run() {
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.pathname, "/whop_test");
  assert.equal(process.env.WHOP_API_KEY, "fixture");
  assert.equal(process.env.WHOP_ENABLED, "true");
  const plans = await prisma.plan.findMany({ where: { tier: { not: null } } });
  assert.equal(plans.length, 8);
  const usd = (n: number) => ({
    amount: n.toFixed(2),
    currency: "usd",
    decimals: 2,
    display_decimals: 2,
  });
  const planValues = plans.map((p) => ({
    id: p.whopVariant,
    account: { id: account },
    product: { id: p.whopProduct },
    expiration_days: p.durationDays,
    initial_price: Number(p.priceUSDT),
    initial_price_due: usd(Number(p.priceUSDT)),
    billing_type: "one_time",
    visibility: "visible",
    currency: "usd",
    release_method: "buy_now",
    unlimited_stock: true,
    effective_payment_method_configuration: { enabled: ["card", "crypto"] },
  }));
  const payments = new Map<string, Whop.Payment>();
  const configs = new Map<string, Record<string, unknown>>();
  global.fetch = async (input, init) => {
    const req = new Request(input, init);
    const u = new URL(req.url);
    assert.equal(u.hostname, "api.whop.com");
    const path = u.pathname.slice(8);
    const list = (data: unknown[]) =>
      Response.json({
        data,
        page_info: { has_next_page: false, has_previous_page: false },
      });
    if (path === "products")
      return list(
        [...new Set(plans.map((p) => p.whopProduct))].map((id) => ({
          id,
          visibility: "visible",
          account: { id: account },
        })),
      );
    if (path === "plans") return list(planValues);
    if (path.startsWith("plans/"))
      return Response.json(planValues.find((v) => path.endsWith(v.id!)));
    if (path.startsWith("payments/"))
      return Response.json(payments.get(path.slice(9)));
    if (path === "checkout_configurations" && req.method === "POST") {
      const body = await req.json();
      const id = body.metadata.inguardy_order;
      assert.equal(req.headers.get("Idempotency-Key"), id);
      assert.equal(body.account_id, account);
      if (body.variant) {
        assert.equal(body.variant.visibility, "hidden");
        assert.equal(body.variant.stock, 1);
        assert.equal(body.variant.billing_type, "one_time");
        assert.equal(body.variant.initial_price, 100);
        assert.deepEqual(body.payment_method_configuration.enabled, ["card"]);
        const variant = {
          ...body.variant,
          id: "plan_" + id,
          product: { id: body.variant.product_id },
          account: { id: account },
        };
        configs.set(id, body);
        planValues.push(variant);
        return Response.json({
          ...body,
          id: "ch_" + id,
          purchase_url: "https://whop.com/checkout/ch_" + id + "/",
          variant,
        });
      }
      configs.set(id, body);
      return Response.json({
        ...body,
        id: "ch_" + id,
        purchase_url: "https://whop.com/checkout/ch_" + id + "/",
        variant: planValues.find((p) => p.id === body.variant_id),
      });
    }
    throw Error("Unexpected request");
  };
  const create = async () =>
    prisma.user.create({
      data: { name: "Fixture", email: randomUUID() + "@example.invalid" },
    });
  const u = await create(),
    userId = u.id;
  assert.equal(await getActiveSubscription(userId), null);
  const course = {
    status: "PUBLISHED",
    access: ["ACTIVE"],
    slug: "inguardy-technical-analysis",
    grants: [],
  };
  assert(!eligible(course, await audience(prisma, userId)));
  assert.equal(pricing(239, 180, 49).savings, 55);
  assert(
    mismatch(plans[0], {
      ...planValues[0],
      currency: "eur",
    } as unknown as Whop.Plan),
  );
  assert(
    mismatch(plans[0], {
      ...planValues[0],
      initial_price: 1,
    } as unknown as Whop.Plan),
  );
  const cmd = { key: randomUUID(), slug: "COACH_30D" };
  await assert.rejects(checkout(userId, { ...cmd, price: 1 }));
  await assert.rejects(checkout(userId, { ...cmd, slug: "plan_fake" }));
  const first = await checkout(userId, cmd);
  assert.deepEqual(await checkout(userId, cmd), first);
  assert.equal(configs.size, 1);
  assert.equal(
    first.purchaseUrl,
    "https://whop.com/checkout/" + first.sessionId + "/",
  );
  assert.equal(
    new URL(String(configs.get(first.orderId)?.redirect_url)).searchParams.get(
      "days",
    ),
    "30",
  );
  console.log(
    "PASS 8 packages, quote validation, assessment, configuration, idempotency",
  );
  async function receipt(orderId: string) {
    const a = await prisma.checkoutAttempt.findFirstOrThrow({
      where: { orderId },
      include: { order: true },
    });
    return {
      id: "pay_" + orderId,
      metadata: { inguardy_order: orderId, inguardy_attempt: a.id },
      variant_id: a.whopVariant,
      product_id: a.whopProduct,
      account_id: account,
      checkout_configuration_id: a.invoiceId,
      paid_at: new Date().toISOString(),
      currency: "usd",
      payment_method_type: "card",
      status: "paid",
      subtotal: usd(Number(a.order.total)),
      total: usd(Number(a.order.total)),
      tax_behavior: "exclusive",
      presentment_total: { currency: "eur", amount: "41.00" },
    } as unknown as Whop.Payment;
  }
  const p = await receipt(first.orderId);
  const attempt = () =>
    prisma.checkoutAttempt.findFirstOrThrow({
      where: { orderId: first.orderId },
    });
  assert.equal((await attempt()).accountEmail, u.email);
  await prisma.user.update({
    where: { id: userId },
    data: { email: randomUUID() + "@example.invalid" },
  });
  assert.equal((await attempt()).accountEmail, u.email);
  p.customer_email = "buyer@example.invalid";
  const o = await prisma.checkoutOrder.findUniqueOrThrow({
    where: { id: first.orderId },
  });
  assert(!amounts({ ...p, total: usd(1) }, o));
  assert.equal(
    amounts({ ...p, tax_amount: usd(3), total: usd(52) }, o)?.discount,
    0,
  );
  assert.equal(
    amounts({ ...p, total: usd(45), promo_code_id: "promo_fixture" }, o)
      ?.discount,
    4,
  );
  assert.equal(
    await settle({ ...p, account_id: "other" }, "payment.succeeded"),
    null,
  );
  assert.equal((await attempt()).whopEmail, null);
  await settle(
    { ...p, status: "pending", customer_email: null },
    "payment.pending",
  );
  assert.equal((await attempt()).whopEmail, null);
  assert.equal((await attempt()).whopReceiptId, p.id);
  await settle({ ...p, status: "pending" }, "payment.pending");
  assert.equal((await attempt()).whopEmail, p.customer_email);
  await settle({ ...p, status: "void" }, "payment.failed");
  assert.equal(await getActiveSubscription(userId), null);
  payments.set(p.id, p);
  function signed(
    type: string,
    data: unknown,
    id = "msg_" + randomUUID(),
    offset = 0,
  ) {
    const timestamp = String(Math.floor(Date.now() / 1000) + offset);
    const raw = JSON.stringify({ id, account_id: account, type, data });
    const signature = createHmac("sha256", "ws_test_only")
      .update([id, timestamp, raw].join("."))
      .digest("base64");
    const headers = {
      "webhook-id": id,
      "webhook-signature": "v1," + signature,
      "webhook-timestamp": timestamp,
    };
    return () => decode(raw, headers, "ws_test_only")!;
  }
  assert.throws(signed("payment.succeeded", p, undefined, -600));
  assert.throws(() => decode("{}", {}, "ws_test_only"));
  const e = signed("payment.succeeded", p)();
  const queue = async (event: typeof e) => {
    const [row] = await prisma.checkoutEvent.createManyAndReturn({
      data: [event],
      skipDuplicates: true,
    });
    if (row) await dispatch(row.id);
  };
  await queue(
    signed("membership.activated", { id: "mem_1", metadata: p.metadata })(),
  );
  assert.equal(await getActiveSubscription(userId), null);
  await Promise.all([
    queue(e),
    queue(e),
    queue(signed("payment.succeeded", p)()),
    queue(signed("payment.succeeded", p)()),
  ]);
  assert.equal(await prisma.subscription.count({ where: { userId } }), 1);
  await settle({ ...p, customer_email: null }, "reconciliation");
  await settle(
    { ...p, id: "pay_other", customer_email: "other@example.invalid" },
    "payment.succeeded",
  );
  assert.equal((await attempt()).whopEmail, p.customer_email);
  assert.equal((await attempt()).providerId, p.id);
  console.log(
    "PASS order email snapshot, matched Whop email, missing email and other receipt isolation",
  );
  const active = await getActiveSubscription(userId);
  assert(active);
  assert.equal(+active.expiresAt, Date.parse(p.paid_at!) + 30 * day);
  const coach = await audience(prisma, userId);
  assert(eligible({ ...course, slug: "foundations-of-trading" }, coach));
  assert(!eligible(course, coach));
  await assert.rejects(
    checkout(userId, { slug: "FULL_PATH_30D", key: randomUUID() }),
  );
  await settle({ ...p, status: "pending" }, "payment.pending");
  assert(await getActiveSubscription(userId));
  console.log(
    "PASS signed event, stale/invalid rejection, failed, pending, fulfilled once, Coach gates, FX/tax/promotion",
  );
  const second = await checkout(userId, {
    slug: "COACH_90D",
    key: randomUUID(),
  });
  const p2 = await receipt(second.orderId);
  await settle(
    {
      ...p2,
      id: "pay_before",
      status: "pending",
      customer_email: "prior@example.invalid",
    },
    "payment.pending",
  );
  await settle({ ...p2, payment_method_type: "crypto" }, "payment.succeeded");
  assert.equal(
    (
      await prisma.checkoutAttempt.findFirstOrThrow({
        where: { orderId: second.orderId },
      })
    ).whopEmail,
    null,
  );
  await queue(
    signed("membership.deactivated", { id: "mem_1", metadata: p.metadata })(),
  );
  const future = await prisma.subscription.findFirstOrThrow({
    where: { userId, planId: { not: active.planId } },
  });
  assert.equal(+future.startedAt, +active.expiresAt);
  assert.equal(+future.expiresAt, +active.expiresAt + 90 * day);
  assert.equal((await getActiveSubscription(userId))?.id, active.id);
  await queue(
    signed("dispute.created", {
      id: "dispute_1",
      payment: { id: p.id },
      status: "needs_response",
    })(),
  );
  assert.equal(
    (
      await prisma.checkoutAttempt.findFirstOrThrow({
        where: { orderId: o.id },
      })
    ).dispute,
    "needs_response",
  );
  await settle({ ...p, refunded_amount: usd(5) }, "refund.updated");
  assert.equal((await getActiveSubscription(userId))?.id, active.id);
  await settle({ ...p, refunded_amount: usd(49) }, "refund.updated");
  await settle(p, "payment.succeeded");
  assert.equal((await getActiveSubscription(userId))?.id, future.id);
  assert.equal(await prisma.subscription.count({ where: { userId } }), 2);
  console.log(
    "PASS renewal, old expiry, dispute, partial and full refund, no resurrection",
  );
  const a = await create();
  const full = await checkout(a.id, {
    slug: "FULL_PATH_30D",
    key: randomUUID(),
  });
  await settle(await receipt(full.orderId), "payment.succeeded");
  assert(eligible(course, await audience(prisma, a.id)));
  await assert.rejects(checkout(a.id, { slug: "COACH_30D", key: randomUUID() }),/checkout_unavailable/);
  assert.equal(await prisma.checkoutOrder.count({where:{userId:a.id}}),1);
  assert.equal((await getActiveSubscription(a.id))?.plan.tier, "FULL_PATH");
  const after = await create();
  await prisma.subscription.create({
    data: {
      userId: after.id,
      planId: active.planId,
      startedAt: new Date(Date.now() - 31 * day),
      expiresAt: new Date(Date.now() - day),
      status: "ACTIVE",
    },
  });
  const late = await receipt(
    (await checkout(after.id, { ...cmd, key: randomUUID() })).orderId,
  );
  await settle(late, "payment.succeeded");
  assert.equal(
    +(await getActiveSubscription(after.id))!.startedAt,
    Date.parse(late.paid_at!),
  );
  const feature = "Create with AI";
  await prisma.plan.update({
    where: { id: future.planId },
    data: {
      aiRules: {
        [feature]: {
          mode: "fixed",
          daily: 2,
          monthly: 3,
          enabled: true,
          unlimited: false,
          zone: "America/New_York",
        },
      },
    },
  });
  const claims = await Promise.allSettled(
    Array.from({ length: 7 }, () => claimAiRequest({ userId, feature })),
  );
  assert.equal(claims.filter((x) => x.status === "fulfilled").length, 2);
  const before = await readAiAllowance(userId);
  assert.equal(before.features?.[feature].remaining, 0);
  await prisma.timePreference.create({
    data: {
      userId,
      mode: "manual",
      zone: "Asia/Tokyo",
      dateFormat: "YYYY-MM-DD",
      hourCycle: "24",
      seconds: false,
    },
  });
  const again = await receipt(
    (await checkout(userId, { ...cmd, key: randomUUID() })).orderId,
  );
  await settle(again, "payment.succeeded");
  const next = await readAiAllowance(userId);
  assert.deepEqual(
    next.features?.[feature].resetAt,
    before.features?.[feature].resetAt,
  );
  assert.equal(next.features?.[feature].remaining, 0);
  // Isolated fixtures only. Simulate the previous local calendar day without moving a server clock.
  const w = await windowAt(prisma, "America/New_York");
  await prisma.aiUsageEvent.updateMany({
    where: { userId, feature },
    data: { createdAt: new Date(+w.dayStart - 1) },
  });
  const reset = (await readAiAllowance(userId)).features![feature];
  assert.equal(reset.usedToday, 0);
  assert.equal(reset.remaining, w.dayStart > w.monthStart ? 1 : 2);
  await prisma.aiUsageEvent.updateMany({
    where: { userId, feature },
    data: { createdAt: new Date(+w.monthStart - 1) },
  });
  const fresh = (await readAiAllowance(userId)).features![feature];
  assert.equal(fresh.remaining, 2);
  assert.equal(fresh.resetAt, w.tomorrow.toISOString());
  payments.set(p2.id, p2);
  await queue(
    signed("dispute.updated", {
      id: "dispute_2",
      payment: { id: p2.id },
      status: "won",
    })(),
  );
  assert.equal(
    (
      await prisma.checkoutAttempt.findFirstOrThrow({
        where: { orderId: second.orderId },
      })
    ).dispute,
    "won",
  );
  const grant = await getActiveSubscription(after.id);
  assert(grant);
  await prisma.timePreference.create({
    data: {
      userId: after.id,
      mode: "manual",
      zone: "Asia/Tokyo",
      dateFormat: "YYYY-MM-DD",
      hourCycle: "24",
      seconds: false,
    },
  });
  const local = new Date(+grant.expiresAt + 9 * 3600000);
  local.setUTCHours(0, 0, 0, 0);
  for (const days of [7, 3, 1]) {
    const due = new Date(+local - days * day);
    const notices = () =>
      prisma.billingNotice.count({
        where: { userId: after.id, kind: String(days) },
      });
    await reminders(new Date(+due - 1));
    assert.equal(await notices(), 0);
    await reminders(due);
    await reminders(due);
    assert.equal(await notices(), 1);
  }
  await reminders(grant.expiresAt);
  await reminders(grant.expiresAt);
  assert.equal(
    await prisma.billingNotice.count({
      where: { userId: after.id, kind: "expired" },
    }),
    1,
  );
  console.log(
    "PASS day/month boundaries, timed renewal reminders, expiration, deduplication",
  );
  let sent = 0;
  const mock = async () => ({ messageId: String(++sent), statusCode: 200 });
  await deliver(mock);
  const previous = sent;
  await deliver(mock);
  assert.equal(sent, previous);
  assert(sent > 0);
  console.log(
    "PASS Full Path, blocked downgrade, late renewal, atomic feature limits, timezone, preserved usage, mock notifications",
  );
  // Only in whop_test, with the Whop HTTP transport replaced above.
  const { quoteKind, spendKind } = await import(
    "../src/server/payments/whop/upgrade"
  );
  const { liveDetails, receiptEvents } = await import(
    "../src/server/payments/receipt-details"
  );
  const makeCoach = async () => {
    const usr = await create();
    const coach = await checkout(usr.id, {
      slug: "COACH_30D",
      key: randomUUID(),
    });
    const event = await receipt(coach.orderId);
    await settle(event, "payment.succeeded");
    return { usr, coach, event };
  };
  const { usr, coach: sourceCoach } = await makeCoach();
  const upgrade = {
    slug: "FULL_PATH_30D",
    key: randomUUID(),
    acceptedDue: 10000,
  };
  delete process.env.WHOP_UPGRADES_ENABLED;
  await assert.rejects(checkout(usr.id, upgrade));
  process.env.WHOP_UPGRADES_ENABLED = "true";
  try {
    await assert.rejects(checkout(usr.id, { ...upgrade, acceptedDue: 1 }));
    const out = await checkout(usr.id, upgrade);
    assert.deepEqual(await checkout(usr.id, upgrade), out);
    assert.deepEqual(
      await checkout(usr.id, { ...upgrade, key: randomUUID() }),
      out,
    );
    await assert.rejects(
      checkout(usr.id, { slug: "COACH_30D", key: randomUUID() }),
    );
    const before = await prisma.checkoutOrder.findUniqueOrThrow({
      where: { id: out.orderId },
    });
    assert.equal(Number(before.total), 100);
    assert.equal(Number(before.original), 149);
    assert.equal((await getActiveSubscription(usr.id))?.plan.tier, "COACH");
    const success = {
      ...(await receipt(out.orderId)),
      tax_amount: usd(12),
      total: usd(112),
    };
    await settle({ ...success, total: usd(111) }, "payment.succeeded");
    assert.equal((await getActiveSubscription(usr.id))?.plan.tier, "COACH");
    await Promise.all(
      Array.from({ length: 10 }, () => settle(success, "payment.succeeded")),
    );
    const winner = await prisma.checkoutAttempt.findFirstOrThrow({
      where: { orderId: out.orderId },
      include: {
        events: receiptEvents,
        order: { include: { subscription: true } },
      },
    });
    assert.equal(winner.status, "paid");
    assert.equal(winner.events.filter((x) => x.kind === quoteKind).length, 1);
    assert.equal(
      await prisma.checkoutEvent.count({
        where: { kind: spendKind, attemptId: winner.id },
      }),
      1,
    );
    assert.equal(
      await prisma.subscription.count({
        where: { userId: usr.id, status: "ACTIVE" },
      }),
      1,
    );
    assert.equal((await getActiveSubscription(usr.id))?.plan.tier, "FULL_PATH");
    const details = liveDetails(winner, { periodEnd: null, end: null });
    assert.deepEqual(
      [
        details.original,
        details.credit,
        details.discount,
        details.subtotal,
        details.tax,
        details.total,
      ],
      [149, 49, 0, 100, 12, 112],
    );
    assert.equal(
      winner.order.subscription?.startedAt.toISOString(),
      success.paid_at,
    );
    assert.equal(
      (
        await prisma.checkoutOrder.findUniqueOrThrow({
          where: { id: sourceCoach.orderId },
          include: { subscription: true },
        })
      ).subscription?.status,
      "CANCELED",
    );
    for (let i = 0; i < 2; i++)
      await settle({ ...success, refunded_amount: usd(112) }, "refund.updated");
    assert.equal(await getActiveSubscription(usr.id), null);
    assert.equal(
      await prisma.checkoutEvent.count({
        where: { kind: spendKind, attemptId: winner.id },
      }),
      1,
    );
    console.log(
      "PASS upgrade closed by default, exact quote, mismatch rejected, replay x10, inclusive total and duplicated refund",
    );
    for (const stale of ["refund", "timeout"]) {
      const user = await makeCoach();
      const order = await checkout(user.usr.id, {
        ...upgrade,
        key: randomUUID(),
      });
      const event = await receipt(order.orderId);
      if (stale === "refund")
        await settle(
          { ...user.event, refunded_amount: usd(10) },
          "refund.updated",
        );
      else {
        const q = await prisma.checkoutEvent.findFirstOrThrow({
          where: { attempt: { orderId: order.orderId }, kind: quoteKind },
        });
        const value = JSON.parse(q.detail!);
        value.at -= 31 * 60000;
        await prisma.checkoutEvent.update({
          where: { id: q.id },
          data: { detail: JSON.stringify(value) },
        });
      }
      await settle(event, "payment.succeeded");
      const row = await prisma.checkoutAttempt.findFirstOrThrow({
        where: { orderId: order.orderId },
      });
      assert.equal(row.status, "review");
      assert.equal(
        (await getActiveSubscription(user.usr.id))?.plan.tier,
        "COACH",
      );
      assert.equal(
        await prisma.checkoutEvent.count({
          where: { kind: spendKind, attemptId: row.id },
        }),
        0,
      );
    }
    console.log(
      "PASS changed refund or expired quote leaves existing Coach and spends no credit",
    );
  } finally {
    delete process.env.WHOP_UPGRADES_ENABLED;
  }
  // Dedicated fixtures in whop_test. The network stub serves the canonical receipt.
  const { id: auditId } = await create();
  const who = { userId: auditId };
  const terms = () =>
    prisma.subscription.findMany({
      where: who,
      orderBy: { startedAt: "asc" },
      select: { id: true, status: true, startedAt: true, expiresAt: true },
    });
  const counts = (kind: string) =>
    prisma.billingNotice.count({ where: { ...who, kind } });
  const send = async (kind: string, data: unknown) => {
    const ev = signed(kind, data)();
    assert(ev);
    await queue(ev);
    const saved = await prisma.checkoutEvent.findUniqueOrThrow({
      where: { fingerprint: ev.fingerprint },
    });
    assert(saved.processedAt && !saved.retries && saved.attemptId, kind);
  };
  const paidFixture = async (slug: string) => {
    const order = await checkout(auditId, { key: randomUUID(), slug });
    const pay = await receipt(order.orderId);
    const member = { id: "mem_" + order.orderId, metadata: pay.metadata };
    const withPayment = { ...member, payment_id: pay.id };
    const attempt = () =>
      prisma.checkoutAttempt.findFirstOrThrow({
        where: { orderId: order.orderId },
      });
    payments.set(pay.id, pay);
    return { pay, member, withPayment, attempt };
  };
  const one = await paidFixture("COACH_30D");
  for (const [kind, status, expected] of [
    ["payment.pending", "pending", "pending"],
    ["payment.failed", "void", "failed"],
  ] as const) {
    payments.set(one.pay.id, { ...one.pay, status });
    await send(kind, one.pay);
    assert.equal((await one.attempt()).status, expected);
    assert.equal((await terms()).length, 0);
  }
  await send("membership.activated", one.member);
  assert.equal((await terms()).length, 0);
  payments.set(one.pay.id, one.pay);
  await send("payment.succeeded", one.pay);
  const firstTerms = await terms();
  assert.equal(firstTerms.length, 1);
  assert.equal(+firstTerms[0].expiresAt - +firstTerms[0].startedAt, 30 * day);
  await send("membership.activated", one.withPayment);
  await send("membership.deactivated", one.member);
  assert.deepEqual(await terms(), firstTerms);
  const { cancellationChange, cancelFlag, retryDelay } = await import(
    "../src/server/payments/whop/events"
  );
  for (const flag of [true, false]) {
    const ev = signed(cancellationChange, {
      ...one.withPayment,
      cancel_at_period_end: flag,
      metadata: { email: "private@example.invalid" },
    })();
    const before = await one.attempt();
    await Promise.all([queue(ev), queue(ev)]);
    const rows = await prisma.checkoutEvent.findMany({
      where: { fingerprint: ev.fingerprint },
    });
    assert.equal(rows.length, 1);
    assert(rows[0].processedAt && !rows[0].attemptId && !rows[0].retries);
    assert.equal(cancelFlag(rows[0].kind, rows[0].detail), flag);
    assert.deepEqual(JSON.parse(rows[0].detail!), {
      object: one.member.id,
      cancelAtPeriodEnd: flag,
      action: "audit_only",
    });
    assert.deepEqual(await one.attempt(), before);
    assert.deepEqual(await terms(), firstTerms);
  }
  console.log(
    "PASS audit-only cancel flag true/false, duplicate, no receipt lookup or access change",
  );
  const transient = signed("payment.succeeded", one.pay)();
  const errors: string[] = [];
  const log = console.error;
  try {
    console.error = (...args: unknown[]) => {
      errors.push(JSON.stringify(args));
    };
    payments.set(one.pay.id, { ...one.pay, status: "pending" });
    const start = Date.now();
    await queue(transient);
    const where = { fingerprint: transient.fingerprint };
    const queued = await prisma.checkoutEvent.findUniqueOrThrow({ where });
    assert(
      !queued.processedAt && queued.retryAt && +queued.retryAt >= start + 15000,
    );
    assert.equal(queued.retries, 1);
    assert.equal(errors.length, 1);
    assert(
      errors[0].includes(queued.id) &&
        !errors[0].includes(one.pay.id) &&
        !errors[0].includes("@"),
    );
    assert.equal(retryDelay(1), 30000);
    assert.equal(retryDelay(20), 3600000);
    payments.set(one.pay.id, one.pay);
    await dispatch(queued.id);
    const recovered = await prisma.checkoutEvent.findUniqueOrThrow({ where });
    assert(
      recovered.processedAt && !recovered.retryAt && recovered.retries === 1,
    );
    assert.deepEqual(await terms(), firstTerms);
  } finally {
    console.error = log;
  }
  console.log(
    "PASS controlled failure, sanitized monitoring log, backoff, recovery and preserved audit history",
  );
  const two = await paidFixture("COACH_90D");
  const success = signed("payment.succeeded", two.pay)();
  const activation = signed("membership.activated", two.withPayment)();
  await Promise.all([
    queue(success),
    queue(activation),
    queue(success),
    queue(activation),
    send("membership.activated", two.member),
    send("payment.succeeded", two.pay),
  ]);
  for (const ev of [success, activation]) {
    const rows = await prisma.checkoutEvent.findMany({
      where: { fingerprint: ev.fingerprint },
    });
    assert.equal(rows.length, 1);
    assert(rows[0].processedAt && !rows[0].retries && rows[0].attemptId);
  }
  const renewed = await terms();
  assert.equal(renewed.length, 2);
  assert.deepEqual(renewed[0], firstTerms[0]);
  assert.equal(+renewed[1].startedAt, +renewed[0].expiresAt);
  assert.equal(+renewed[1].expiresAt, +renewed[0].startedAt + 120 * day);
  for (let i = 0; i < 5; i++)
    await Promise.all([
      send("membership.activated", two.withPayment),
      send("payment.succeeded", two.pay),
    ]);
  assert.deepEqual(await terms(), renewed);
  assert.equal(await counts("paid"), 2);
  assert.equal(await counts("activated"), 1);
  assert.equal(await counts("renewed"), 1);
  console.log(
    "PASS concurrent success+activated, same ID and 10 fresh deliveries, 2 paid, 1 activation, 1 renewal, 120 days",
  );
  const dispute = { id: "dp_" + randomUUID(), payment: { id: two.pay.id } };
  await send("dispute.created", { ...dispute, status: "needs_response" });
  assert.equal((await two.attempt()).dispute, "needs_response");
  await send("dispute.updated", { ...dispute, status: "won" });
  assert.equal((await two.attempt()).dispute, "won");
  assert.deepEqual(await terms(), renewed);
  const refundEvent = { id: "ref_" + randomUUID(), payment_id: two.pay.id };
  payments.set(two.pay.id, { ...two.pay, refunded_amount: usd(5) });
  await send("refund.created", refundEvent);
  assert.equal((await two.attempt()).status, "partial_refund");
  assert.deepEqual(await terms(), renewed);
  payments.set(two.pay.id, { ...two.pay, refunded_amount: usd(129) });
  await send("refund.updated", refundEvent);
  await send("refund.updated", refundEvent);
  payments.set(two.pay.id, two.pay);
  await send("payment.succeeded", two.pay);
  await send("membership.activated", two.withPayment);
  const finalTerms = await terms();
  assert.equal(finalTerms.length, 2);
  assert.deepEqual(finalTerms[0], firstTerms[0]);
  assert.equal(finalTerms[1].status, "CANCELED");
  assert.equal(await counts("refunded"), 1);
  assert.equal(await counts("partial_refund"), 1);
  console.log(
    "PASS dispute create/update, partial/full refund and replay, no resurrection or extra notices",
  );
  const { billingEmail, billingKinds } = await import(
    "../src/server/payments/whop/notices"
  );
  const mailUser = await create();
  const mailWho = { userId: mailUser.id };
  await prisma.billingNotice.createMany({
    data: billingKinds.map((kind) => ({
      id: randomUUID(),
      ...mailWho,
      kind,
      dueAt: new Date(),
    })),
  });
  const captured = new Set<string>();
  const sink: Parameters<typeof deliver>[0] = async (msg) => {
    if (msg.to === mailUser.email) {
      const kind = billingKinds.find(
        (k) => billingEmail(k).subject === msg.subject,
      );
      assert(kind && !captured.has(kind));
      assert(
        msg.text?.includes("https://inguardy.com/premium") &&
          msg.html.includes('dir="rtl"'),
      );
      assert(
        msg.html.includes("https://inguardy.com/premium") &&
          !msg.html.includes("@"),
      );
      captured.add(kind);
    }
    return { messageId: randomUUID(), statusCode: 250 };
  };
  for (let i = 0; i < 12 && captured.size < 6; i++) await deliver(sink);
  await deliver(sink);
  assert.equal(captured.size, 6);
  assert.equal(
    await prisma.billingNotice.count({ where: { ...mailWho, mail: "sent" } }),
    6,
  );
  const errorId = randomUUID();
  await prisma.billingNotice.create({
    data: { id: errorId, ...mailWho, kind: "failed", dueAt: new Date() },
  });
  await deliver(async () => ({ messageId: null, statusCode: 550 }));
  assert.equal(
    (await prisma.billingNotice.findUniqueOrThrow({ where: { id: errorId } }))
      .mail,
    "delivery_review",
  );
  console.log(
    "PASS 6 bilingual templates, HTML and text, mock outbox once, simulated SMTP rejection, no external send",
  );
}
run()
  .catch((e) => {
    console.error(
      e.name,
      e.code,
      e.stack
        ?.split("\n")
        .filter((s: string) => s.includes("whop-integration.ts"))
        .slice(0, 2),
    );
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
