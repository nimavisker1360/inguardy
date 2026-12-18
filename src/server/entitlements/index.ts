import {
  TRIAL_AI_LIMIT,
  MONTHLY_AI_DAILY_LIMIT,
  YEARLY_AI_DAILY_LIMIT,
  isYearlyPlan,
} from "@/lib/ai-daily-limit";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getActiveSubscription } from "@/lib/active-subscription";
import { getAdminEmails } from "@/lib/subscription-policy";
import { entitlement } from "@/server/payments/whop-sandbox/personal";
import { registry } from "@/server/payments/whop-sandbox/store";
import {
  allowed,
  effective,
  definitions,
  type Scope,
  type Key,
  type Version,
  type Rights,
} from "@/lib/entitlements";

type DB = Prisma.TransactionClient;
export async function latest(scope: Scope, db: DB = prisma, revision?: number) {
  const [row] = await db.$queryRaw<
    Version[]
  >`SELECT * FROM "EntitlementRevision" WHERE scope=${scope} AND (${revision ?? null}::int IS NULL OR revision=${revision ?? null}::int) ORDER BY revision DESC LIMIT 1`;
  if (!row) throw Error("No entitlement revision");
  return row;
}
export type Access = {
  scope: Scope;
  revision: number;
  sku: string;
  rights: Rights;
  legacy: boolean;
  until: Date | null;
};
type Current = Awaited<ReturnType<typeof getActiveSubscription>>;
export async function getUserEntitlements(
  id: string,
  current?: Current,
  db: DB = prisma,
): Promise<Access> {
  const test = entitlement(id);
  const scope = test ? "sandbox" : "production";
  const sub =
    current === undefined ? await getActiveSubscription(id, db) : current;
  const plan = sub?.plan;
  let code = plan?.slug ?? "FREE";
  const legacy = !!plan && !plan.tier;
  if (legacy) code = "FULL_PATH_30D";
  let row: { revision: number; rights: Rights } | undefined;
  if (test || !sub) {
    const created = test?.term
      ? (registry()?.order(test.term.launch)?.created ?? 1)
      : undefined;
    // Pre-order sandbox grants use the compatibility revision.
    [row] = await db.$queryRaw<
      { revision: number; rights: Rights }[]
    >`SELECT revision, policy->${code}::text AS rights FROM "EntitlementRevision" WHERE scope=${scope} AND (revision=0 OR ${created ? new Date(created) : null}::timestamptz IS NULL OR "createdAt" <= ${created ? new Date(created) : null}::timestamptz) ORDER BY revision DESC LIMIT 1`;
  } else {
    // An order is created before payment and only linked to its subscription at settlement.
    // Its revision always wins over the later grant, including webhook retries.
    [row] = await db.$queryRaw<{ revision: number; rights: Rights }[]>`
 SELECT v.revision,v.policy->${code}::text AS rights
 FROM "Subscription" s LEFT JOIN "CheckoutOrder" o ON o."subscriptionId"=s.id AND o."userId"=s."userId"
 JOIN "EntitlementSnapshot" b ON b.kind=CASE WHEN o.id IS NULL THEN 'subscription' ELSE 'order' END
 AND b.subject=COALESCE(o.id,s.id) AND b."planId"=s."planId"
 JOIN "EntitlementRevision" v ON v.scope=b.scope AND v.revision=b.revision
 WHERE s.id=${sub.id} AND s."userId"=${id} AND s."planId"=${sub.planId} AND b.slug=${plan!.slug}`;
  }
  if (!row?.rights) throw Error("Missing entitlement binding");
  let rights = row.rights;
  // Older Full Path terms predate this benefit. Only add the launch grant.
  if (plan?.tier === "FULL_PATH" && !plan.isTrial && !plan.isFree && rights.improvement.mode === "disabled") {
    const [launch] = await db.$queryRaw<{mode:string}[]>`SELECT policy->${code}::text->'improvement'->>'mode' AS mode
      FROM "EntitlementRevision" WHERE scope=${scope} AND revision>${row.revision} AND actor='migration'
      AND reason='Full Path growth plan release' ORDER BY revision LIMIT 1`;
    if(launch?.mode==="included")rights={...rights,improvement:{mode:"included"}};
  } else if (plan?.tier !== "FULL_PATH" || plan.isTrial || plan.isFree) {
    rights={...rights,improvement:{mode:"disabled"}};
  }
  if (legacy) {
    rights = { ...rights };
    for (const k of [
      "tilt",
      "challenges",
      "leaderboard",
      "certificate",
      "followUp",
    ] as const)
      rights[k] = { mode: "disabled" };
    if (!plan!.advancedAnalytics) rights.analytics = { mode: "disabled" };
    if (!plan!.exportEnabled) rights.export = { mode: "disabled" };
    rights.credits = !plan!.aiAnalysis
      ? { mode: "disabled" }
      : plan!.aiUnlimited
        ? { mode: "unlimited" }
        : {
            mode: "quota",
            limit: plan!.isTrial
              ? TRIAL_AI_LIMIT
              : isYearlyPlan(plan!)
                ? YEARLY_AI_DAILY_LIMIT
                : MONTHLY_AI_DAILY_LIMIT,
          };
  }
  if (!test && !sub) {
    const user = await db.user.findUnique({
      where: { id },
      select: { email: true, role: true },
    });
    if (
      user &&
      (user.role === "ADMIN" ||
        getAdminEmails().includes(user.email.toLowerCase()))
    ) {
      rights = (await latest("production", db, 0)).policy.FULL_PATH_30D;
    }
  }
  return {
    scope,
    revision: row.revision,
    sku: plan?.slug ?? "FREE",
    legacy,
    until: sub?.expiresAt ?? null,
    rights: effective(rights),
  };
}
export async function canAccessFeature(
  id: string,
  k: Key,
  level?: "basic" | "advanced",
  db: DB = prisma,
) {
  if (!Object.hasOwn(definitions, k) || !definitions[k].ready) return false;
  return allowed(
    (await getUserEntitlements(id, undefined, db)).rights,
    k,
    level,
  );
}
export async function getFeatureLimit(id: string, k: Key) {
  const { rights, until } = await getUserEntitlements(id);
  return { ...rights[k], unit: definitions[k].unit, until };
}
export async function jobLimits(id: string) {
  const { rights: r } = await getUserEntitlements(id);
  const limit = (k: Key) =>
    r[k].mode === "disabled" ? 0 : (r[k].limit ?? Number.MAX_SAFE_INTEGER);
  return {
    runs: limit("runs"),
    concurrent: limit("parallel"),
    draftsPerMinute: limit("drafts"),
  };
}
