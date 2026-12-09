import assert from "node:assert/strict";
import { test } from "node:test";
import { boundedHistoryBatch, completeHistory } from "./history-import";

test("capped history includes every boundary record, even within a second", async () => {
  const all = [0, 1, 2, 499, 500, 501, 999, 1000];
  const rows = await completeHistory({ from: 0, to: 1000, fetch: async (from, to) => {
    const matches = all.filter(t => t >= from && t <= to);
    return { rows: matches.slice(0, 2), hasMore: matches.length > 2 };
  } });
  assert.deepEqual(rows, all);
});
test("unrecoverable provider truncation fails instead of silently skipping history", async () => {
  await assert.rejects(completeHistory({ from: 1, to: 1, fetch: async () => ({ rows: [1], hasMore: true }) }), /without skipping/);
});
test("large imports reduce the batch and return the actual checkpoint", async () => {
  const result = await boundedHistoryBatch({ from: new Date(0), to: new Date(8000), limit: 2,
    fetch: async to => Array.from({ length: to.getTime() / 1000 }, (_, i) => i), size: rows => rows.length });
  assert.equal(result.to.getTime(), 2000);
  assert.deepEqual(result.snapshot, [0, 1]);
});
