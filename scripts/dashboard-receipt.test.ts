import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { SandboxStore } from "../src/server/payments/whop-sandbox/store";
import { options } from "../src/server/payments/whop-sandbox/api";
import { returnReference } from "../src/server/payments/dashboard-receipt";

test("the live return keeps only the internal order reference for sign-in", () => {
  const query = {
    order: "cm_order01",
    status: "success",
    payment_id: "pay_unrelated",
    next: "https://example.invalid",
  };
  assert.deepEqual(returnReference(query), {
    key: "live.cm_order01",
    query: "order=cm_order01",
  });
  assert.equal(returnReference({ order: "fake&days=365" }), null);
});

test("a success flag alone is never a payment reference", () => {
  const result = {
    returned: "1",
    status: "success",
    checkout_status: "success",
  };
  assert.equal(returnReference(result), null);
  assert.equal(returnReference({ ...result, payment_id: "../order" }), null);
  for (const id of [{ payment_id: "pay_a" }, { receipt_id: "pay_a" }])
    assert.deepEqual(returnReference({ ...result, ...id }), {
      key: "payment.pay_a",
      query: "returned=1&payment_id=pay_a",
    });
});

test("a Sandbox return stays bound to its own launch while waiting for confirmation", () => {
  const launch = randomUUID();
  assert.deepEqual(returnReference({ launch, returned: "1", payment_id: "pay_old" }), {
    key: "test." + launch,
    query: "returned=1&launch=" + launch,
  });
  assert.equal(returnReference({ launch }), null);
  assert.equal(returnReference({ launch: launch + "&status=paid", returned: "1" }), null);
});

test("personal terms follow the tester across tiers and refunds, never the shared card", () => {
  const db = new SandboxStore(":memory:");
  try {
    const paidAt = Date.now() - 5000;
    function issue(owner: string, tier: "COACH" | "FULL_PATH") {
      const plan = { ...options.find(o => o.tier === tier && o.days === 30)!, price: tier === "COACH" ? 49 : 149 };
      const launch = { id: randomUUID(), session: "ch_" + randomUUID() };
      db.launch(plan, launch, owner);
      assert(db.ownsLaunch(owner, launch.id));
      assert(!db.ownsLaunch("stranger", launch.id));
      const quote = db.quote(plan.variant, launch.id, launch.session)!;
      const payment = "pay_" + randomUUID();
      return (status: "paid" | "partial" | "refunded" | "failed") => {
        const event = { id: randomUUID(), payment, kind: "payment." + status };
        assert(db.claim(event));
        db.apply(event.id, quote, {
          payment, buyer: "shared-card", variant: plan.variant, status,
          paidAt: status === "paid" ? paidAt : null,
          refund: status === "refunded" ? plan.price * 100 : status === "partial" ? 100 : 0,
        });
      };
    }
    issue("other", "COACH")("paid");
    issue("mine", "FULL_PATH")("failed");
    assert.deepEqual(db.personalTerms("mine", Date.now()), []);
    const first = issue("mine", "COACH");
    first("paid");
    first("partial");
    issue("mine", "FULL_PATH")("paid");
    const [current, next] = db.personalTerms("mine", Date.now());
    assert.equal(current.started, paidAt);
    assert.equal(next.started, current.expires);
    assert.equal(next.tier, "FULL_PATH");
    first("refunded");
    const remaining = db.personalTerms("mine", Date.now());
    assert.equal(remaining.length, 1);
    assert(remaining[0].started <= Date.now());
    assert.equal(remaining[0].expires - remaining[0].started, 30 * 86400000);
    assert.deepEqual(db.personalTerms("mine", remaining[0].expires), []);
    assert.equal(db.personalTerms("other", Date.now()).length, 1);
  } finally {
    db.close();
  }
});

test("a personal receipt cannot be read by other testers or confused with a second purchase", () => {
  const db = new SandboxStore(":memory:");
  try {
    for (const [tier, owner, payment] of [
      ["COACH", "one", "pay_a"],
      ["FULL_PATH", "one", "pay_b"],
      ["COACH", "two", "pay_c"],
    ] as const) {
      const q = {
        ...options.find((o) => o.tier === tier && o.days === 30)!,
        price: tier === "COACH" ? 49 : 149,
      };
      const launch = { id: randomUUID(), session: "ch_" + randomUUID() };
      db.launch(q, launch, owner);
      const link = db.quote(q.variant, launch.id, launch.session)!;
      const event = { id: randomUUID(), payment, kind: "payment.succeeded" };
      assert.equal(db.personalReceipt(owner, { payment }), undefined);
      assert(db.claim(event));
      db.apply(event.id, link, {
        payment,
        variant: q.variant,
        buyer: owner,
        status: "paid",
        refund: 0,
        paidAt: Date.now(),
      });
      assert.equal(
        db.personalReceipt(owner, { launch: launch.id })?.payment,
        payment,
      );
      assert.equal(db.personalReceipt("other", { payment }), undefined);
      assert.equal(
        db.personalReceipt("other", { launch: launch.id }),
        undefined,
      );
    }
    assert.equal(db.personalReceipt("one", { payment: "pay_a" })?.price, 49);
    assert.equal(db.personalReceipt("one", { payment: "pay_b" })?.price, 149);
    assert.equal(db.personalReceipt("one", { payment: "pay_c" }), undefined);
  } finally {
    db.close();
  }
});
