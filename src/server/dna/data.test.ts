import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { enabled } from "./model";
export function testDB() {
  const url = process.env.DATABASE_URL;
  assert(
    url &&
      url === process.env.DIRECT_URL &&
      /^postgresql:\/\/dna@127\.0\.0\.1:55974\/inguardy_academy_test_dna$/.test(
        url,
      ),
  );
  return new PrismaClient();
}
test("flag defaults off and can be rolled back", () => {
  const prev = process.env.ASSESSMENT_ENABLED;
  delete process.env.ASSESSMENT_ENABLED;
  assert(!enabled());
  process.env.ASSESSMENT_ENABLED = "true";
  assert(enabled());
  process.env.ASSESSMENT_ENABLED = prev ?? "";
});
test(
  "legacy migration and concurrent writes",
  { skip: !process.env.DNA_TEST },
  async () => {
    const db = testDB();
    try {
      const a = await db.academyPlacementAttempt.findUniqueOrThrow({
        where: { id: "legacy-attempt" },
        include: { revision: true },
      });
      assert.equal(
        (a.revision.form as { questions: number[] }).questions.length,
        20,
      );
      assert(!a.revision.published);
      assert.deepEqual(a.responses, [1]);
      const user = await db.user.create({
        data: { email: crypto.randomUUID() + "@dna.test", name: "test" },
      });
      const r = await db.dnaRevision.create({
        data: { bank: "test", actor: "test", form: {}, action: "test" },
      });
      const data = {
        revisionId: r.id,
        kind: "initial_assessment",
        algorithm: "test",
        userId: user.id,
        sample: [],
        excluded: true,
      };
      const writes = await Promise.allSettled(
        [0, 1].map(() => db.dnaAttempt.create({ data })),
      );
      assert.equal(writes.filter((x) => x.status === "fulfilled").length, 1);
      await assert.rejects(
        db.dnaRevision.update({
          where: { id: r.id },
          data: { form: { test: 1 } },
        }),
      );
    } finally {
      await db.$disconnect();
    }
  },
);
