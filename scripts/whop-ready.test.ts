import { test } from "node:test";
import assert from "node:assert/strict";
import { SandboxStore } from "../src/server/payments/whop-sandbox/store";
import { manual } from "../src/server/payments/whop-sandbox/manual";
import { options } from "../src/server/payments/whop-sandbox/api";
import { simulate } from "../src/server/payments/whop-sandbox/simulate";
import { day } from "../src/lib/billing";
import { defaults, displayTime } from "../src/lib/display-time";
import { detailsSchema } from "../src/lib/receipt-details";
import { liveDetails, infoKind } from "../src/server/payments/receipt-details";
import {
  type Manual,
  missingRefund,
  ignoredRefund,
} from "../src/lib/sandbox-scenarios";
const plans = options.map((p, i) => ({
  ...p,
  price: [49, 129, 239, 419, 149, 399, 749, 1299][i],
}));
function fixture() {
  const db = new SandboxStore(":memory:"),
    owner = db.enable("tester", true, "qa"),
    p = plans[4];
  for (const n of [30, 30, 30, 30, 30, 7] as const) db.advance(owner, "qa", n);
  const b = db.reserve(owner, p),
    payment = "pay_verified",
    at = Date.now();
  db.complete(
    owner,
    p,
    { id: b.id, variant: p.variant, session: "ch_test" },
    0,
  );
  const post = (id: string, refund = 0) => {
    assert(
      db.claim({
        id,
        kind: refund ? "refund.created" : "payment.succeeded",
        payment,
      }),
    );
    db.linkEvent(id, b.id);
    db.apply(id, db.selectedLaunch(owner, b.id)!, {
      buyer: owner,
      payment,
      variant: p.variant,
      status: refund ? "partial" : "paid",
      refund,
      paidAt: refund ? null : at,
      total: 17880,
      tax: 2980,
      metadata: { local: { amount: "7800.32", currency: "TRY" } },
    });
  };
  post("evt_first");
  const run = (scenario: Manual, estimate = false) =>
    manual(db, owner, "qa", plans, {
      slug: p.slug,
      payment,
      scenario,
      estimate,
    });
  const row = () => db.timeline(owner).find((x) => x.payment === payment)!;
  const before = row();
  return { db, owner, at, p, b, payment, post, run, row, before };
}
type F = ReturnType<typeof fixture>;
function check(name: string, fn: (x: F) => void) {
  test(name, () => {
    const f = fixture();
    try {
      fn(f);
    } finally {
      f.db.close();
    }
  });
}
check("Manual Duplicate Refund Preview", ({ run, row, before, db, b }) => {
  const old = db.auditCounts(b.id);
  for (const dry of [true, false, false]) {
    const r = run("Full Refund → Duplicate Refund", dry);
    assert(r.result.includes(ignoredRefund));
    assert("comparison" in r);
    assert.equal(r.comparison?.after.refunded, 17880);
    assert.equal(r.comparison?.after.end, null);
    assert.deepEqual(row(), before);
    assert.deepEqual(db.auditCounts(b.id), old);
  }
});
check("Refund Without Existing Refund", ({ run }) => {
  run("Full Refund");
  assert.throws(() => run("Duplicate Refund"), { message: missingRefund });
});
check("Verified refund ID on this payment only", ({ post, run, row }) => {
  post("evt_refund", 2000);
  const old = row();
  assert(run("Duplicate Refund").result.includes(ignoredRefund));
  assert.deepEqual(old, row());
  assert.equal(old.details.refundable, 158.8);
  const r = run("Full Refund");
  assert("comparison" in r);
  assert.equal(r.comparison?.after.refunded, 17880);
  assert.deepEqual(old, row());
});
check("Tax Consistency Across Pages", ({ db, owner, row }) => {
  const d = row().details;
  assert.deepEqual(
    [d.original, d.subtotal, d.tax, d.total],
    [149, 149, 29.8, 178.8],
  );
  assert.deepEqual(
    detailsSchema.parse(d),
    db.center(owner, owner).payments[0].details,
  );
  assert.deepEqual(db.details(owner, row().launch, row().payment), d);
});
check("Payment Currency Consistency", ({ row }) => {
  const d = row().details;
  assert.equal(d.currency, "USD");
  assert.deepEqual(d.local, { amount: "7800.32", currency: "TRY" });
});
check("Actual Date vs Simulated Date", ({ row, at, db, owner }) => {
  const x = row().details;
  assert.equal(x.actual, at);
  assert.equal(x.simulated, at + 157 * day);
  assert(x.received! >= at);
  db.advance(owner, "qa", "reset");
  assert.equal(row().details.simulated, x.simulated);
  assert.equal(row().details.actual, at);
});
test("Timezone Consistency", () => {
  const at = "2026-12-16T10:24:00Z",
    zone = { ...defaults, timeZone: "Europe/Istanbul" };
  assert.equal(displayTime(at, zone), "2026-12-16 · 13:24");
  assert.equal(
    displayTime(+new Date(at) + 157 * day, zone),
    "2027-05-22 · 13:24",
  );
});
check("Payment History Consistency", ({ row, db, owner, post }) => {
  const old = row();
  post("evt_next", 500);
  assert.equal(row().details.total, old.details.total);
  assert.equal(row().details.actual, old.details.actual);
  assert.equal(
    db.personalReceipt(owner, { payment: old.payment! })?.refund,
    500,
  );
});
check("Dashboard and Billing Synchronization", ({ db, owner, p, row }) => {
  simulate(db, owner, "qa", plans, p.slug, "Early Renewal");
  assert.equal(row().details.end, db.summary(owner).end);
  assert.equal(row().details.periodEnd, row().expires);
  assert.equal(db.summary(owner).remainingDays, 60);
});
check("Upgrade Credit After Clock Reset", ({ db, owner }) => {
  const who = db.enable("extra", true, "qa");
  simulate(db, who, "qa", plans, "COACH_30D", "Successful Payment");
  db.advance(who, "qa", 7);
  simulate(db, who, "qa", plans, "FULL_PATH_30D", "Plan Upgrade");
  db.advance(who, "qa", "reset");
  assert.equal(db.upgrade(who, "FULL_PATH").credit, 0);
  const x = db.timeline(who)[0].details;
  assert.equal(Math.round((x.credit + x.subtotal) * 100), 14900);
  assert(x.credit > 0);
  assert.equal(db.summary(owner).remainingDays, 30);
});
check("Repeated Webhook ×10", ({ db, b, run, row, before }) => {
  run("Duplicate Webhook");
  assert.deepEqual(row(), before);
  assert.equal(db.auditCounts(b.id).duplicates, 10);
  assert.equal(db.auditCounts(b.id).grants, 1);
});
check("Refund After Renewal", ({ db, owner, p, run }) => {
  simulate(db, owner, "qa", plans, p.slug, "Early Renewal");
  const result = run("Full Refund");
  assert("comparison" in result);
  assert.equal(result.comparison?.after.remaining, 30);
  assert.equal(db.summary(owner).remainingDays, 60);
});
check("Refund After Upgrade", ({ db }) => {
  const who = db.enable("coach", true, "qa");
  simulate(db, who, "qa", plans, "COACH_30D", "Plan Upgrade");
  const r = db.timeline(who)[0];
  simulate(db, who, "qa", plans, "FULL_PATH_30D", "Full Refund", r.payment!);
  assert.equal(db.timeline(who)[0].refund, 10000);
  assert.equal(db.upgrade(who, "FULL_PATH").credit, 0);
});
check("Sandbox and Production Isolation", ({ db, payment, p }) => {
  const other = db.enable("other", true, "qa");
  assert.throws(() =>
    manual(db, other, "qa", plans, {
      payment,
      slug: p.slug,
      scenario: "Full Refund",
    }),
  );
  const live = liveDetails(
    {
      order: {
        original: 149,
        discount: 0,
        currency: "USD",
        subscription: null,
      },
      paid: 178.8,
      refunded: null,
      confirmedAt: new Date(),
      events: [],
    },
    { periodEnd: null, end: null },
  );
  assert.equal(live.tax, null);
  assert(!("simulated" in live));
});
test("Production amount metadata never substitutes estimated tax", () => {
  const d = liveDetails(
    {
      order: {
        original: 149,
        discount: 10,
        currency: "USD",
        subscription: null,
      },
      paid: 141,
      refunded: 5,
      confirmedAt: new Date(),
      events: [
        {
          kind: infoKind,
          createdAt: new Date(),
          detail: JSON.stringify({ tax: 2, inclusive: false, local: null }),
        },
      ],
    },
    { periodEnd: null, end: null },
  );
  assert.deepEqual([d.subtotal, d.tax, d.refundable], [139, 2, 136]);
});
check(
  "Shared dispute chain rolls back either resolution",
  ({ run, row, before }) => {
    for (const s of [
      "Payment Dispute → Dispute Won",
      "Payment Dispute → Dispute Lost",
    ] as const) {
      const r = run(s);
      assert("comparison" in r);
      assert.equal(
        r.comparison?.after.resolution,
        s.endsWith("Won") ? "won" : "lost",
      );
      assert.deepEqual(row(), before);
    }
  },
);
