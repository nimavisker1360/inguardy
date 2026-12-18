import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { parse } from "lossless-json";
import { authenticate, readBody } from "./webhook";
import { configuration } from "./config";
import { checkoutInput } from "./checkout";
import { paymentId, money, lookup, preflight, checkMerchant } from "./client";

test("signature, recursive canonical order, malformed body, replay fingerprint and large IDs", async () => {
  const secret = randomUUID();
  const ref =
    randomUUID().replaceAll("-", "") + "_" + randomUUID().replaceAll("-", "");
  const canonical =
    '{"a":{"nested":{"a":1,"b":2}},"order_id":"' +
    ref +
    '","payment_id":12345678901234567890,"payment_status":"waiting"}';
  const raw = canonical.replace('"a":1,"b":2', '"b":2,"a":1');
  const signature = createHmac("sha512", secret)
    .update(canonical)
    .digest("hex");
  const event = authenticate(raw, signature, secret);
  assert.equal(event.id, "12345678901234567890");
  assert.deepEqual(authenticate(canonical, signature, secret), event);
  for (const s of [null, "wrong", "0".repeat(128)])
    assert.throws(() => authenticate(raw, s, secret));
  assert.throws(() => authenticate("{", signature, secret));
  assert.throws(() =>
    authenticate(raw.replace("waiting", "finished"), signature, secret),
  );
  await assert.rejects(
    readBody(
      new Request("http://localhost", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: raw,
      }),
      10,
    ),
    /too_large/,
  );
  assert.equal(
    paymentId(parse("9999999999999999999999")),
    "9999999999999999999999",
  );
  assert.equal(
    money(parse("0.123456789123456789")).toFixed(),
    "0.123456789123456789",
  );
});
test("untrusted fields, forged prices and coupons are rejected", () => {
  const ok = {
    planId: "one",
    billingPeriod: "yearly",
    couponCode: null,
    idempotencyKey: randomUUID(),
  };
  assert.ok(checkoutInput.safeParse(ok).success);
  for (const k of [
    "price_amount",
    "price",
    "couponCode",
    "userId",
    "address",
    "status",
    "payout_address",
    "discount",
  ])
    assert.equal(
      checkoutInput.safeParse({ ...ok, [k]: "forged" }).success,
      false,
    );
});
test("GET retries, unsupported coin, malformed amount and 429 cooldown", async () => {
  const config = {
    apiKey: randomUUID(),
    secret: randomUUID(),
    base: "https://provider.example.invalid/v1",
    environment: "sandbox",
    callback: "https://example.invalid/ipn",
    enabled: true,
    fixed: true,
  };
  const original = global.fetch;
  let requests = 0;
  try {
    global.fetch = async () => {
      requests++;
      if (requests === 1) throw new Error("timeout");
      return Response.json({ payment_id: "123" });
    };
    assert.equal((await lookup(config, "123")).payment_id, "123");
    assert.equal(requests, 2);
    global.fetch = async (url) =>
      Response.json(
        String(url).endsWith("/status")
          ? { message: "OK" }
          : { currencies: ["usdterc20"] },
      );
    await assert.rejects(preflight(config, money("15")), /unsupported/);
    global.fetch = async (url, init) => {
      assert.equal(init?.method, "GET");
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/status")) return Response.json({ message: "OK" });
      if (path.endsWith("/min-amount"))
        return Response.json({
          currency_from: "usdttrc20",
          fiat_equivalent: "4.75",
          min_amount: "4.76",
        });
      if (path.endsWith("/estimate"))
        return Response.json({
          currency_from: "usd",
          currency_to: "usdttrc20",
          amount_from: "15",
          estimated_amount: "15.125",
        });
      return Response.json({ currencies: ["usdttrc20"] });
    };
    assert.deepEqual(await checkMerchant(config, money("15")), {
      minimumUSDT: "4.76",
      estimateUSDT: "15.125",
      priceUSD: "15.00",
    });
    assert.throws(() => money("-1"));
    assert.throws(() => money("1e-19"));
    global.fetch = async () => {
      requests++;
      return new Response(null, { status: 429 });
    };
    await assert.rejects(lookup(config, "123"), /rate_limit/);
    await assert.rejects(lookup(config, "123"), /rate_limit/);
    assert.equal(requests, 3);
  } finally {
    global.fetch = original;
  }
});
test("credentials, disabled state, origin and sandbox isolation", () => {
  const original = process.env;
  try {
    process.env = {
      ...original,
      NODE_ENV: "development",
      BETTER_AUTH_URL: "https://sandbox.example.invalid",
      NOWPAYMENTS_ENV: "sandbox",
      NOWPAYMENTS_API_BASE_URL: "",
      NOWPAYMENTS_IPN_CALLBACK_URL: "",
      NOWPAYMENTS_IPN_SECRET: "",
      NOWPAYMENTS_API_KEY: randomUUID(),
      NOWPAYMENTS_ENABLED: "false",
    };
    assert.equal(configuration(), null);
    process.env.NOWPAYMENTS_IPN_SECRET = randomUUID();
    assert.equal(configuration()?.enabled, false);
    process.env.NOWPAYMENTS_ENABLED = "true";
    assert.equal(configuration()?.enabled, true);
    process.env.NOWPAYMENTS_API_BASE_URL = "https://api.nowpayments.io/v1";
    assert.equal(configuration(), null);
    process.env.NOWPAYMENTS_API_BASE_URL = "";
    process.env.BETTER_AUTH_URL = "https://inguardy.com";
    assert.equal(configuration(), null);
    process.env = {
      ...process.env,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://sandbox.example.invalid",
    };
    assert.equal(configuration(), null);
    process.env.BETTER_AUTH_URL = "https://inguardy.com";
    process.env.NOWPAYMENTS_ENV = "production";
    process.env.NOWPAYMENTS_API_BASE_URL = "https://api.nowpayments.io/v1";
    assert.equal(configuration()?.enabled, true);
    assert.equal(
      configuration()?.callback,
      "https://inguardy.com/api/payments/nowpayments/ipn",
    );
    process.env.NOWPAYMENTS_API_BASE_URL = "https://other.invalid/v1";
    assert.equal(configuration(), null);
  } finally {
    process.env = original;
  }
});
