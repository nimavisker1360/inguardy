import { randomUUID } from "node:crypto";
import {
  ignoredRefund,
  unavailable,
  adjustments,
  type Scenario,
} from "@/lib/sandbox-scenarios";
import type { SandboxStore, Receipt } from "./store";
import type { Quote } from "./api";
import { SandboxError } from "./api";

// No provider client, Prisma mutation or external payment identifiers in this path.
export function simulate(
  db: SandboxStore,
  owner: string,
  actor: string,
  plans: Quote[],
  slug: string,
  scenario: Scenario,
  target?: string,
  preview = false,
) {
  return db.atomic(() => {
    db.record(owner, actor, scenario);
    function plan(key: string) {
      const q = plans.find((p) => p.slug === key);
      if (!q) throw new SandboxError("Plan unavailable");
      return q;
    }
    function open(q: Quote) {
      const b = db.reserve(owner, q, "Internal");
      if (b.session) throw new SandboxError("Finish the open checkout first");
      const session = "sim_" + b.id;
      db.complete(
        owner,
        q,
        { id: b.id, session, variant: q.variant },
        b.credit,
      );
      return db.quote(q.variant, b.id, session)!;
    }
    function deliver(id: string, status: Receipt["status"]) {
      const order = db.order(id);
      if (!order || order.owner !== owner || order.source !== "Internal")
        throw Error("Invalid simulation");
      const q = db.quote(plan(order.slug).variant, id, "sim_" + id)!;
      const payment = "sim_" + id;
      const event = {
        id: "mock_" + randomUUID(),
        kind: "mock." + status,
        payment,
      };
      const receipt = {
        payment,
        variant: q.variant,
        buyer: owner,
        status,
        paidAt: status === "paid" ? Date.now() : null,
        refund:
          status === "refunded"
            ? Math.round(q.price * 100)
            : status === "partial"
              ? Math.round(q.price * 50)
              : 0,
      };
      if (!db.claim(event)) throw Error("Unexpected replay");
      db.linkEvent(event.id, id);
      db.apply(event.id, q, receipt);
    }
    const selected = plan(slug);
    const delayed = db
      .timeline(owner)
      .find((p) => p.source === "Internal" && p.status === "processing");
    if (scenario === "Delayed Webhook" && delayed) {
      deliver(delayed.launch, "paid");
      return "Delayed event delivered";
    }
    if (scenario === "Subscription Expiration") {
      if (!db.current(owner)) deliver(open(selected).id, "paid");
      db.advance(owner, actor, "expire");
      return "Subscription expired on the tester clock";
    }
    if (scenario === "Early Renewal" || scenario === "Plan Upgrade") {
      const upgrade = scenario === "Plan Upgrade";
      if (upgrade && db.current(owner)?.tier === "FULL_PATH")
        throw new SandboxError("Start with Coach or expire Full Path first");
      if (!db.current(owner))
        deliver(open(upgrade ? plan("COACH_30D") : selected).id, "paid");
      const tier = upgrade ? "FULL_PATH" : db.current(owner)!.tier;
      deliver(open(plan(tier + "_" + selected.days + "D")).id, "paid");
      return upgrade ? "Upgraded with prorated credit" : "Renewal scheduled";
    }
    if (scenario === "Duplicate Webhook") {
      const id =
        target ??
        db.timeline(owner).find((r) => r.payment && r.started)?.payment;
      if (!id) throw new SandboxError("Select an existing confirmed payment");
      const replayed = db.replay(owner, id);
      db.record(owner, actor, "Replay ignored ×10 " + replayed);
      return "10 duplicate events ignored · no new purchase";
    }
    if (adjustments.some((a) => a === scenario)) {
      const row = db
        .timeline(owner)
        .find((r) => r.payment === target && r.started);
      if (!row?.payment || !row.started)
        throw new SandboxError("Select the exact payment for this tester");
      if (row.source !== "Internal" && !preview)
        throw new SandboxError("Whop receipts support preview only");
      const reason = unavailable(scenario, {
        ...row,
        paid: db.grant(row.launch)?.total ?? 0,
        resolution: db.resolution(row.payment) ?? null,
      });
      if (reason) throw new SandboxError(reason);
      if (scenario === "Duplicate Refund") {
        db.duplicateRefund(owner, row.payment);
        return ignoredRefund;
      }
      const won = scenario === "Dispute Won",
        lost = scenario === "Dispute Lost",
        resolved = won || lost;
      if (
        row.status === "refunded" ||
        (resolved &&
          (row.status !== "disputed" ||
            (db.resolution(row.payment) ?? null))) ||
        (scenario === "Payment Dispute" &&
          (row.status === "disputed" || (db.resolution(row.payment) ?? null)))
      )
        throw new SandboxError(
          "Action unavailable for the selected payment state",
        );
      const total = db.grant(row.launch)!.total;
      const refund =
        scenario === "Full Refund"
          ? total
          : scenario === "Partial Refund"
            ? Math.round(total / 2)
            : row.refund;
      if (
        scenario.includes("Refund") &&
        (refund <= row.refund ||
          (scenario === "Partial Refund" && refund >= total))
      )
        throw new SandboxError("No additional refundable amount");
      const status =
        scenario === "Full Refund"
          ? "refunded"
          : scenario === "Partial Refund"
            ? "partial"
            : won
              ? row.refund
                ? "partial"
                : "paid"
              : "disputed";
      const event = {
        id: "mock_" + randomUUID(),
        kind: resolved ? "dispute.updated" : "mock." + status,
        payment: row.payment,
      };
      const q = db.selectedLaunch(owner, row.launch);
      if (!q || !db.claim(event, "Internal"))
        throw new SandboxError("Missing payment");
      db.linkEvent(event.id, row.launch);
      db.apply(event.id, q, {
        payment: row.payment,
        variant: q.variant,
        buyer: owner,
        status,
        paidAt: null,
        refund,
        resolution: won ? "won" : lost ? "lost" : null,
      });
      const result = db.personalReceipt(owner, { payment: row.payment });
      if (result?.status !== status || result.refund !== refund)
        throw new SandboxError("Adjustment blocked by current state");
      return "Internal · " + scenario + " · " + row.payment;
    }
    const q = open(selected);
    switch (scenario) {
      case "Cancelled Payment":
        db.state(owner, q.id, "cancelled");
        break;
      case "Expired Checkout":
        db.state(owner, q.id, "expired");
        break;
      case "Delayed Webhook":
        db.state(owner, q.id, "processing");
        return "Processing · run Delayed Webhook again to deliver";
      case "Declined Payment":
        deliver(q.id, "declined");
        break;
      case "Insufficient Funds":
        deliver(q.id, "insufficient");
        break;
      case "Payment Retry":
        deliver(q.id, "failed");
        deliver(open(selected).id, "paid");
        break;
      case "Concurrent Checkout": {
        const second = db.reserve(owner, selected, "Internal");
        if (second.id !== q.id) throw Error("Multiple checkouts");
        deliver(q.id, "paid");
        return "Two requests · one checkout";
      }
      default:
        deliver(q.id, "paid");
    }
    return scenario + " · simulated";
  });
}
