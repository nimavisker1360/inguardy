import { test } from "node:test";
import assert from "node:assert/strict";
import { manage, inspect } from "./admin";
import { source, seed } from "./seed";
import { attribute } from "./stats";
import { day } from "@/lib/billing";
import prisma from "@/lib/prisma";
import { guard } from "../../../scripts/dna-fixture";
import { valid } from "./validate";
import { execute } from "./service";
test("import rejects media, translations, wrong keys and totals", async () => {
  for (const modify of [
    (b: ReturnType<typeof source>) => (b.items[9].correct = "unknown"),
    (b: ReturnType<typeof source>) => (b.items[0].prompt.en = ""),
    (b: ReturnType<typeof source>) => b.rules.weights.T++,
    (b: ReturnType<typeof source>) => (b.items[15].chart!.bars[0].h = -1),
  ]) {
    const form = source();
    modify(form);
    assert.throws(() => valid(form));
    await assert.rejects(manage("test", { op: "diff", base: 1, form }));
  }
});
test("attribute once, within 7 days to latest report", () => {
  const events = [1, 3].map((i) => ({
    userId: "u",
    id: String(i),
    submittedAt: new Date(day * i),
  }));
  const paid = { userId: "u", id: "a", at: new Date(10 * day) };
  assert.equal(attribute(events, [paid, paid]), 1);
  assert.equal(attribute(events, [paid], new Set(["1"])), 0);
  assert.equal(attribute(events, [{ ...paid, at: new Date(10 * day + 1) }]), 0);
});
test(
  "draft preservation, simulation, guarded publish, rollback, frozen open attempt",
  { skip: !process.env.DNA_TEST },
  async () => {
    guard();
    const read = () => inspect(0, 30);
    const start = await read(),
      form = source();
    if (!start.available) {
      await manage("test-setup", { op: "publish", base: start.selected, form });
    }
    const baseline = await read();
    const old = baseline.versions.find((v) => v.published)!;
    const actor = "admin-fixture";
    const { id } = await prisma.user.create({
      data: { name: "QA", email: crypto.randomUUID() + "@dna.test" },
    });
    const before = await execute(
      id,
      { op: "start", kind: "initial_assessment" },
      true,
    );
    const sample = await manage(actor, { op: "sample", form });
    assert("questions" in sample && sample.questions);
    const answers = Object.fromEntries(
      sample.questions.map((q) => [q.id, q.options[0].id]),
    );
    const result = await manage(actor, {
      op: "grade",
      form,
      ids: sample.questions.map((q) => q.id),
      answers,
    });
    assert("report" in result);
    assert.equal((await read()).metrics.started, start.metrics.started);
    form.items
      .filter((q) => q.slot === "P1")
      .forEach((q) => (q.active = false));
    await assert.rejects(
      manage(actor, { op: "publish", base: baseline.selected, form }),
    );
    await manage(actor, { op: "save", base: baseline.selected, form });
    await assert.rejects(
      manage(actor, { op: "save", base: baseline.selected, form }),
    );
    assert.equal((await seed(prisma, true)).delta.changed.length, 3);
    form.items[0].active = true;
    await manage(actor, { op: "publish", base: (await read()).selected, form });
    assert.deepEqual(
      before,
      await execute(id, { op: "read", id: before.form!.id }),
    );
    await manage(actor, {
      op: "rollback",
      base: (await read()).selected,
      source: old.id,
    });
    assert.deepEqual((await read()).form, source());
  },
);
