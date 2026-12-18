// Run with the isolated DNA fixture only. No network, real accounts or gateway.
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { guard } from "./dna-fixture";
import prisma from "../src/lib/prisma";
import { defaultPolicy, suggestionSchema } from "../src/lib/dna-recommendation";
import { execute } from "../src/server/dna/service";
import { inspect, manage } from "../src/server/dna/admin";
import { stats } from "../src/server/dna/stats";
import { source } from "../src/server/dna/seed";
import type { FormView } from "../src/lib/dna";

async function run() {
  guard();
  global.fetch = () => {
    throw Error("Unexpected external request");
  };
  const before = (await stats(30)).conversion;
  const placement = await prisma.academyPlacementAttempt.findMany({
    orderBy: { id: "asc" },
  });
  const form = source();
  const publish = async () => {
    const { selected } = await inspect(0, 30);
    const row = await manage("fixture", {
      op: "publish",
      base: selected,
      form,
    });
    assert("id" in row);
    return row.id!;
  };
  const original = await publish();
  async function start() {
    const { id } = await prisma.user.create({
      data: {
        name: "Isolated fixture",
        email: randomUUID() + "@example.invalid",
      },
    });
    const { form } = await execute(id, {
      op: "start",
      kind: "initial_assessment",
    });
    assert.equal(form!.questions.length, 15);
    return { id, attempt: form! };
  }
  async function complete({ id, attempt }: { id: string; attempt: FormView }) {
    let f = attempt;
    for (let i = 0; i < f.questions.length; i++) {
      const q = f.questions[i];
      const options: Record<string, string> = {
        P1: "over1y",
        P2: "execute",
        P3: "many",
        T1: "unknown",
        T2: "unknown",
        D1: "f0",
        D2: "f0",
        E1: "f0",
        E2: "f0",
      };
      const option =
        options[q.slot] ?? form.items.find((x) => x.id === q.id)!.correct!;
      f = (
        await execute(id, {
          op: "save",
          id: f.id,
          question: q.id,
          option,
          sequence: f.sequence,
          cursor: i + 1,
        })
      ).form!;
    }
    const res = await execute(id, {
      op: "submit",
      id: f.id,
      sequence: f.sequence,
    });
    return suggestionSchema.parse(
      (res.report as { recommendation: unknown }).recommendation,
    );
  }
  const open = await start();
  form.rules.recommendation = structuredClone(defaultPolicy);
  form.rules.recommendation.weights.technical = 0;
  const next = await publish();
  const first = await complete(open);
  assert.equal(first.plan, "FULL_PATH");
  assert.equal(first.version, "fit-1.r" + original);
  const second = await start();
  const current = await complete(second);
  assert.equal(current.plan, "COACH");
  assert.equal(current.version, "fit-1.r" + next);
  const restored = await manage("fixture", {
    op: "rollback",
    base: next,
    source: original,
  });
  assert("id" in restored);
  const read = await execute(second.id, { op: "read", id: second.attempt.id });
  assert.deepEqual(
    (read.report as { recommendation: unknown }).recommendation,
    current,
  );
  await start();
  const order = async (
    userId: string,
    tier: string,
    environment: string,
    status = "paid",
  ) => {
    const plan = await prisma.plan.findUniqueOrThrow({
      where: { slug: tier + "_30D" },
    });
    const o = await prisma.checkoutOrder.create({
      data: {
        userId,
        planId: plan.id,
        planName: plan.name,
        durationDays: 30,
        original: plan.priceUSDT,
        discount: 0,
        total: plan.priceUSDT,
        currency: "USD",
      },
    });
    const a = await prisma.checkoutAttempt.create({
      data: {
        orderId: o.id,
        provider: "whop",
        environment,
        payCurrency: "USD",
        network: "card",
        fixedRate: true,
        paid: plan.priceUSDT,
        status,
        confirmedAt: new Date(),
      },
    });
    const term = await prisma.subscription.create({
      data: {
        userId,
        planId: plan.id,
        status: "ACTIVE",
        startedAt: new Date(),
        expiresAt: new Date(Date.now()+30*86400000),
      },
    });
    await prisma.checkoutOrder.update({
      where: { id: o.id },
      data: { fulfilledAt: new Date(), fulfilledBy: a.id, subscriptionId: term.id },
    });
  };
  await order(second.id, "COACH", "sandbox");
  await order(second.id, "COACH", "production", "refunded");
  await order(open.id, "COACH", "production");
  await order(open.id, "FULL_PATH", "production");
  const after = (await stats(30)).conversion;
  assert.equal(after.started - before.started, 3);
  assert.equal(after.completed - before.completed, 2);
  assert.equal(after.converted - before.converted, 1);
  assert.equal(after.rows.find((r) => r.version === first.version)?.coach, 1);
  assert.equal(after.rows.find((r) => r.version === current.version)?.coach, 0);
  assert.deepEqual(
    await prisma.academyPlacementAttempt.findMany({ orderBy: { id: "asc" } }),
    placement,
  );
  console.log(
    "PASS 15 questions, policy frozen at start, changed weight, rollback, stable report, separate placement",
  );
  console.log(
    "PASS 2/3 completed, 1/2 converted, Full Path to Coach, duplicate renewal, refund and sandbox excluded",
  );
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
