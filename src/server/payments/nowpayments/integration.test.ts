import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma as db } from "@/lib/prisma";
import { activatePayment } from "../activate-payment";
import { checkout } from "./checkout";
import { enqueue } from "./webhook";
import { batch, notices, recheck } from "./reconciliation";
import { verify } from "./verification";
import { configuration } from "./config";
import { addDays } from "@/lib/payment-period";

const isolated = process.env.NP_TEST_DATABASE;
test(
  "isolated PostgreSQL: order, webhook, concurrent workers, atomic fulfillment and renewal",
  { skip: !isolated },
  async (t) => {
    assert.equal(isolated, process.env.DATABASE_URL);
    const url = new URL(isolated!);
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.pathname, "/np_isolated");
    assert.equal(url.search, "");
    const original = process.env;
    const secret = randomUUID();
    process.env = {
      ...original,
      NODE_ENV: "test",
      BETTER_AUTH_URL: "https://testing.example.invalid",
      NOWPAYMENTS_ENV: "sandbox",
      NOWPAYMENTS_API_BASE_URL: "",
      NOWPAYMENTS_IPN_CALLBACK_URL: "",
      NOWPAYMENTS_ENABLED: "true",
      NOWPAYMENTS_API_KEY: randomUUID(),
      NOWPAYMENTS_IPN_SECRET: secret,
    };
    const user = await db.user.create({
      data: { name: "Checkout test", email: randomUUID() + "@example.invalid" },
    });
    const userId = user.id;
    const plan = async (days: number) =>
      db.plan.create({
        data: {
          name: "Test " + days,
          slug: randomUUID(),
          priceUSDT: "15.25",
          durationDays: days,
        },
      });
    const monthly = await plan(30),
      annual = await plan(365),
      quarter = await plan(90);
    const trial = await db.subscription.create({
      data: {
        userId,
        planId: monthly.id,
        status: "TRIAL",
        startedAt: new Date(),
        expiresAt: addDays(new Date(), 5),
      },
    });
    const args = (p = monthly) => ({
      planId: p.id,
      billingPeriod: p.durationDays,
      idempotencyKey: randomUUID(),
    });
    const load = (id: string) =>
      db.checkoutAttempt.findUniqueOrThrow({
        where: { id },
        include: { order: true },
      });
    let calls = 0,
      timeout = false,
      early = false,
      notified = 0,
      minimum = "1";
    const mail = async ({ to }: { to: unknown }) => {
      if (to === user.email) notified++;
      return { messageId: null, statusCode: 250 };
    };
    const remote = new Map<string, Record<string, string>>();
    const event = (p: Record<string, string>, status = "finished") => {
      const body = JSON.stringify({
        order_id: p.order_id,
        payment_id: p.payment_id,
        payment_status: status,
      });
      return enqueue(
        new Request("https://testing.example.invalid/ipn", {
          method: "POST",
          body,
          headers: {
            "Content-Type": "application/json",
            "x-nowpayments-sig": createHmac("sha512", secret)
              .update(body)
              .digest("hex"),
          },
        }),
      );
    };
    const initialFetch = global.fetch;
    global.fetch = async (url, options) => {
      const path = String(url);
      assert.ok(path.startsWith("https://api-sandbox.nowpayments.io/v1/"));
      if (path.endsWith("/status")) return Response.json({ message: "OK" });
      if (path.includes("min-amount"))
        return Response.json({
          currency_from: "usdttrc20",
          fiat_equivalent: minimum,
          min_amount: "1",
        });
      if (path.endsWith("/payment")) {
        calls++;
        const data = JSON.parse(String(options?.body));
        assert.equal(data.price_amount, 15.25);
        assert.equal(data.is_fixed_rate, true);
        assert.equal(data.pay_currency, "usdttrc20");
        assert.ok(!data.payout_address);
        const p = {
          payment_id: Date.now() + "" + calls + "000000",
          order_id: data.order_id,
          price_amount: "15.25",
          price_currency: "usd",
          network: "trx",
          pay_currency: "usdttrc20",
          pay_amount: "15.250001",
          pay_address: "TNDFkiSmBQorNFacb3735q8MnT29sn8BLn",
          payment_status: "waiting",
          actually_paid: "0",
          expiration_estimate_date: new Date(Date.now() + 600000).toISOString(),
        };
        remote.set(p.payment_id, p);
        if (early) await event(p, "waiting");
        if (timeout) throw new Error("timeout");
        return Response.json(p);
      }
      if (path.includes("/payment/"))
        return Response.json(remote.get(path.split("/").pop()!) ?? {});
      return Response.json({ currencies: ["usdttrc20"] });
    };
    try {
      const input = args();
      await assert.rejects(
        checkout(userId, { ...input, billingPeriod: "yearly" }),
      );
      const ids = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          checkout(userId, i % 2 ? input : args()),
        ),
      );
      const id = ids[0];
      assert.equal(new Set(ids).size, 1);
      assert.equal(calls, 1);
      const a = await load(id);
      assert.equal(a.status, "waiting");
      assert.equal(a.expected?.toFixed(), "15.250001");
      assert.equal(await checkout(userId, args()), id);
      assert.equal(await db.payment.count({ where: { userId } }), 0);
      const p = remote.get(a.providerId!)!;
      const finished = (v: typeof p) =>
        Object.assign(v, {
          payment_status: "finished",
          actually_paid: v.pay_amount,
          outcome_amount: "14",
        });
      finished(p);
      for (const [fields, review] of [
        [{ pay_currency: "btc" }, "network"],
        [{ network: "eth" }, "network"],
        [{ price_amount: "1" }, "price"],
        [{ pay_amount: "20" }, "quote"],
        [{ order_id: "other" }, "identity"],
        [{ payment_id: "13" }, "identity"],
        [{ actually_paid: "15.25" }, "underpaid"],
        [{ actually_paid: "15.250002" }, "overpaid"],
        [{ payment_status: "unknown" }, "unknown_status"],
        [{ payment_status: "refunded" }, "refunded"],
        [{ is_fixed_rate: false }, "rate"],
      ] as const)
        await t.test(review + " " + Object.keys(fields)[0], () =>
          assert.equal(
            verify(a, { ...p, ...fields }, configuration()!, new Date()).review,
            review,
          ),
        );
      const expired = new Date(Date.now() - 60000);
      assert.equal(
        verify({ ...a, expiresAt: expired }, p, configuration()!, new Date())
          .review,
        "late",
      );
      assert.equal(
        verify(
          {
            ...a,
            expiresAt: expired,
            detectedAt: new Date(expired.getTime() - 1000),
          },
          p,
          configuration()!,
          new Date(),
        ).review,
        null,
      );
      process.env.NOWPAYMENTS_ENABLED = "false";
      await assert.rejects(checkout(userId, args()), /disabled/);
      await Promise.all([
        batch(mail),
        ...Array.from({ length: 10 }, async () => {
          await event(p);
          await recheck(id, true);
        }),
      ]);
      await Promise.all([notices(mail), notices(mail)]);
      assert.equal(notified, 1);
      assert.equal(
        await db.checkoutEvent.count({ where: { attemptId: id, kind: "ipn" } }),
        1,
      );
      assert.equal(
        await db.checkoutEvent.count({
          where: { attemptId: id, kind: "fulfilled" },
        }),
        1,
      );
      const first = await db.subscription.findFirstOrThrow({
        where: { userId, status: "ACTIVE" },
      });
      assert.deepEqual(first.expiresAt, addDays(first.startedAt, 30));
      assert.equal(
        await db.subscription.count({ where: { userId, status: "ACTIVE" } }),
        1,
      );
      assert.equal(
        (await db.subscription.findUniqueOrThrow({ where: { id: trial.id } }))
          .status,
        "CANCELED",
      );
      const revenue = await db.checkoutOrder.aggregate({
        where: { userId, fulfilledAt: { not: null } },
        _sum: { total: true },
        _count: true,
      });
      assert.equal(revenue._count, 1);
      assert.equal(revenue._sum.total?.toFixed(), "15.25");
      await event(p, "waiting");
      await recheck(id, true);
      assert.equal((await load(id)).status, "finished");
      process.env.NOWPAYMENTS_ENABLED = "true";
      assert.equal(await checkout(userId, input), id);
      const [b, d] = await Promise.all([
        checkout(userId, args(annual)),
        checkout(userId, args(quarter)),
      ]);
      for (const x of [b, d])
        finished(remote.get((await load(x)).providerId!)!);
      await Promise.all([recheck(b), recheck(d)]);
      const subs = await db.subscription.findMany({
        where: { userId, status: "ACTIVE" },
        orderBy: { startedAt: "asc" },
      });
      assert.equal(subs.length, 3);
      assert.deepEqual(subs[1].startedAt, first.expiresAt);
      assert.deepEqual(subs[2].startedAt, subs[1].expiresAt);
      assert.deepEqual(subs[2].expiresAt, addDays(first.expiresAt, 455));
      const other = await checkout(userId, args());
      const v = remote.get((await load(other)).providerId!)!;
      v.payment_status = "expired";
      await recheck(other);
      assert.equal((await load(other)).status, "expired");
      const retry = await checkout(userId, args());
      assert.notEqual(other, retry);
      assert.equal((await load(other)).orderId, (await load(retry)).orderId);
      finished(v);
      await recheck(other, true);
      assert.equal((await load(other)).review, "late");
      const r = remote.get((await load(retry)).providerId!)!;
      r.payment_status = "partially_paid";
      r.actually_paid = "10";
      await recheck(retry);
      assert.equal((await load(retry)).status, "partially_paid");
      assert.equal((await load(retry)).order.fulfilledAt, null);
      finished(r);
      const originalTransaction = db.$transaction.bind(db);
      Object.assign(db, {
        $transaction: (
          fn: (tx: Prisma.TransactionClient) => Promise<unknown>,
        ) =>
          originalTransaction(async (tx) => {
            await fn(tx);
            throw new Error("rollback");
          }),
      });
      try {
        assert.equal(await recheck(retry, true), false);
      } finally {
        Object.assign(db, { $transaction: originalTransaction });
      }
      assert.equal((await load(retry)).order.fulfilledAt, null);
      assert.equal(
        await db.subscription.count({ where: { userId, status: "ACTIVE" } }),
        3,
      );
      assert.ok(await recheck(retry, true));
      assert.equal((await load(retry)).status, "finished");
      r.payment_status = "refunded";
      await recheck(retry, true);
      assert.equal((await load(retry)).status, "refunded");
      assert.equal((await load(retry)).review, "refunded");
      minimum = "50";
      await assert.rejects(checkout(userId, args(annual)), /minimum/);
      minimum = "1";
      timeout = true;
      const lost = await checkout(userId, args(annual));
      const count = calls;
      assert.equal((await load(lost)).status, "uncertain");
      assert.equal(await checkout(userId, args(annual)), lost);
      assert.equal(calls, count);
      const lostRemote = [...remote.values()].at(-1)!;
      await event(finished(lostRemote));
      await recheck(lost, true);
      assert.equal((await load(lost)).status, "finished");
      timeout = false;
      early = true;
      const earlyId = await checkout(userId, args(quarter));
      const pending = remote.get((await load(earlyId)).providerId!)!;
      pending.payment_status = "failed";
      await recheck(earlyId);
      assert.equal((await load(earlyId)).status, "failed");
      early = false;
      const resumed = await checkout(userId, args(quarter));
      finished(remote.get((await load(resumed)).providerId!)!);
      // Simulate a stopped worker that left a lease, with neither browser nor IPN.
      await db.checkoutAttempt.update({
        where: { id: resumed },
        data: {
          leaseUntil: new Date(Date.now() - 1000),
          nextCheck: new Date(1),
        },
      });
      await db.$disconnect();
      await batch(mail);
      assert.equal((await load(resumed)).status, "finished");
      assert.equal(
        await db.checkoutEvent.count({
          where: { attemptId: resumed, kind: "ipn" },
        }),
        0,
      );
      const manual = await db.payment.create({
        data: {
          userId,
          planId: monthly.id,
          amount: monthly.priceUSDT,
          walletAddress: randomUUID(),
          network: "ERC20",
          status: "UNDER_REVIEW",
        },
      });
      assert.equal((await activatePayment(manual.id)).kind, "confirmed");
      assert.equal((await activatePayment(manual.id)).kind, "alreadyConfirmed");
      const legacy = await db.payment.create({
        data: {
          userId,
          planId: monthly.id,
          amount: monthly.priceUSDT,
          walletAddress: randomUUID(),
          status: "PENDING",
          tronAddressIndex: Math.floor(Math.random() * 1000000000),
        },
      });
      assert.equal(
        (await activatePayment(legacy.id, "a".repeat(64))).kind,
        "confirmed",
      );
      assert.equal(
        (await activatePayment(legacy.id, "a".repeat(64))).kind,
        "alreadyConfirmed",
      );
      assert.equal((await activatePayment(id)).kind, "missing");
    } finally {
      global.fetch = initialFetch;
      process.env = original;
      await db.$disconnect();
    }
  },
);
