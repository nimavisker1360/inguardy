import { test } from "node:test";
import assert from "node:assert/strict";
import { SandboxStore } from "../src/server/payments/whop-sandbox/store";
import { simulate } from "../src/server/payments/whop-sandbox/simulate";
import { options } from "../src/server/payments/whop-sandbox/api";
import { scenarios, type Scenario } from "../src/lib/sandbox-scenarios";
import { automated } from "../src/server/payments/whop-sandbox/testing";
import { day } from "../src/lib/billing";
const plans = options.map((q, i) => ({
  ...q,
  price: [49, 129, 239, 419, 149, 399, 749, 1299][i],
}));
function fixture() {
  const db = new SandboxStore(":memory:");
  const owner = db.enable("user-a", true, "admin");
  const other = db.enable("user-b", true, "admin");
  const run = (s: Scenario, slug = "COACH_30D") =>
    simulate(db, owner, "admin", plans, slug, s);
  return { db, owner, other, run };
}
for (const scenario of scenarios)
  test("Internal · " + scenario, () => {
    const { db, owner, other, run } = fixture();
    try {
      const targeted = [
        "Full Refund",
        "Partial Refund",
        "Payment Dispute",
        "Duplicate Webhook",
      ].includes(scenario);
      if (targeted) run("Successful Payment");
      simulate(
        db,
        owner,
        "admin",
        plans,
        "COACH_30D",
        scenario,
        targeted ? db.timeline(owner)[0].payment! : undefined,
      );
      const payments = db.timeline(owner);
      assert.equal(db.current(other), undefined);
      assert.equal(db.timeline(other).length, 0);
      assert.equal(db.history().receipts.length, 0);
      const expected: Partial<Record<Scenario, string>> = {
        "Declined Payment": "declined",
        "Cancelled Payment": "cancelled",
        "Expired Checkout": "expired",
        "Delayed Webhook": "processing",
        "Full Refund": "refunded",
        "Partial Refund": "partial",
        "Insufficient Funds": "insufficient",
        "Payment Dispute": "disputed",
      };
      assert.equal(payments[0].status, expected[scenario] ?? "paid");
      if (scenario === "Early Renewal")
        assert.equal(payments[0].started, payments[1].expires);
      if (scenario === "Payment Retry")
        assert.equal(payments[1].status, "failed");
      if (scenario === "Partial Refund") assert.equal(payments[0].refund, 2450);
      if (scenario === "Full Refund") assert.equal(payments[0].refund, 4900);
      if (
        scenario === "Concurrent Checkout" ||
        scenario === "Duplicate Webhook"
      ) {
        assert.equal(payments.length, 1);
        assert.equal(db.center("user-a", owner).events.length, 1);
      }
      if (scenario === "Plan Upgrade") {
        assert.equal(db.current(owner)?.tier, "FULL_PATH");
        assert.equal(payments[0].credit, 4900);
        assert.equal(payments[0].price, 100);
        assert.equal(db.personalTerms(owner, db.clock(owner)).length, 1);
      } else if (scenario === "Delayed Webhook") {
        assert.equal(db.current(owner), undefined);
        run(scenario);
        assert(db.current(owner));
      } else
        assert.equal(
          !!db.current(owner),
          (!expected[scenario] || scenario === "Partial Refund") &&
            scenario !== "Subscription Expiration",
        );
    } finally {
      db.close();
    }
  });
for (const plan of plans)
  test("Renew before and after expiry · " + plan.slug, () => {
    const { db, owner, run } = fixture();
    run("Successful Payment", plan.slug);
    const initial = db.current(owner)!;
    assert.equal(initial.expires - initial.started, plan.days * day);
    run("Early Renewal", plan.slug);
    assert.equal(db.timeline(owner)[0].started, initial.expires);
    db.advance(owner, "admin", "expire");
    assert(!db.current(owner));
    run("Successful Payment", plan.slug);
    assert(db.current(owner)!.started >= initial.expires + plan.days * day);
    db.close();
  });
test("Real Sandbox booking stays exclusive and cannot be paid twice", () => {
  const { db, owner, other } = fixture();
  const q = plans[0],
    r = db.reserve(owner, q);
  assert.throws(() => db.reserve(owner, q));
  db.complete(
    owner,
    q,
    { id: r.id, session: "ch_exact", variant: q.variant },
    0,
  );
  assert.equal(db.reserve(owner, q).id, r.id);
  assert.throws(() => db.reserve(owner, plans[1]));
  assert(!db.quote(q.variant, "wrong", "ch_exact"));
  assert(!db.ownsLaunch(other, r.id));
  const match = db.quote(q.variant, r.id, "ch_exact")!;
  for (const payment of ["pay_a", "pay_b"]) {
    const d = { kind: "payment.succeeded", payment, id: payment };
    assert(db.claim(d));
    db.apply(d.id, match, {
      payment,
      paidAt: Date.now(),
      refund: 0,
      status: "paid",
      buyer: "card",
      variant: q.variant,
    });
  }
  assert.equal(db.personalTerms(owner, db.clock(owner)).length, 1);
  db.close();
});
test("Reset changes ownership, preserves audit and quarantines late deliveries", () => {
  const { db, owner, other, run } = fixture();
  run("Successful Payment");
  db.consume(owner, "AI Coach", Date.now());
  db.advance(owner, "admin", 7);
  assert.equal(db.clock(other, 0), 0);
  assert.equal(db.clock(owner, 0), 7 * day);
  assert.equal(db.upgrade(owner, "FULL_PATH").credit, 3757);
  db.advance(owner, "admin", "reset");
  assert.equal(db.clock(owner, 0), 0);
  const pending = db.reserve(owner, plans[0]);
  db.complete(
    owner,
    plans[0],
    { id: pending.id, session: "ch_late", variant: plans[0].variant },
    0,
  );
  db.reset(owner, "admin");
  const next = db.profile("user-a")!.owner;
  const late = db.quote(plans[0].variant, pending.id, "ch_late")!;
  db.claim({ id: "later", kind: "payment.succeeded", payment: "pay_late" });
  db.apply("later", late, {
    payment: "pay_late",
    paidAt: Date.now(),
    refund: 0,
    status: "paid",
    buyer: "card",
    variant: plans[0].variant,
  });
  assert.notEqual(owner, next);
  assert(!db.current(next));
  assert.equal(db.timeline(next).length, 0);
  assert.equal(db.timeline(owner).length, 2);
  assert.equal(db.usage(next, 0, Date.now()).used, 0);
  assert.equal(db.usage(owner, 0, Date.now()).used, 1);
  assert(db.center("user-a", next).audit.length >= 4);
  db.enable("user-a", false, "admin");
  assert.equal(db.profile("user-a")?.enabled, 0);
  assert(!db.profile("replacement-id"));
  db.close();
});

for (const result of automated(plans))
  test("Automated · " + result.name, () =>
    assert.equal(result.status, "PASS", JSON.stringify(result)),
  );

test("refund on one of three paid periods never deletes the next period", () => {
  const { db, run, owner } = fixture();
  try {
    run("Successful Payment");
    run("Early Renewal");
    run("Early Renewal");
    const [third, second, first] = db.timeline(owner);
    simulate(
      db,
      owner,
      "qa",
      plans,
      "COACH_30D",
      "Full Refund",
      second.payment!,
    );
    const schedule = db.summary(owner);
    assert.equal(schedule.scheduled[0].launch, third.launch);
    assert.equal(schedule.scheduled[0].started, first.expires);
    assert.equal(schedule.remainingDays, 60);
    simulate(
      db,
      owner,
      "qa",
      plans,
      "COACH_30D",
      "Full Refund",
      first.payment!,
    );
    assert.equal(db.summary(owner).current?.launch, third.launch);
    assert.equal(db.summary(owner).remainingDays, 30);
  } finally {
    db.close();
  }
});
test("clock changes cannot race a pending discounted checkout or spend a stale refunded quote", () => {
  const { db, owner, run } = fixture();
  try {
    run("Successful Payment");
    const original = db.timeline(owner)[0],
      plan = plans[4],
      b = db.reserve(owner, plan);
    db.complete(
      owner,
      plan,
      { id: b.id, session: "ch_sensitive", variant: plan.variant },
      b.credit,
    );
    assert.throws(() => db.advance(owner, "qa", "reset"));
    simulate(
      db,
      owner,
      "qa",
      plans,
      "COACH_30D",
      "Partial Refund",
      original.payment!,
    );
    const d = { id: "evt", payment: "pay_quote", kind: "payment.succeeded" };
    assert(db.claim(d));
    db.apply(d.id, db.quote(plan.variant, b.id, "ch_sensitive")!, {
      variant: plan.variant,
      payment: d.payment,
      status: "paid",
      buyer: owner,
      paidAt: Date.now(),
      refund: 0,
    });
    assert.equal(db.summary(owner).current?.tier, "COACH");
    assert.equal(db.auditCounts(b.id).sources, 0);
    assert.equal(db.upgrade(owner, "FULL_PATH").credit, 2450);
  } finally {
    db.close();
  }
});
test("sandbox adjustment preview rolls back receipt, terms and event even for real Sandbox source", () => {
  const { db, owner, other } = fixture();
  try {
    const p = plans[0],
      b = db.reserve(owner, p);
    db.complete(
      owner,
      p,
      { id: b.id, session: "ch_preview", variant: p.variant },
      0,
    );
    const event = { id: "evt", kind: "payment.succeeded", payment: "pay_one" };
    assert(db.claim(event));
    db.apply(event.id, db.selectedLaunch(owner, b.id)!, {
      payment: event.payment,
      variant: p.variant,
      status: "paid",
      refund: 0,
      paidAt: Date.now(),
      buyer: owner,
    });
    const adjust = (o: string, preview = false) =>
      simulate(
        db,
        o,
        "qa",
        plans,
        p.slug,
        "Full Refund",
        event.payment,
        preview,
      );
    assert.throws(() => adjust(other, true));
    assert.throws(() => adjust(owner));
    const before = db.timeline(owner);
    db.preview(() => {
      adjust(owner, true);
      assert(!db.current(owner));
    });
    assert.deepEqual(db.timeline(owner), before);
    assert.equal(db.current(owner)?.launch, b.id);
  } finally {
    db.close();
  }
});
