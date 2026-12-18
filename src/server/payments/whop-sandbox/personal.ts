import { createHash } from "node:crypto";
import { registry } from "./store";

export function handleFor(userId: string) {
  return createHash("sha256").update(userId).digest("hex");
}
// The handle is stable across email changes. Reset rotates the separate ledger owner.
export function personalSandbox(userId: string) {
  if (!userId) return null;
  const p = registry()?.profile(handleFor(userId));
  return p?.enabled ? p.owner : null;
}
export function entitlement(userId: string, real = Date.now()) {
  const owner = personalSandbox(userId);
  if (!owner) return null;
  const db = registry()!,
    now = db.clock(owner, real);
  // Local authorization also runs in the AI worker, which has no provider credentials.
  const summary = db.summary(owner, now),
    term = summary.current;
  return {
    owner,
    now,
    term,
    summary,
    slug: term ? term.tier + "_" + term.days + "D" : null,
  };
}
