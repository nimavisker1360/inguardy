import assert from "node:assert/strict";
import test from "node:test";
import { upsertTradeScreenshot } from "./pending-screenshots";

test("concurrent stage uploads serialize and update the existing screenshot", async () => {
  const screenshots: any[] = [];
  let queue = Promise.resolve();
  let locked = false;
  const tx: any = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      assert.match(sql.join(""), /FOR UPDATE/);
      assert.deepEqual(values, ["trade", "user"]);
      locked = true;
      return [{ id: "trade" }];
    },
    tradeScreenshot: {
      findFirst: async () => { assert.ok(locked); return screenshots[0]; },
      create: async ({ data }: any) => { const row = { id: "image", ...data }; screenshots.push(row); return row; },
      update: async ({ data }: any) => Object.assign(screenshots[0], data),
    },
  };
  const db: any = {
    $transaction: (run: any) => {
      const result = queue.then(async () => { locked = false; return run(tx); });
      queue = result.then(() => undefined);
      return result;
    },
  };
  await Promise.all(["first", "retry"].map(url => upsertTradeScreenshot(db, {
    tradeId: "trade", userId: "user", type: "EXIT", url,
  })));
  assert.equal(screenshots.length, 1);
  assert.equal(screenshots[0].url, "retry");
});
