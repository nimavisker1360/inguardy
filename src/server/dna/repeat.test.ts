import { test } from "node:test";
import assert from "node:assert/strict";
import { day } from "@/lib/billing";
import { groups, notes, schedule, trend } from "./repeat";
import { courses, member } from "../../../scripts/dna-fixture";
import { execute } from "./service";
import { draw } from "./engine";
import { source } from "./seed";
import { reportFor } from "./report";
import { json } from "./model";
import prisma from "@/lib/prisma";
test("UTC boundary, rotation, free and paid eligibility", () => {
  const rows = [
    { id: "a", kind: "initial_assessment", submittedAt: new Date(1000) },
  ];
  assert.deepEqual(
    schedule(rows, true, 30 * day + 999).map((x) => x.ready),
    [false, true, false],
  );
  assert.deepEqual(
    schedule(rows, true, 30 * day + 1000).map((x) => x.ready),
    [true, true, true],
  );
  assert.equal(schedule(rows, false).length, 1);
  for (let i = 0; i < 2; i++)
    assert.deepEqual(groups("monthly", i), [
      "K1",
      "K2",
      "T" + (i + 1),
      "T" + (i + 3),
      "R1",
      "R2",
      "E1",
      "E2",
      "D1",
      "D2",
    ]);
});
test(
  "expired access, same-kind race, no journal, version isolation",
  { skip: !process.env.DNA_TEST },
  async () => {
    await courses();
    const f = source(),
      sample = draw(f, []),
      answers = Object.fromEntries(sample.map((x) => [x.id, x.order[0]]));
    const revisionId = (
      await prisma.dnaRevision.findFirstOrThrow({
        where: { published: true },
        orderBy: { id: "desc" },
      })
    ).id;
    for (const expired of [true, false]) {
      const { id: userId } = await prisma.user.create({
        data: { name: "test", email: crypto.randomUUID() + "@dna.test" },
      });
      await member(userId, "COACH", expired);
      const data = {
        revisionId,
        userId,
        algorithm: "dna-1",
        kind: "initial_assessment",
        sample: json(sample),
        answers,
        result: json(reportFor(f, sample, answers)),
        excluded: true,
        submittedAt: new Date(Date.now() - 31 * day),
        startedAt: new Date(Date.now() - 31 * day - 10000),
      };
      const prior = await prisma.dnaAttempt.create({ data });
      const monthly = () =>
        execute(userId, { op: "start", kind: "monthly" }, true);
      if (expired) await assert.rejects(monthly());
      else {
        const runs = await Promise.all([monthly(), monthly()]);
        assert.equal(runs[0].form?.questions.length, 10);
        assert.deepEqual(runs[0], runs[1]);
        const extra = await execute(
          userId,
          { op: "start", kind: "supplement" },
          true,
        );
        assert.equal(extra.form?.questions.length, 10);
        assert.equal(await notes(userId, new Date()), null);
        const account = await prisma.tradingAccount.create({
          data: { userId, name: "Demo" },
        });
        await prisma.trade.createMany({
          data: Array.from({ length: 5 }, (_, i) => ({
            userId,
            accountId: account.id,
            direction: "BUY" as const,
            status: "CLOSED" as const,
            closedAt: new Date(),
            symbol: "TEST",
            notes: i < 3 ? "logged" : null,
          })),
        });
        assert.equal((await notes(userId, new Date()))?.noted, 3);
      }
      assert.equal(
        (
          await execute(
            userId,
            { op: "start", kind: "initial_assessment" },
            true,
          )
        ).form?.questions.length,
        15,
      );
      const other = await prisma.dnaRevision.create({
        data: {
          bank: "test",
          actor: "fixture",
          action: "draft",
          form: json(f),
        },
      });
      await prisma.dnaAttempt.create({
        data: { ...data, revisionId: other.id },
      });
      await prisma.dnaAttempt.create({ data: { ...data, kind: "supplement" } });
      assert.equal((await trend(userId, prior.id)).length, 1);
      assert((await execute(userId, { op: "read", id: prior.id })).report);
    }
  },
);
