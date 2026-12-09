import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, type CtraderDirectConnection } from "@prisma/client";
import { projectCtraderPositions } from "./projector";
import type { CtraderAccountSnapshot } from "./open-api-client";

test("replaying cTrader history retains account isolation and journal edits", async () => {
  const dec = (n: number) => new Prisma.Decimal(n);
  const base = { symbolId: "1", symbol: "EURUSD", volume: dec(1), commission: dec(-1), swap: dec(0), fee: dec(0) };
  const deals = [
    { ...base, isClosing: false, tradeSide: 1, executedAt: new Date("2024-01-01"), price: dec(1.1), profit: dec(0) },
    { ...base, isClosing: true, tradeSide: 2, executedAt: new Date("2024-01-02"), price: dec(1.2), profit: dec(100) },
  ];
  let stored: Record<string, unknown> | null = null;
  let creates = 0;
  const tx = {
    ctraderBrokerDeal: { findMany: async ({ where }: { where: { accountId: string } }) => {
      assert.equal(where.accountId, "new-account"); return deals;
    } },
    trade: {
      findUnique: async ({ where }: { where: { accountId_mt5Ticket: { accountId: string } } }) => {
        assert.equal(where.accountId_mt5Ticket.accountId, "new-account"); return stored;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => { creates++; stored = { id: "trade", ...data }; return stored; },
      update: async ({ data }: { data: Record<string, unknown> }) => { stored = { ...stored, ...data }; return stored; },
    },
  } as unknown as Prisma.TransactionClient;
  const connection = { id: "new-connection", accountId: "new-account", userId: "user" } as CtraderDirectConnection;
  const snapshot = { positions: [], positionPnls: [], symbols: [], fullSymbols: [], trader: { moneyDigits: 2 } } as unknown as CtraderAccountSnapshot;
  await projectCtraderPositions(tx, connection, snapshot, ["42"]);
  stored = { ...(stored as unknown as Record<string, unknown>), notes: "Keep this note", reviewStatus: "REVIEWED" };
  await projectCtraderPositions(tx, connection, snapshot, ["42"]);
  assert.equal(creates, 1);
  assert.equal(stored.notes, "Keep this note");
  assert.equal(stored.status, "CLOSED");
  assert.equal(stored.reviewStatus, "REVIEWED");
});

test("cTrader zero unrealized PnL is a valid value, not missing data", async () => {
  let stored: any;
  const tx = {
    ctraderBrokerDeal: { findMany: async () => [] },
    trade: {
      findUnique: async () => null,
      create: async ({ data }: any) => { stored = data; return data; },
    },
  } as unknown as Prisma.TransactionClient;
  const snapshot = {
    positions: [{ positionId: "42", price: 1.1, commission: -200, swap: -100,
      tradeData: { symbolId: "1", tradeSide: 1, volume: 10000000, openTimestamp: Date.now() } }],
    positionPnls: [{ positionId: "42", netUnrealizedPnL: 0 }], positionPnlMoneyDigits: 2,
    symbols: [{ symbolId: "1", symbolName: "EURUSD" }], fullSymbols: [], trader: { moneyDigits: 2 },
  } as unknown as CtraderAccountSnapshot;
  await projectCtraderPositions(tx, { accountId: "account", userId: "user" } as CtraderDirectConnection, snapshot, ["42"]);
  assert.equal(Number(stored.profitLoss), 0);
});
