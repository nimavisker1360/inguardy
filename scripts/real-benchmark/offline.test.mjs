import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rows, generate, scenarios, weights } from "./cases.mjs";
import {
  pairs,
  bounds,
  open,
  reserve,
  finish,
  used,
  limit,
  hard,
  models,
  settlement,
} from "./budget.mjs";
test("reproducible synthetic population and balanced acceptance plan", () => {
  assert.deepEqual(rows, generate());
  assert.equal(rows.length, 285);
  assert.equal(new Set(rows.map((x) => x.symbol)).size, 7);
  assert.deepEqual(
    ["fa", "en", "tr", "ar", "es", "ru", "zh"].map(
      (l) => scenarios.filter((s) => s.lang === l).length,
    ),
    [12, 8, 2, 2, 2, 2, 2],
  );
  assert.equal(
    Object.values(weights).reduce((a, b) => a + b),
    100,
  );
  for (const c of "ABCDE")
    assert.equal(scenarios.filter((s) => s.category === c).length, 6);
  let cents = 2500000,
    peak = cents;
  for (const row of rows) {
    cents += Math.round(
      (row.exit - row.entry) * row.size * (row.side === "long" ? 100 : -100),
    );
    peak = Math.max(peak, cents);
    assert.equal(cents / 100, row.balance);
    assert.equal((peak - cents) / 100, row.drawdown);
  }
});
test("closed price list, max budget, token partitions", () => {
  assert.equal(hard - limit, 300000000);
  assert.throws(() => bounds("other", 384, 30));
  for (const n of [0, NaN, 1025])
    assert.throws(() => bounds(models[1], 384, n));
  assert(
    pairs.reduce((a, p) => a + bounds(p.model, p.s.cap, 1024).total, 0) < limit,
  );
  const r = {
    model: models[2],
    service_tier: "default",
    usage: {
      input_tokens: 100,
      output_tokens: 80,
      input_tokens_details: { cached_tokens: 20, cache_write_tokens: 10 },
      output_tokens_details: { reasoning_tokens: 60 },
    },
  };
  assert.equal(
    settlement(models[2], r, 80).nano,
    70 * 8000 + 20 * 400 + 10 * 10000 + 80 * 40000,
  );
  assert.equal(settlement(models[1], r, 80), null);
  assert.equal(settlement(models[2], r, 79), null);
  assert.equal(settlement(models[2], { ...r, usage: null }, 80), null);
});
test("two connections, crash, duplicate, timeout and over-budget holds", () => {
  const file = join(
    mkdtempSync(join(tmpdir(), "journal-budget-")),
    "offline.sqlite",
  );
  const db = open(file, true),
    other = open(file);
  const [a, b, c] = pairs.map((p) => p.key);
  for (const k of [a, b, c])
    db.prepare("INSERT INTO counts VALUES(?,?)").run(k, 200);
  const amount = reserve(db, a, "one");
  assert.throws(() => reserve(other, b, "two"));
  db.close();
  assert.equal(used(other), amount);
  finish(other, a, null, { failure: "timeout" });
  assert.equal(used(other), amount);
  assert.throws(() => reserve(other, a, "again"));
  assert.throws(() => finish(other, a, 0, {}));
  reserve(other, b, "two");
  finish(other, b, 1200, {});
  assert.equal(used(other), amount + 1200);
  other
    .prepare("INSERT INTO calls VALUES('prior',?,0,NULL,'{}','fixed')")
    .run(limit - used(other));
  assert.throws(() => reserve(other, c, "three"));
  assert.equal(used(other), limit);
  other.close();
});
