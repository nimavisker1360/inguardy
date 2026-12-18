import { test } from "node:test";
import assert from "node:assert/strict";
import prisma from "@/lib/prisma";
import { source } from "./seed";
import { json } from "./model";
import { action, execute } from "./service";
test("strict DTO", () => {
  for (const bad of [{ score: 100 }, { userId: "other" }])
    assert(
      !action.safeParse({ op: "start", kind: "initial_assessment", ...bad })
        .success,
    );
});
test(
  "test publish, owner, retry, stale tab and double submit",
  { skip: !process.env.DNA_TEST },
  async () => {
    assert.equal(
      process.env.DATABASE_URL,
      "postgresql://dna@127.0.0.1:55974/inguardy_academy_test_dna",
    );
    const user = await prisma.user.create({
      data: { email: crypto.randomUUID() + "@dna.test", name: "flow" },
    });
    const draft = await prisma.dnaRevision.findFirstOrThrow({
      where: { bank: "initial-v1", action: "draft" },
    });
    await prisma.dnaRevision.create({
      data: {
        published: true,
        actor: "fixture",
        source: draft.id,
        action: "test",
        form: json(source()),
      },
    });
    const call = (v: unknown) => execute(user.id, action.parse(v), true);
    const [a, b] = await Promise.all(
      [1, 2].map(() => call({ op: "start", kind: "initial_assessment" })),
    );
    let f = a.form!;
    assert.deepEqual(f, b.form);
    assert.equal(f.questions.length, 15);
    assert.doesNotMatch(
      JSON.stringify(f),
      /"(correct|reason|points|form|rules)":/,
    );
    const id = f.id;
    await assert.rejects(execute("legacy-user", { op: "read", id }));
    await assert.rejects(call({ id, op: "submit", sequence: 0 }));
    await assert.rejects(
      call({
        op: "save",
        id,
        sequence: 0,
        cursor: 0,
        question: f.questions[0].id,
        option: "A",
      }),
    );
    for (const [i, q] of f.questions.entries()) {
      const body = {
        op: "save",
        id,
        sequence: f.sequence,
        cursor: i + 1,
        question: q.id,
        option: q.options[i === 2 ? 2 : 0].id,
      };
      f = (await call(body)).form!;
      if (i === 2) {
        assert(f.conflict);
        await assert.rejects(call(body));
        assert.deepEqual(f, (await call({ id, op: "read" })).form);
      }
    }
    const [r, s] = await Promise.all(
      [1, 2].map(() => call({ op: "submit", id, sequence: f.sequence })),
    );
    assert.deepEqual(r, s);
  },
);
