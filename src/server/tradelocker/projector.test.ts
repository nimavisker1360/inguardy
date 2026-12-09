import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, type TradeLockerConnection } from "@prisma/client";
import { projectTradeLockerPositions } from "./projector";

test("history batches complete trades without duplicates or changing other accounts", async () => {
  const dec = (n: number) => new Prisma.Decimal(n);
  const openedAt = new Date("2024-01-01T00:00:00Z");
  const closedAt = new Date("2025-01-01T00:00:00Z");
  const entry = { side: "buy", quantity: dec(1), filledQuantity: dec(1), averagePrice: dec(10), tradableInstrumentId: "symbol", createdAtProvider: openedAt, modifiedAtProvider: openedAt };
  const exit = { ...entry, side: "sell", averagePrice: dec(12), createdAtProvider: closedAt, modifiedAtProvider: closedAt };
  let rows = [entry];
  let stored: Record<string, unknown> | null = null;
  let created = 0;
  const tx = {
    tradeLockerPosition: { findMany: async () => [] },
    tradeLockerInstrument: { findMany: async () => [{ tradableInstrumentId: "symbol", name: "EURUSD" }] },
    tradeLockerOrder: { findMany: async ({ where }: { where: { connectionId: string } }) => { assert.equal(where.connectionId, "new-connection"); return rows; } },
    tradeLockerExecution: { findMany: async () => [] },
    trade: {
      findUnique: async ({ where }: { where: { accountId_tradeLockerPositionId: { accountId: string } } }) => {
        assert.equal(where.accountId_tradeLockerPositionId.accountId, "new-account"); return stored;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => { created++; stored = { id: "trade", ...data }; return stored; },
      update: async ({ data }: { data: Record<string, unknown> }) => { stored = { ...stored, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) }; return stored; },
    },
  } as unknown as Prisma.TransactionClient;
  const connection = { id: "new-connection", accountId: "new-account", userId: "user" } as TradeLockerConnection;
  await projectTradeLockerPositions(tx, connection, ["position"]);
  assert.equal((stored as unknown as Record<string, unknown>).status, "OPEN");
  rows = [entry, exit];
  await projectTradeLockerPositions(tx, connection, ["position"]);
  assert.equal((stored as unknown as Record<string, unknown>).status, "CLOSED");
  stored = { ...(stored as unknown as Record<string, unknown>), notes: "Journal note", profitLoss: dec(2), reviewStatus: "REVIEWED" };
  await projectTradeLockerPositions(tx, connection, ["position"]);
  assert.equal(created, 1);
  assert.equal(stored.notes, "Journal note");
  assert.equal(Number(stored.profitLoss), 2);
  assert.equal(stored.reviewStatus, "REVIEWED");
});

test("a closing-only TradeLocker history response retains the observed opening side", async () => {
  const dec = (n: number) => new Prisma.Decimal(n);
  let stored: any = { id: "trade", direction: "BUY", status: "OPEN", symbol: "EURUSD", entryPrice: dec(1.1), lotSize: dec(1), openedAt: new Date("2026-09-01") };
  const tx = {
    tradeLockerPosition: { findMany: async () => [] },
    tradeLockerInstrument: { findMany: async () => [] },
    tradeLockerExecution: { findMany: async () => [] },
    tradeLockerOrder: { findMany: async () => [{ side: "sell", quantity: dec(1), averagePrice: dec(1.2), modifiedAtProvider: new Date("2026-09-02") }] },
    trade: {
      findUnique: async () => stored,
      update: async ({ data }: any) => { stored = { ...stored, ...data }; return stored; },
    },
  } as unknown as Prisma.TransactionClient;
  await projectTradeLockerPositions(tx, { id: "connection", accountId: "account" } as TradeLockerConnection, ["42"]);
  assert.equal(stored.status, "CLOSED");
  assert.equal(stored.direction, "BUY");
  assert.equal(Number(stored.entryPrice), 1.1);
  assert.equal(Number(stored.exitPrice), 1.2);
  assert.equal(Number(stored.lotSize), 1);
  assert.equal(stored.openedAt.toISOString(), "2026-09-01T00:00:00.000Z");
});
