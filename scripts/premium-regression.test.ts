import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkoutSession,
  duration,
  formatAmount,
  readBilling,
} from "../src/lib/premium";
import { periods, pricing } from "../src/lib/billing";
const instant = "2026-12-14T17:00:00.000Z";
const current = {
  start: instant,
  end: "2027-01-13T17:00:00.000Z",
  status: "MANUAL",
  plan: "Pro Monthly",
  tier: null,
};
const legacy = {
  id: "fixture",
  amount: 29.5,
  name: "Pro Monthly",
  provider: "TRC20",
  status: "EXPIRED",
  date: instant,
  currency: "USDT",
};
const offer = {
  tier: "COACH",
  slug: "COACH_30D",
  durationDays: 30,
  name: "Inguardy Coach",
  enabled: true,
  price: 49,
  popular: false,
  methods: ["card", "crypto"],
  ...pricing(49, 30, 49),
};
const state = {
  enabled: true,
  plans: [offer],
  videos: 20,
  serverTime: instant,
  current,
  receipts: [legacy],
  expired: false,
  scheduled: null,
  notices: [],
};
test("preserves the original unit and precision of historical payments", () => {
  assert.equal(formatAmount(29.5, "USDT"), "29.50 USDT");
  assert.equal(formatAmount(0.00251, "btc"), "0.00251 BTC");
  assert.equal(formatAmount(5, " USDC "), "5 USDC");
  assert.equal(formatAmount(49, "usd"), "$49");
  assert.equal(formatAmount(1299, "USD"), "$1,299");
  assert.match(formatAmount(20, "USDT", true), /USDT/);
});
test("missing or malformed currency never invents USD or crashes", () => {
  for (const unit of ["", null, "$", "<html>", "۴۵۶"])
    assert.equal(formatAmount(10, unit), "10 —");
  for (const amount of [null, NaN, Infinity])
    assert.equal(formatAmount(amount, "usd"), "—");
});
test("old entitlements render without reassignment to a paid tier", () => {
  const parsed = readBilling(state, true);
  assert.deepEqual(parsed.current, current);
  assert.deepEqual(parsed.receipts, [legacy]);
  assert.equal(parsed.expired, false);
});
test("free, expired, anonymous and disabled are separate responses", () => {
  assert.equal(
    readBilling({ ...state, current: null, expired: instant }, true).current,
    null,
  );
  assert.equal(
    readBilling({ ...state, current: null, expired: undefined }, true).expired,
    undefined,
  );
  assert.equal(
    readBilling({ enabled: true, plans: [offer], videos: 20 }, false).enabled,
    true,
  );
  assert.equal(readBilling({ enabled: false }, true).enabled, false);
});
test("null optional arrays and old missing currency fields", () => {
  const parsed = readBilling(
    {
      ...state,
      plans: [{ ...offer, methods: null }],
      receipts: [{ ...legacy, currency: undefined }],
      notices: null,
    },
    true,
  );
  assert.deepEqual(parsed.plans[0].methods, []);
  assert.equal(parsed.receipts?.[0].currency, null);
});
test("untrusted or incomplete billing responses cannot enable checkout", () => {
  for (const data of [
    null,
    "",
    {},
    { ...state, current: undefined },
    { ...state, current: { ...current, end: "invalid" } },
    { ...state, current: { ...current, end: instant } },
    { ...state, plans: null },
    { ...state, plans: [null] },
    { ...state, plans: [offer, offer] },
    { ...state, plans: [{ ...offer, tier: "FULL_PATH" }] },
    { ...state, serverTime: undefined },
    { ...state, serverTime: "wrong" },
    { ...state, receipts: [null] },
  ])
    assert.throws(() => readBilling(data, true));
});
test("URL periods are canonical and invalid periods use the standard selection", () => {
  for (const days of periods) assert.equal(duration(String(days)), days);
  for (const raw of [undefined, null, "60", "-30", "30.0", " 30", "30foo", "0"])
    assert.equal(duration(raw), 180);
});
test("hosted checkout rejects another domain or a different session", () => {
  const x = { orderId: "fixture", sessionId: "ch_valid" };
  for (const purchaseUrl of [
    "https://whop.com.invalid/checkout/ch_valid/",
    "https://whop.com/checkout/ch_other/",
    "https://whop.com/checkout/ch_valid/?redirect=bad",
  ])
    assert(!checkoutSession.safeParse({ ...x, purchaseUrl }).success);
});
test("checkout session IDs must be present and cannot inject URL fields", () => {
  for (const orderId of [null, "", "a&days=90", "x?x", "x/1"])
    assert(
      !checkoutSession.safeParse({
        orderId,
        sessionId: "ch_fixture",
        purchaseUrl: "https://whop.com/checkout/ch_fixture/",
      }).success,
    );
  assert(
    checkoutSession.safeParse({
      orderId: "order_fixture",
      sessionId: "ch_fixture",
      purchaseUrl: "https://whop.com/checkout/ch_fixture/",
    }).success,
  );
});
