import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./seed";
import { defaults, slots, type Sample, type Answers } from "./model";
import { adapt, draw, score, level, weighted } from "./engine";
const f = source();
let seed = 42;
const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
test("1000 balanced draws, avoid last two, stable options and adaptation", () => {
  const history: Sample[] = [];
  for (let i = 0; i < 1000; i++) {
    const s = draw(f, history, slots, random);
    assert.deepEqual(
      s.map((x) => f.items.find((q) => q.id === x.id)!.slot),
      slots,
    );
    assert(
      !history
        .slice(0, 2)
        .flat()
        .some((a) => s.some((b) => b.id === a.id)),
    );
    for (const x of s)
      if ("KTR".includes(x.id[0])) assert.equal(x.order[4], "unknown");
    assert.equal(adapt(f, s, { [s[0].id]: "over1y" })[5], s[7]);
    assert.equal(adapt(f, s, { [s[0].id]: "never" })[5], s[5]);
    history.unshift(s);
  }
  assert.throws(() => draw({ ...f, items: f.items.slice(3) }, []));
});
test("weighted raw boundaries", () => {
  assert.equal(weighted({ K: 100, T: 75, R: 50, E: 50, D: 50 }, defaults), 65);
  assert.deepEqual(
    [0, 39.999, 40, 60, 75, 90, 100].map((n) => level(n, defaults)),
    [
      "Beginner",
      "Beginner",
      "Developing",
      "Intermediate",
      "Advanced",
      "Expert",
      "Expert",
    ],
  );
});
test("min, max, unknown, partial and missing", () => {
  const s = draw(f, [], slots, random),
    a: Answers = {};
  for (const { id, order } of s)
    a[id] =
      f.items.find((x) => x.id === id)!.correct ?? order[id[0] === "D" ? 3 : 0];
  assert.equal(score(f, s, a).total, 100);
  for (const x of s) x.order.reverse();
  assert.equal(score(f, s, a).total, 100);
  for (const { id } of s)
    if ("KTR".includes(id[0])) a[id] = "unknown";
    else if ("ED".includes(id[0])) a[id] = id[0] === "D" ? "f0" : "f3";
  assert.equal(score(f, s, a).total, 0);
  a[s[11].id] = "f4";
  assert.equal(score(f, s, a).scores.E.count, 1);
  assert.equal(score(f, s, a).total, null);
  a[s[12].id] = "f4";
  assert.equal(score(f, s, a).scores.E.value, null);
  assert.equal(score(f, s, a).level, null);
  assert.throws(() => score(f, s, {}));
});
