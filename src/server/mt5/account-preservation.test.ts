import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { resolveCanonicalMt5Account } from "./trade-journal-service";
import type { VerifiedJournalAccount } from "./verify-journal-secret";

test("binding an EA key never merges or deletes an older account with the same login", async () => {
  const old = { id: "old", mt5AccountNumber: "123", trades: ["old-trade"], broker: "Broker A" };
  const pending = { id: "new", userId: "user", mt5AccountNumber: null, broker: "Broker B" } as unknown as VerifiedJournalAccount;
  const calls: unknown[] = [];
  const tx = { tradingAccount: { updateMany: async (input: { where: { id: string }; data: { mt5AccountNumber: string } }) => {
    assert.equal(input.where.id, "new"); calls.push(input); return { count: 1 };
  } } } as unknown as Prisma.TransactionClient;
  const result = await resolveCanonicalMt5Account(tx, pending, { accountNumber: "123" }, true);
  assert.equal(result.id, "new");
  assert.equal(calls.length, 1);
  assert.deepEqual(old, { id: "old", mt5AccountNumber: "123", trades: ["old-trade"], broker: "Broker A" });
});

test("concurrent use of a key for another account cannot overwrite its binding", async () => {
  const tx = { tradingAccount: { updateMany: async () => ({ count: 0 }) } } as unknown as Prisma.TransactionClient;
  await assert.rejects(resolveCanonicalMt5Account(tx, { id: "bound", userId: "user" } as VerifiedJournalAccount,
    { accountNumber: "different" }, true), /already bound/);
});
