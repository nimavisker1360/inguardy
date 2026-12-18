// Run only against the disposable, seeded V2 lab. Never change a purchased snapshot.
import db from "../src/lib/prisma";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  claimAiRequest,
  finishAiRequest,
  readAiAllowance,
  aiQuotaResponse,
} from "../src/server/ai/daily-quota";
import { getUserEntitlements, latest } from "../src/server/entitlements";
import { settings } from "../src/server/ai/meter";
async function main() {
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const url = new URL(process.env[key]!);
    assert.equal(url.host, "127.0.0.1:55975");
    assert.equal(url.pathname, "/subfinal_proposal_test");
  }
  assert.equal(
    (
      await db.$queryRaw<{ name: string }[]>`select current_database() as name`
    )[0].name,
    "subfinal_proposal_test",
  );
  const book = await settings();
  const { policy, revision } = await latest("production");
  const targets = [3, 5, 7, 10, 10, 15, 20, 30];
  const offers = ["COACH", "FULL_PATH"].flatMap((t) =>
    [30, 90, 180, 365].map((d) => t + "_" + d + "D"),
  );
  for (const [i, key] of offers.entries()) {
    assert.equal(book.proposal[key], targets[i]);
    policy[key].credits = { mode: "quota", limit: targets[i] };
  }
  await db.$executeRaw`INSERT INTO "EntitlementRevision"(scope, revision, actor, reason, policy)
    VALUES ('production', ${revision + 1}, 'local-test', 'Disposable quota test', ${JSON.stringify(policy)}::jsonb)`;
  for (const sku of offers) {
    const p = await db.plan.findUniqueOrThrow({ where: { slug: sku } });
    const userId = randomUUID();
    await db.user.create({
      data: {
        id: userId,
        email: userId + "@example.test",
        name: "Quota lab",
        subscriptions: {
          create: {
            planId: p.id,
            startedAt: new Date(),
            expiresAt: new Date(Date.now() + 86400000),
            status: "ACTIVE",
          },
        },
      },
    });
    const n = book.proposal[sku];
    assert.equal((await getUserEntitlements(userId)).rights.credits.limit, n);
    const usage = () => readAiAllowance(userId);
    const req = (key = randomUUID()) =>
      claimAiRequest({
        userId,
        feature: "AI Coach",
        meter: { key, temporary: false, hold: 0.01, model: "gpt-6.2-sol" },
      });
    const key = randomUUID();
    const first = await req(key);
    await assert.rejects(req(key), (e) => aiQuotaResponse(e)?.status === 409);
    await finishAiRequest(first, false);
    assert.equal((await usage()).remaining, n);
    const again = await req(key);
    await finishAiRequest(again, true);
    await assert.rejects(req(key), (e) => aiQuotaResponse(e)?.status === 409);
    const pending = await Promise.allSettled(
      Array.from({ length: n + 2 }, () => req()),
    );
    const ids = pending
      .filter((x) => x.status === "fulfilled")
      .map((x) => x.value);
    assert.equal(ids.length, n - 1);
    await Promise.all(ids.map((i) => finishAiRequest(i, true)));
    assert.equal((await usage()).remaining, 0);
    await assert.rejects(req(), (e) => aiQuotaResponse(e)?.status === 429);
    console.log(
      "PASS",
      sku,
      n,
      "duplicate, failure, retry, parallel reservation and exhaustion",
    );
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
