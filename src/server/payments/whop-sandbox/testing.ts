import { suite, type Scenario, type TestName } from "@/lib/sandbox-scenarios";
import { SandboxStore } from "./store";
import { simulate } from "./simulate";
import type { Quote } from "./api";

import { randomUUID } from "node:crypto";

function snapshot(db: SandboxStore, owner: string) {
  const s = db.summary(owner);
  return {
    plan: s.current?.tier ?? "Free",
    remainingDays: s.remainingDays,
    periodEnd: s.periodEnd,
    accessEnd: s.end,
    next: s.next?.tier ?? null,
    scheduled: s.scheduled.length,
    orders: db.timeline(owner).length,
    creditCents: db.upgrade(owner, "FULL_PATH").credit,
  };
}
const expected: Record<TestName, string> = {
  "Successful Payment": "One paid term and 30 days",
  "Declined Payment": "Declined, no access",
  "Cancelled Payment": "Cancelled, no access",
  "Expired Checkout": "Expired, no access",
  "Delayed Webhook": "No access before delivery, 30 days afterwards",
  "Duplicate Webhook": "10 ignored events, same payment and grant",
  "Full Refund": "Full refund removes only the active grant",
  "Partial Refund": "$24.50 refunded, access retained",
  "Subscription Expiration": "No access after expiry",
  "Plan Upgrade": "$49 credit, $100 paid, Full Path",
  "Early Renewal": "60 consecutive days",
  "Payment Dispute": "Disputed payment is on hold",
  "Insufficient Funds": "No access, insufficient funds",
  "Payment Retry": "One failure then one paid grant",
  "Concurrent Checkout": "Two reservations share one order",
  "Refund future renewal": "Future grant refunded, 30 active days retained",
  "Refund after upgrade": "Full Path refunded without reissuing spent credit",
  "Refund expired term": "Old refund leaves the new period intact",
  "Duplicate Refund": "Same refund ignored without changing access",
  "Dispute Won": "Hold removed on the same grant",
  "Dispute Lost": "Lost recorded, existing hold stays for review",
  "Credit reset chain":
    "3 × $49, +7 days, $135.57 credit, $13.43 paid, no credit after clock reset",
  "Replay upgrade ×10":
    "10 duplicates, one grant, one in-app confirmation, one credit spend",
  "Failed upgrade": "No credit consumed, original Coach remains",
  "Expiry gap": "A future period across a gap does not extend access",
};
export function runTest(name: TestName, plans: Quote[]) {
  const db = new SandboxStore(":memory:"),
    owner = db.enable(randomUUID(), true, "automation");
  const run = (scenario: Scenario, target?: string, slug = "COACH_30D") =>
    simulate(db, owner, "automation", plans, slug, scenario, target);
  const buy = () => run("Successful Payment");
  const rows = () => db.timeline(owner),
    latest = () => rows()[0],
    state = () => snapshot(db, owner);
  let before = state(),
    id: string | null = null,
    actual = "",
    status: "PASS" | "FAIL" | "BLOCKED" = "FAIL";
  const at = Date.now(),
    start = performance.now();
  try {
    const test = () => {
      if (name === "Successful Payment" || name === "Concurrent Checkout") {
        run(name);
        return (
          latest().status === "paid" &&
          rows().length === 1 &&
          state().remainingDays === 30
        );
      }
      if (name === "Delayed Webhook") {
        run(name);
        if (state().plan !== "Free" || latest().status !== "processing")
          return false;
        run(name);
        return state().remainingDays === 30 && rows().length === 1;
      }
      if (name === "Payment Retry") {
        run(name);
        return (
          rows().length === 2 &&
          rows()[1].status === "failed" &&
          state().remainingDays === 30
        );
      }
      const noAccess: Partial<Record<TestName, string>> = {
        "Cancelled Payment": "cancelled",
        "Expired Checkout": "expired",
        "Insufficient Funds": "insufficient",
        "Declined Payment": "declined",
      };
      if (noAccess[name]) {
        run(name as Scenario);
        return latest().status === noAccess[name] && state().plan === "Free";
      }
      buy();
      if (name === "Replay upgrade ×10" || name === "Refund after upgrade")
        run("Plan Upgrade");
      if (name === "Refund future renewal") run("Early Renewal");
      if (name === "Credit reset chain") {
        run("Early Renewal");
        run("Early Renewal");
        db.advance(owner, "automation", 7);
      }
      if (name === "Dispute Won" || name === "Dispute Lost")
        run("Payment Dispute", latest().payment!);
      if (name === "Duplicate Refund") run("Full Refund", latest().payment!);
      id = latest().payment;
      if (name === "Refund expired term") {
        db.advance(owner, "automation", "expire");
        buy();
      }
      before = state();
      switch (name) {
        case "Duplicate Webhook":
        case "Replay upgrade ×10": {
          run("Duplicate Webhook", id!);
          const c = db.auditCounts(latest().launch);
          actual = JSON.stringify(c);
          return (
            c.duplicates === 10 &&
            c.grants === 1 &&
            c.payments === 1 &&
            c.confirmations === 1 &&
            c.spent === (name === "Duplicate Webhook" ? 0 : 4900) &&
            c.sources === (name === "Duplicate Webhook" ? 0 : 1) &&
            state().accessEnd === before.accessEnd &&
            state().orders === before.orders
          );
        }
        case "Subscription Expiration":
          run(name);
          return !state().accessEnd;
        case "Early Renewal":
          run(name);
          id = latest().payment;
          return (
            latest().started === before.accessEnd &&
            state().remainingDays === 60
          );
        case "Plan Upgrade":
        case "Credit reset chain": {
          run("Plan Upgrade");
          id = latest().payment;
          if (name === "Plan Upgrade")
            return (
              state().plan === "FULL_PATH" &&
              latest().credit === 4900 &&
              latest().price === 100
            );
          const total = latest().price;
          db.advance(owner, "automation", "reset");
          actual =
            "Paid " +
            total +
            " USD · spent " +
            db.auditCounts(latest().launch).spent +
            " cents";
          return (
            total === 13.43 &&
            latest().credit === 13557 &&
            db.auditCounts(latest().launch).spent === 13557 &&
            state().creditCents === 0
          );
        }
        case "Failed upgrade":
          run("Declined Payment", undefined, "FULL_PATH_30D");
          id = latest().payment;
          return (
            latest().status === "declined" &&
            state().plan === "COACH" &&
            state().creditCents === 4900 &&
            db.auditCounts(latest().launch).spent === 0
          );
        case "Expiry gap":
          db.advance(owner, "automation", 30);
          db.advance(owner, "automation", 7);
          buy();
          id = latest().payment;
          db.advance(owner, "automation", "reset");
          return (
            state().accessEnd === before.accessEnd && state().scheduled === 1
          );
        case "Partial Refund":
          run(name, id!);
          return (
            latest().status === "partial" &&
            latest().refund === 2450 &&
            state().remainingDays === 30
          );
        case "Duplicate Refund":
          run(name, id!);
          return (
            latest().refund === 4900 &&
            db.auditCounts(latest().launch).duplicates === 1 &&
            !state().accessEnd
          );
        case "Payment Dispute":
          run(name, id!);
          return latest().status === "disputed" && !state().accessEnd;
        case "Dispute Won":
          run(name, id!);
          return (
            db.resolution(id!) === "won" &&
            state().remainingDays === 30 &&
            rows().length === 1
          );
        case "Dispute Lost":
          run(name, id!);
          return (
            db.resolution(id!) === "lost" &&
            latest().status === "disputed" &&
            !state().accessEnd
          );
        default:
          run("Full Refund", id!);
          if (rows().find((r) => r.payment === id)?.status !== "refunded")
            return false;
          if (name === "Refund future renewal")
            return state().remainingDays === 30 && state().scheduled === 0;
          if (name === "Refund expired term")
            return (
              state().accessEnd === before.accessEnd &&
              state().remainingDays === 30
            );
          return !state().accessEnd && !state().creditCents;
      }
    };
    if (
      !["COACH_30D", "FULL_PATH_30D"].every((k) =>
        plans.some((p) => p.slug === k),
      )
    ) {
      status = "BLOCKED";
      actual = "Required plan unavailable";
    } else status = test() ? "PASS" : "FAIL";
  } catch (e) {
    actual = e instanceof Error ? e.message : "Execution failed";
  }
  const after = state(),
    paymentId = id ?? latest()?.payment ?? null,
    orderId = rows().find((r) => r.payment === paymentId)?.launch ?? null;
  const row = rows().find((r) => r.payment === paymentId);
  if (!actual)
    actual = `${row?.status ?? "No payment"} · ${after.plan} · ${after.remainingDays} days · ${after.orders} orders · ${row?.price ?? 0} USD · refunded ${(row?.refund ?? 0) / 100} USD`;
  db.close();
  return {
    name,
    source: "Automated Test",
    expected: expected[name],
    actual,
    before,
    after,
    paymentId,
    orderId,
    at,
    ms: Math.ceil(performance.now() - start),
    status,
  };
}
export function automated(plans: Quote[], selected?: TestName) {
  return (selected ? [selected] : suite).map((name) => runTest(name, plans));
}
