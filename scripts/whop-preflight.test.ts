import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { account } from "../src/server/payments/whop/catalog";
import {
  proposal,
  isTester,
  matchesTrial,
} from "../src/server/payments/whop/preflight";
import {
  billingEmail,
  billingKinds,
} from "../src/server/payments/whop/notices";
import {
  cancellationChange,
  decode,
  cancelFlag,
} from "../src/server/payments/whop/events";

test("Preflight requires verified, undeleted original account with both stable ID and email", () => {
  const user = {
    id: "fixture",
    email: "qa@example.invalid",
    loginDeletedAt: null,
    emailVerified: true,
  };
  const digest = createHash("sha256")
    .update(user.id + "\n" + user.email)
    .digest("hex");
  assert.equal(isTester(user, digest), true);
  assert.equal(isTester(user), false);
  for (const u of [
    null,
    { ...user, id: "admin" },
    { ...user, email: "other@example.invalid" },
    { ...user, emailVerified: false },
    { ...user, loginDeletedAt: new Date() },
  ])
    assert.equal(isTester(u, digest), false);
});
test("Only exact hidden one-time test variant with one available unit can pass preview", () => {
  const ref = { id: "plan_fixture", product: "prod_fixture" };
  const plan = {
    ...proposal,
    id: ref.id,
    product: { id: ref.product },
    account: { id: account },
    initial_price_due: { amount: "1.00", currency: "usd" },
  };
  assert(matchesTrial(plan, ref));
  for (const change of [
    { id: "x" },
    { account: { id: "x" } },
    { product: null },
    { visibility: "visible" },
    { initial_price: 2 },
    { initial_price_due: { currency: "usd", amount: "0.99" } },
    { currency: "eur" },
    { billing_type: "renewal" },
    { unlimited_stock: true },
    { stock: 0 },
    { stock: 2 },
    { trial_period_days: 3 },
    { renewal_price: 1 },
    { allow_multiple_quantity: true },
  ])
    assert(!matchesTrial({ ...plan, ...change }, ref));
});
test("All six mail templates have distinct subjects, bilingual HTML, plain text and safe billing URL", () => {
  const titles = [
    "Payment successful",
    "Subscription activated",
    "Subscription renewed",
    "Payment failed",
    "Payment refunded",
    "Subscription expired",
  ];
  billingKinds.forEach((k, i) => {
    const m = billingEmail(k);
    assert.equal(m.subject, "Inguardy · " + titles[i]);
    assert(m.html.includes(titles[i]) && m.text.includes(titles[i]));
    assert.match(m.html, /lang="fa" dir="rtl"/);
    assert.match(m.text, /[\u0600-\u06ff]/);
    assert.match(m.html, /<a href="https:\/\/inguardy.com\/premium">/);
    assert(m.text.endsWith("https://inguardy.com/premium"));
  });
});
test("Signed membership cancellation changes are audit only, reject tampering and stale requests", () => {
  const key = randomUUID(),
    id = "msg_" + randomUUID();
  const body = JSON.stringify({
    id,
    account_id: account,
    type: cancellationChange,
    data: {
      id: "mem_test",
      payment_id: "pay_unrelated",
      cancel_at_period_end: false,
      metadata: { inguardy_attempt: "private" },
    },
  });
  const sign = (offset = 0) => {
    const timestamp = String(Math.floor(Date.now() / 1000) + offset);
    return {
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature":
        "v1," +
        createHmac("sha256", key)
          .update([id, timestamp, body].join("."))
          .digest("base64"),
    };
  };
  const verified = decode(body, sign(), key)!;
  assert.equal(cancelFlag(verified.kind, verified.detail), false);
  assert.equal(cancelFlag("payment.succeeded", verified.detail), null);
  assert(!/pay_unrelated|private/.test(verified.detail));
  assert.throws(() => decode(body + " ", sign(), key));
  assert.throws(() => decode(body, sign(600), key));
  assert.throws(() => decode(body, sign(-600), key));
  assert.throws(() => decode(body, sign(), randomUUID()));
});
