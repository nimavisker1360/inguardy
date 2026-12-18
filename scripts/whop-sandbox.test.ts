import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { test, afterEach } from "node:test";
import {
  configuration,
  checkConnection,
  createSession,
  SandboxPlanMismatch,
  options,
  type Quote,
} from "../src/server/payments/whop-sandbox/api";
import { SandboxStore } from "../src/server/payments/whop-sandbox/store";
import catalog from "../src/server/payments/whop-sandbox/catalog.json";
import { decode, dispatch } from "../src/server/payments/whop-sandbox/events";
import { day } from "../src/lib/billing";

const secret = randomUUID(),
  company = "biz_sandbox",
  key = randomUUID();
Object.assign(process.env, {
  WHOP_SANDBOX_API_KEY: key,
  WHOP_SANDBOX_COMPANY_ID: company,
  WHOP_SANDBOX_WEBHOOK_SECRET: secret,
  WHOP_SANDBOX_ENABLED: "true",
  WHOP_ENABLED: "true",
  WHOP_WEBHOOK_SECRET: randomUUID(),
  WHOP_API_KEY: randomUUID(),
});
const original = global.fetch;
afterEach(() => {
  global.fetch = original;
});
const q = { ...options[0], price: 49 },
  paid = Date.parse("2028-02-28T22:15:12Z");
const money = (amount: number) => ({
  currency: "usd",
  amount: amount.toFixed(2),
});
function event(
  type = "payment.succeeded",
  payment = "pay_a",
  signer: string = secret,
  age = 0,
) {
  const id = randomUUID(),
    ts = String(Math.floor(Date.now() / 1000) - age);
  const raw = JSON.stringify({
    id,
    type,
    account_id: company,
    data: type.startsWith("refund") || type.startsWith("dispute")
      ? { id: "rf_1", payment_id: payment }
      : { id: payment },
  });
  const signature = createHmac("sha256", signer)
    .update(id + "." + ts + "." + raw)
    .digest("base64");
  return decode(raw, {
    "webhook-id": id,
    "webhook-timestamp": ts,
    "webhook-signature": "v1," + signature,
  })!;
}
function fixture(plan: Quote = q, owner?: string) {
  const db = new SandboxStore(":memory:");
  db.launch(plan, { id: "local", session: "ch_1" }, owner);
  const p = {
    account_id: company,
    product_id: plan.product,
    variant_id: plan.variant,
    metadata: { inguardy_sandbox: "local" } as Record<string, string>,
    checkout_configuration_id: "ch_1",
    created_at: new Date().toISOString(),
    paid_at: new Date(paid).toISOString(),
    user: { id: "user_test" },
    payment_method_type: "card",
    currency: "usd",
    subtotal: money(plan.price),
    total: money(plan.price),
    status: "paid",
    substatus: "succeeded",
    refunded_amount: money(0),
  };
  let calls = 0;
  global.fetch = async (url, init) => {
    assert(
      String(url).startsWith(
        "https://sandbox-api.whop.com/api/v1/payments/pay_",
      ),
    );
    assert(new Headers(init?.headers).get("Authorization") === "Bearer " + key);
    assert.equal(init?.redirect, "error");
    calls++;
    return Response.json({ ...p, id: String(url).split("/").pop() });
  };
  const rows = () =>
    db.history().receipts as {
      payment: string;
      status: string;
      started: number | null;
      expires: number | null;
    }[];
  return { db, p, calls: () => calls, rows };
}
test("personal history is restricted to the account that opened the session", async () => {
  const { db, p } = fixture(q, "tester");
  await dispatch(db, event());
  assert.equal(db.personalReceipts("tester").length, 1);
  assert.deepEqual(db.personalReceipts("someone-else"), []);
  db.launch(q, { id: "admin-only", session: "ch_other" });
  p.metadata.inguardy_sandbox = "admin-only";
  p.checkout_configuration_id = "ch_other";
  await dispatch(db, event(undefined, "pay_b"));
  assert.equal(db.history().receipts.length, 2);
  const own = db.personalReceipts("tester");
  assert.equal(own.length, 1);
  assert(!JSON.stringify(own).includes("pay_a"));
  db.close();
});
test("sandbox refuses disabled or live credentials without switching production", () => {
  const live = process.env.WHOP_API_KEY;
  process.env.WHOP_SANDBOX_ENABLED = "false";
  assert.equal(configuration(), null);
  process.env.WHOP_SANDBOX_ENABLED = "true";
  process.env.WHOP_SANDBOX_API_KEY = live;
  assert.equal(configuration(), null);
  process.env.WHOP_SANDBOX_API_KEY = key;
  assert(configuration());
  assert.equal(process.env.WHOP_ENABLED, "true");
  assert(process.env.WHOP_API_KEY === live);
});
test("invalid signature, production signature and stale timestamp", () => {
  assert.throws(() => event(undefined, undefined, "invalid"));
  assert.throws(() =>
    event(undefined, undefined, process.env.WHOP_WEBHOOK_SECRET),
  );
  assert.throws(() => event(undefined, undefined, secret, 600));
});
test("all periods use exact UTC days across leap day", async () => {
  for (const plan of options) {
    const { db, rows } = fixture({ ...plan, price: 49 });
    assert(await dispatch(db, event()));
    assert.equal(rows()[0].started, paid);
    assert.equal(rows()[0].expires, paid + plan.days * day);
    db.close();
  }
});
test("checkout and return do not grant, 3DS challenge waits for verified success", async () => {
  const { db, p, rows } = fixture();
  assert.deepEqual(rows(), []);
  p.status = "pending";
  p.substatus = "pending";
  const d = event();
  assert.equal(await dispatch(db, d), false);
  assert.deepEqual(rows(), []);
  p.status = "paid";
  p.substatus = "succeeded";
  assert(await dispatch(db, d));
  assert.equal(rows()[0].status, "paid");
  db.close();
});
test("decline never grants", async () => {
  const { db, p, rows } = fixture();
  p.status = "open";
  p.substatus = "failed";
  assert(await dispatch(db, event("payment.failed")));
  assert.equal(rows()[0].status, "failed");
  assert.equal(rows()[0].expires, null);
  db.close();
});
test("simultaneous duplicate deliveries and separate success events grant once", async () => {
  const { db, calls, rows } = fixture();
  const d = event();
  await Promise.all([dispatch(db, d), dispatch(db, d)]);
  await dispatch(db, d);
  assert.equal(calls(), 1);
  await dispatch(db, event());
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].expires, paid + 30 * day);
  db.close();
});
test("renewal appends to active term and expired subscriptions start at payment", async () => {
  const { db, p, rows } = fixture();
  await dispatch(db, event());
  await dispatch(db, event(undefined, "pay_b"));
  assert.equal(
    rows().find((x) => x.payment === "pay_b")?.started,
    paid + 30 * day,
  );
  p.paid_at = new Date(paid + 70 * day).toISOString();
  await dispatch(db, event(undefined, "pay_c"));
  assert.equal(
    rows().find((x) => x.payment === "pay_c")?.expires,
    paid + 100 * day,
  );
  db.close();
});
test("partial, complete refund and late success", async () => {
  const { db, p, rows } = fixture();
  await dispatch(db, event());
  p.refunded_amount = money(10);
  await dispatch(db, event("refund.created"));
  assert.equal(rows()[0].status, "partial");
  p.refunded_amount = money(49);
  await dispatch(db, event("refund.created"));
  p.refunded_amount = money(0);
  await dispatch(db, event());
  assert.equal(rows()[0].status, "refunded");
  db.close();
});
test("wrong account, mismatched amount and wrong session ignored", async () => {
  const { db, p, rows } = fixture();
  p.account_id = "biz_other";
  await dispatch(db, event());
  p.account_id = company;
  p.subtotal = money(1);
  await dispatch(db, event());
  p.subtotal = money(49);
  p.checkout_configuration_id = "ch_other";
  await dispatch(db, event());
  assert.deepEqual(rows(), []);
  db.close();
});
test("redacted metadata still requires a matching session", async () => {
  const { db, p, rows } = fixture();
  p.metadata = {};
  p.checkout_configuration_id = "ch_missing";
  await dispatch(db, event());
  assert.deepEqual(rows(), []);
  p.checkout_configuration_id = "ch_1";
  await dispatch(db, event());
  assert.equal(rows()[0].status, "paid");
  db.close();
});
test("retired Coach IDs are receipt-only and still require the original checkout", async () => {
  const variant = catalog.COACH.retiredPlans[30][0];
  assert.equal(options.length, 8);
  assert.ok(!options.some((o) => o.variant === variant));
  const old = fixture({ ...q, variant });
  await dispatch(old.db, event());
  assert.equal(old.rows()[0].status, "paid");
  old.p.refunded_amount = money(49);
  await dispatch(old.db, event("refund.created"));
  assert.equal(old.rows()[0].status, "refunded");
  old.db.close();
  const current = fixture();
  current.p.variant_id = variant;
  await dispatch(current.db, event());
  assert.equal(current.rows().length, 0);
  current.db.close();
});
test("all previous Coach variants still accept their own receipts only", async () => {
  for (const variant of catalog.COACH.retiredPlans[30]) {
    assert(!options.some((o) => o.variant === variant));
    const { db, rows } = fixture({ ...q, variant });
    await dispatch(db, event());
    assert.equal(rows()[0].status, "paid");
    db.close();
  }
});
test("a wrong currency, product, card type or local order reference cannot settle", async () => {
  for (const patch of [
    { currency: "eur" },
    { subtotal: { ...money(49), currency: "eur" } },
    { product_id: "prod_other" },
    { payment_method_type: "crypto" },
    { metadata: { inguardy_sandbox: "other" } },
  ]) {
    const { db, p, rows } = fixture();
    Object.assign(p, patch);
    await dispatch(db, event());
    assert.deepEqual(rows(), []);
    db.close();
  }
});
test("pending, settlement, dispute and stale successes respect the latest state", async () => {
  const { db, rows } = fixture();
  await dispatch(db, event("payment.pending"));
  assert.deepEqual(rows(), []);
  await dispatch(db, event());
  const start = rows()[0].started;
  assert(start);
  await dispatch(db, event("dispute.created"));
  assert.equal(rows()[0].status, "disputed");
  await dispatch(db, event());
  assert.equal(rows()[0].status, "disputed");
  await dispatch(db, { ...event("dispute.updated"), resolution: "won" });
  assert.equal(rows()[0].status, "paid");
  assert.equal(rows()[0].started, start);
  db.close();
});
test("insufficient funds on the verified receipt cannot grant access", async () => {
  const { db, p, rows } = fixture();
  Object.assign(p, { status: "failed", substatus: "failed", decline_code: "insufficient_funds" });
  await dispatch(db, event("payment.failed"));
  assert.equal(rows()[0].status, "insufficient");
  assert.equal(rows()[0].started, null);
  db.close();
});
test("an incorrect price identifies the affected plan and blocks its checkout", async () => {
  const plans = options.map((o) => ({ ...o, price: 49 }));
  let mismatch = true;
  global.fetch = async (url, init) => {
    assert.equal(init?.method, "GET");
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/payments")) return Response.json({ data: [] });
    const p = plans.find((o) => path.endsWith("/" + o.variant))!;
    const price = mismatch && p.slug === "COACH_30D" ? 0 : p.price;
    return Response.json({
      id: p.variant, account: { id: company }, product: { id: p.product },
      currency: "usd", initial_price: price, initial_price_due: money(price),
      billing_type: "one_time", expiration_days: p.days, release_method: "buy_now",
      unlimited_stock: true, effective_payment_method_configuration: { enabled: ["card"] },
      purchase_url: "https://sandbox.whop.com/checkout/" + p.variant,
    });
  };
  const failed = (e: unknown) => e instanceof SandboxPlanMismatch && e.slug === "COACH_30D";
  await assert.rejects(checkConnection(plans), failed);
  await assert.rejects(createSession(q, "personal"), failed);
  mismatch = false;
  await checkConnection(plans);
});
test("only sandbox URLs are accepted, no fallback on denied scope", async () => {
  let mode = "normal";
  const returnPaths: string[] = [];
  const plan = {
    id: q.variant,
    account: { id: company },
    product: { id: q.product },
    currency: "usd",
    initial_price: 49,
    initial_price_due: money(49),
    billing_type: "one_time",
    expiration_days: 30,
    release_method: "buy_now",
    visibility: "hidden",
    unlimited_stock: true,
    effective_payment_method_configuration: { enabled: ["card"] },
    purchase_url: "https://sandbox.whop.com/checkout/" + q.variant,
  };
  global.fetch = async (url, init) => {
    assert.equal(new URL(String(url)).hostname, "sandbox-api.whop.com");
    if (!init?.body) return Response.json(plan);
    const body = JSON.parse(String(init.body));
    assert.equal(body.variant_id, q.variant);
    returnPaths.push(new URL(body.redirect_url).pathname);
    assert(!body.metadata.inguardy_attempt);
    if (mode === "denied")
      return Response.json(
        { error: { message: "missing checkout_configuration:create" } },
        { status: 403 },
      );
    return Response.json({
      id: "ch_1",
      variant: plan,
      metadata: body.metadata,
      account_id: company,
      purchase_url:
        "https://" +
        (mode === "normal" ? "sandbox." : "") +
        "whop.com/checkout/ch_1/",
    });
  };
  assert.equal((await createSession(q)).session, "ch_1");
  await createSession(q, "personal");
  assert.deepEqual(returnPaths, ["/admin/payments/whop-sandbox", "/premium"]);
  mode = "unsafe";
  await assert.rejects(createSession(q));
  mode = "denied";
  await assert.rejects(createSession(q));
});

test("signed replay x10 and distinct event IDs for one provider payment preserve one grant and one confirmation", async () => {
  const {db,p,calls}=fixture(q,"qa-owner");
  p.paid_at=new Date().toISOString();
  const d=event();
  try{
    assert(await dispatch(db,d));
    const first=db.summary("qa-owner");
    for(let n=0;n<10;n++)assert(await dispatch(db,d));
    assert.equal(calls(),1);
    await Promise.all([dispatch(db,event()),dispatch(db,event())]);
    assert.equal(db.summary("qa-owner").end,first.end);
    assert.deepEqual(db.auditCounts("local"),{payments:1,grants:1,confirmations:1,sources:0,spent:0,duplicates:10});
    assert.throws(()=>db.replay("wrong",d.payment));
  }finally{db.close()}
});
test("tax-inclusive receipt data is stable through late failure and disputed state",async()=>{
  const {db,p}=fixture(q,"qa-owner");
  const purchase=Date.now();
  Object.assign(p,{paid_at:new Date(purchase).toISOString(),total:money(53.90),tax_amount:money(4.90),tax_behavior:"exclusive"});
  try{
    await dispatch(db,event());
    assert.equal(db.grant("local")?.tax,490);
    assert.equal(db.grant("local")?.total,5390);
    await dispatch(db,event("payment.failed"));
    assert.equal(db.timeline("qa-owner")[0].status,"paid");
    await dispatch(db,event("dispute.created"));
    await dispatch(db,{...event("dispute.updated"),resolution:"lost"});
    await dispatch(db,event());
    assert.equal(db.resolution("pay_a"),"lost");
    assert.equal(db.current("qa-owner"),undefined);
    assert.equal(db.grant("local")?.purchased,purchase);
  }finally{db.close()}
});
