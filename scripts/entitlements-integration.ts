// Intentionally refuses ordinary databases. Run only against the disposable migration lab.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import db from "../src/lib/prisma";
import {
  columns,
  keys,
  enabled,
  allowed,
  type Matrix,
} from "../src/lib/entitlements";
import {
  getUserEntitlements,
  getFeatureLimit,
  canAccessFeature,
  latest,
} from "../src/server/entitlements";
import {
  checkUsageLimit,
  consumeUsage,
  getRemainingUsage,
} from "../src/server/entitlements/usage";
async function run() {
  const name = "inguardy_rights_history_r1";
  for (const k of ["DATABASE_URL", "DIRECT_URL"]) {
    const u = new URL(process.env[k]!);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(u.hostname) &&
        u.pathname === "/" + name,
    );
  }
  assert.equal(
    (
      await db.$queryRaw<{ name: string }[]>`select current_database() as name`
    )[0].name,
    name,
  );
  const start = await latest("production");
  const test = (await latest("sandbox")).revision;
  const create = async () =>
    (
      await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          emailVerified: true,
          name: "isolated test",
        },
      })
    ).id;
  const grant = async (userId: string, planId: string, offset = 0) =>
    db.subscription.create({
      data: {
        userId,
        planId,
        status: "ACTIVE",
        startedAt: new Date(Date.now() - 10000 + offset),
        expiresAt: new Date(Date.now() + 86400000 + offset),
      },
    });
  const users = new Map<string, string>();
  for (const sku of columns) {
    const userId = await create();
    users.set(sku, userId);
    if (sku !== "FREE")
      await grant(
        userId,
        (await db.plan.findUniqueOrThrow({ where: { slug: sku } })).id,
      );
    const r = await getUserEntitlements(userId);
    assert.equal(r.sku, sku);
    assert.equal(r.revision, start.revision);
    for (const k of keys)
      assert.equal(enabled(r.rights, k), enabled(start.policy[sku], k));
    if (sku !== "FREE")
      assert.equal(
        (await getFeatureLimit(userId, "credits")).limit,
        sku.endsWith("365D") ? 10 : 3,
      );
  }
  console.log("active resolution", columns.length * keys.length);
  const sku = "COACH_30D",
    p = await db.plan.findUniqueOrThrow({ where: { slug: sku } }),
    pending = await create();
  const order = await db.checkoutOrder.create({
    data: {
      planId: p.id,
      userId: pending,
      planName: p.name,
      durationDays: 30,
      original: 49,
      discount: 0,
      total: 49,
      currency: "USD",
    },
  });
  const insert = async (rev: number, policy: Matrix) =>
    db.$executeRaw`INSERT INTO "EntitlementRevision" (scope,revision,policy,actor,reason) VALUES ('production',${rev},${JSON.stringify(policy)}::jsonb,'qa','QA only')`;
  const changed = structuredClone(start.policy);
  changed[sku].risk = { mode: "disabled" };
  changed[sku].assistant = { mode: "disabled" };
  changed[sku].credits = { mode: "quota", limit: 2 };
  changed.FREE.dna = { mode: "disabled" };
  await insert(start.revision + 1, changed);
  try {
    assert.equal((await latest("sandbox")).revision, test);
    assert.equal(await canAccessFeature(users.get("FREE")!, "profile"), false);
    assert.equal(await canAccessFeature(users.get(sku)!, "risk"), true);
    const s = await grant(pending, p.id);
    const attempt = await db.checkoutAttempt.create({
      data: {
        orderId: order.id,
        provider: "fixture",
        environment: "test",
        payCurrency: "usd",
        network: "test",
        fixedRate: true,
        status: "finished",
        nextCheck: null,
      },
    });
    await db.checkoutOrder.update({
      where: { id: order.id },
      data: {
        fulfilledBy: attempt.id,
        subscriptionId: s.id,
        fulfilledAt: new Date(),
      },
    });
    assert.equal((await getUserEntitlements(pending)).revision, start.revision);
    assert.equal(await canAccessFeature(pending, "risk"), true);
    assert.equal(
      await canAccessFeature(pending, "strategy", "advanced"),
      false,
    );
    const fresh = await create(),
      term = await grant(fresh, p.id);
    assert.equal(await canAccessFeature(fresh, "risk"), false);
    assert.equal(await canAccessFeature(fresh, "mentor"), false);
    assert.equal(await canAccessFeature(fresh, "weekly", "advanced"), false);
    assert.ok(
      allowed(
        (await getUserEntitlements(users.get("FULL_PATH_90D")!)).rights,
        "weekly",
        "advanced",
      ),
    );
    assert.equal(await getRemainingUsage(fresh, "credits"), 2);
    await assert.rejects(
      consumeUsage({ userId: fresh, feature: "AI Assistant" }),
    );
    assert.equal(await getRemainingUsage(fresh, "credits"), 2);
    const requests = await Promise.allSettled(
      [
        "Trade Chat",
        "Trade Review",
        "AI Coach",
        "Trade Chat",
        "Trade Review",
      ].map((feature) => consumeUsage({ userId: fresh, feature })),
    );
    assert.equal(requests.filter((x) => x.status === "fulfilled").length, 2);
    assert.equal(await checkUsageLimit(fresh, "review"), false);
    assert.equal(await getRemainingUsage(fresh, "credits"), 0);
    await db.subscription.update({
      where: { id: term.id },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    assert.equal((await getUserEntitlements(fresh)).sku, "FREE");
    assert.equal(await canAccessFeature(fresh, "journal"), false);
    await grant(fresh, p.id, 86400000);
    assert.equal((await getUserEntitlements(fresh)).sku, "FREE");
    await assert.rejects(
      db.$executeRaw`UPDATE "EntitlementSnapshot" SET revision=0 WHERE subject=${order.id}`,
    );
    await assert.rejects(
      db.$executeRaw`UPDATE "EntitlementRevision" SET reason='invalid' WHERE scope='production' AND revision=1`,
    );
    console.log(
      "ownership, old/new rights, disabled AI, quota 2/5, pending fulfillment, expiry, future term, immutability passed",
    );
  } finally {
    await insert(start.revision + 2, start.policy);
  }
  assert.equal(await canAccessFeature(users.get("FREE")!, "dna"), true);
  assert.equal((await getUserEntitlements(pending)).revision, start.revision);
  console.log("restore passed");
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
