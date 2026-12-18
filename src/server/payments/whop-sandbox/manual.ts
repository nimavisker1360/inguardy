import {
  type Manual,
  type Scenario,
  targeted,
  unavailable,
  chains,
} from "@/lib/sandbox-scenarios";
import { type Quote, SandboxError } from "./api";
import { type SandboxStore } from "./store";
import { simulate } from "./simulate";
export function manual(
  db: SandboxStore,
  owner: string,
  actor: string,
  plans: Quote[],
  data: {
    scenario: Manual;
    slug: string;
    payment?: string;
    estimate?: boolean;
  },
) {
  const { scenario, payment } = data;
  if (!targeted(scenario)) {
    if (data.estimate || payment)
      throw new SandboxError("Choose a payment action.");
    return {
      result: simulate(
        db,
        owner,
        actor,
        plans,
        data.slug,
        scenario as Scenario,
      ),
    };
  }
  const row = () => db.timeline(owner).find((x) => x.payment === payment);
  const target = row();
  if (!target || !payment) throw new SandboxError("Select an existing payment");
  const reason = unavailable(scenario, {
    ...target,
    paid: db.grant(target.launch)?.total ?? 0,
    resolution: db.resolution(payment) ?? null,
  });
  if (reason) throw new SandboxError(reason);
  const chain = chains.some((c) => c === scenario);
  const preview =
    chain ||
    (target.source === "Whop Sandbox" && scenario !== "Duplicate Webhook");
  // Refund can move a renewal start to the settlement instant. Read after that write.
  const snapshot = () => {
    const r = row()!,
      s = db.summary(owner);
    return {
      status: r.status,
      refunded: r.refund,
      credit: r.credit,
      start: r.started,
      expires: r.expires,
      periodEnd: s.periodEnd,
      end: s.end,
      remaining: s.remainingDays,
      scheduled: s.scheduled.length,
      resolution: db.resolution(payment) ?? null,
    };
  };
  function run() {
    const before = snapshot();
    let result = "";
    for (const step of scenario.split(" → "))
      result = simulate(
        db,
        owner,
        actor,
        plans,
        target!.tier + "_" + target!.days + "D",
        step as Scenario,
        payment,
        preview || data.estimate,
      );
    const after = snapshot();
    return {
      result: preview
        ? "Preview only · " + result + " · no saved change"
        : result,
      comparison: { payment, scenario, preview, before, after },
    };
  }
  return preview || data.estimate ? db.preview(run) : db.atomic(run);
}
