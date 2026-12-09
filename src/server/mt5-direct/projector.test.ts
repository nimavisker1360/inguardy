import assert from "node:assert/strict";
import test from "node:test";
import { Prisma, TradeDirection, TradeReviewStatus, type Mt5DirectConnection } from "@prisma/client";
import { extractInitialProtection, findOpeningOrder, findPositionOrders, persistMt5Deals, projectMt5Positions } from "./projector";
import type { Mt5BridgeOrder } from "./python-bridge";

function order(overrides: Partial<Mt5BridgeOrder>): Mt5BridgeOrder {
  return { ticket: "1", position_id: "42", symbol: "XAUUSD", type: 0, ...overrides };
}

test("historical opening order is matched through the entry deal order id", () => {
  const closing = order({ ticket: "close", type: 1, time_setup_msc: 1000, sl: 0 });
  const opening = order({ ticket: "open", time_setup_msc: 2000, sl: 4473.81, tp: 4550 });
  const matched = findOpeningOrder(findPositionOrders([closing, opening], "42"), ["open"], TradeDirection.BUY);
  assert.equal(matched?.ticket, "open");
  assert.deepEqual(extractInitialProtection(matched), { stopLoss: 4473.81, takeProfit: 4550 });
});

test("position_by_id is recognized but no missing protection is invented", () => {
  const matched = findPositionOrders([order({ position_id: "0", position_by_id: "42", sl: 0, tp: 0 })], "42");
  assert.equal(matched.length, 1);
  assert.deepEqual(extractInitialProtection(matched[0]), { stopLoss: null, takeProfit: null });
});

test("pending opening order types preserve initial protection", () => {
  const pendingBuyLimit = order({ ticket: "limit", type: 2, sl: 4400, tp: 4600 });
  const matched = findOpeningOrder([pendingBuyLimit], [], TradeDirection.BUY);
  assert.equal(matched?.ticket, "limit");
});

test("entry deal linkage recovers an opening order even when MT5 omits its position id", () => {
  const opening = order({ ticket: "linked", position_id: "0", position_by_id: "0", sl: 4400 });
  const matched = findOpeningOrder(findPositionOrders([opening], "42", ["linked"]), ["linked"], TradeDirection.BUY);
  assert.equal(extractInitialProtection(matched).stopLoss, 4400);
});

test("closed trade projection is idempotent and preserves repaired protection and journal data", async () => {
  const openedAt = new Date("2026-09-01T10:00:00.000Z");
  const closedAt = new Date("2026-09-01T11:00:00.000Z");
  const deals = [
    { dealType: 0, entryType: 0, externalOrderId: "open", externalDealId: "d1", executedAt: openedAt, volume: new Prisma.Decimal(1), price: new Prisma.Decimal(4500), commission: new Prisma.Decimal(-1), swap: new Prisma.Decimal(0), fee: new Prisma.Decimal(0), profit: new Prisma.Decimal(0), symbol: "XAUUSD", magic: "7", reason: null },
    { dealType: 1, entryType: 1, externalOrderId: "close", externalDealId: "d2", executedAt: closedAt, volume: new Prisma.Decimal(1), price: new Prisma.Decimal(4510), commission: new Prisma.Decimal(-1), swap: new Prisma.Decimal(0), fee: new Prisma.Decimal(0), profit: new Prisma.Decimal(10), symbol: "XAUUSD", magic: "7", reason: 0 },
  ];
  let stored: Record<string, unknown> | null = null;
  let creates = 0;
  const tx = {
    mt5BrokerDeal: { findMany: async () => deals },
    accountEquitySnapshot: { findFirst: async () => ({ balance: new Prisma.Decimal(10_000), equity: new Prisma.Decimal(10_010) }) },
    symbolSpecification: { findUnique: async () => ({ tickSize: new Prisma.Decimal(0.01), tickValue: new Prisma.Decimal(1) }) },
    trade: {
      findUnique: async () => stored,
      create: async ({ data }: { data: Record<string, unknown> }) => { creates += 1; stored = { id: "trade", ...data }; return stored; },
      update: async ({ data }: { data: Record<string, unknown> }) => { stored = { ...stored, ...data }; return stored; },
    },
  } as unknown as Prisma.TransactionClient;
  const connection = { id: "connection", accountId: "account", userId: "user" } as Mt5DirectConnection;
  const historyOrders = [order({ ticket: "open", sl: 4473.81, tp: 4550, time_setup_msc: openedAt.getTime() })];

  await projectMt5Positions(tx, connection, ["42"], [], historyOrders);
  const firstStored = stored as Record<string, unknown> | null;
  assert.ok(firstStored);
  assert.equal(Number(firstStored.initialStopLoss), 4473.81);
  assert.equal(Number(firstStored.balanceAtOpen), 10_000);
  assert.ok(Number(firstStored.riskAmount) > 0);

  stored = { ...firstStored, notes: "manual journal note", reviewStatus: TradeReviewStatus.REVIEWED };
  await projectMt5Positions(tx, connection, ["42"], [], []);
  const secondStored = stored as Record<string, unknown> | null;
  assert.ok(secondStored);
  assert.equal(creates, 1);
  assert.equal(Number(secondStored.initialStopLoss), 4473.81);
  assert.equal(secondStored.notes, "manual journal note");
  assert.equal(secondStored.reviewStatus, TradeReviewStatus.REVIEWED);
});

test("a position observed before the history window still closes when its exit arrives", async () => {
  const dec = (n: number) => new Prisma.Decimal(n);
  const closedAt = new Date("2026-09-02T10:00:00Z");
  let stored: any = {
    id: "trade", direction: "BUY", symbol: "EURUSD", openedAt: new Date("2026-09-01"),
    entryPrice: dec(1.1), lotSize: dec(1), status: "OPEN", notes: "Keep", reviewStatus: "REVIEWED",
  };
  const tx = {
    mt5BrokerDeal: { findMany: async () => [{
      dealType: 1, entryType: 1, volume: dec(1), price: dec(1.2), executedAt: closedAt,
      commission: dec(-1), swap: dec(0), fee: dec(0), profit: dec(100),
    }] },
    accountEquitySnapshot: { findFirst: async () => null },
    symbolSpecification: { findUnique: async () => null },
    trade: {
      findUnique: async () => stored,
      update: async ({ data }: any) => { stored = { ...stored, ...data }; return stored; },
    },
  } as unknown as Prisma.TransactionClient;
  await projectMt5Positions(tx, { accountId: "account", userId: "user" } as Mt5DirectConnection, ["42"], [], []);
  assert.equal(stored.status, "CLOSED");
  assert.equal(stored.direction, "BUY");
  assert.equal(Number(stored.entryPrice), 1.1);
  assert.equal(Number(stored.profitLoss), 99);
  assert.equal(stored.notes, "Keep");
});

test("MT5 partial close includes realized proceeds while the remainder is open", async () => {
  const dec = (n: number) => new Prisma.Decimal(n);
  let stored: any;
  const tx = {
    mt5BrokerDeal: { findMany: async () => [
      { dealType: 0, entryType: 0, symbol: "EURUSD", executedAt: new Date("2026-09-01"), volume: dec(1), price: dec(1.1), profit: dec(0), commission: dec(-2), swap: dec(0), fee: dec(0) },
      { dealType: 1, entryType: 1, executedAt: new Date("2026-09-02"), volume: dec(0.5), price: dec(1.2), profit: dec(50), commission: dec(-1), swap: dec(-3), fee: dec(-1) },
    ] },
    accountEquitySnapshot: { findFirst: async () => null },
    symbolSpecification: { findUnique: async () => null },
    trade: {
      findUnique: async () => null,
      create: async ({ data }: any) => { stored = data; return data; },
    },
  } as unknown as Prisma.TransactionClient;
  await projectMt5Positions(tx, { accountId: "account", userId: "user" } as Mt5DirectConnection, ["42"], [
    { ticket: "42", identifier: "42", symbol: "EURUSD", type: 0, volume: 0.5, price_open: 1.1, profit: 10, swap: -1 },
  ], []);
  assert.equal(stored.status, "OPEN");
  assert.equal(Number(stored.profitLoss), 52);
});

test("a historical partial exit stays open until the remaining volume exits, and replay counts each deal once", async () => {
  const dec = (n: number) => new Prisma.Decimal(n);
  const openedAt = new Date("2026-09-01T10:00:00Z");
  const partialAt = new Date("2026-09-01T11:00:00Z");
  const closedAt = new Date("2026-09-01T12:00:00Z");
  const deals = [
    { dealType: 0, entryType: 0, symbol: "EURUSD", executedAt: openedAt, volume: dec(1), price: dec(1.1), profit: dec(0), commission: dec(-2), swap: dec(0), fee: dec(0) },
    { dealType: 1, entryType: 1, symbol: "EURUSD", executedAt: partialAt, volume: dec(0.4), price: dec(1.2), profit: dec(40), commission: dec(-1), swap: dec(0), fee: dec(0) },
  ];
  let stored: any = null;
  let creates = 0;
  const tx = {
    mt5BrokerDeal: { findMany: async () => deals },
    accountEquitySnapshot: { findFirst: async () => null },
    symbolSpecification: { findUnique: async () => null },
    trade: {
      findUnique: async () => stored,
      create: async ({ data }: any) => { creates++; stored = { id: "trade", ...data }; return stored; },
      update: async ({ data }: any) => { stored = { ...stored, ...data }; return stored; },
    },
  } as unknown as Prisma.TransactionClient;
  const connection = { accountId: "account", userId: "user" } as Mt5DirectConnection;
  await projectMt5Positions(tx, connection, ["42"], [], []);
  assert.equal(stored.status, "OPEN");
  assert.equal(stored.closedAt, null);
  deals.push({ ...deals[1], executedAt: closedAt, volume: dec(0.6), profit: dec(60) });
  await projectMt5Positions(tx, connection, ["42"], [], []);
  assert.equal(stored.status, "CLOSED");
  assert.equal(stored.closedAt, closedAt);
  assert.equal(Number(stored.profitLoss), 96);
  await projectMt5Positions(tx, connection, ["42"], [], []);
  assert.equal(creates, 1);
  assert.equal(Number(stored.profitLoss), 96);
});

test("an already closed position is not reopened by incomplete history", async () => {
  let updates = 0;
  const tx = {
    mt5BrokerDeal: { findMany: async () => [] },
    trade: {
      findUnique: async () => ({ status: "CLOSED" }),
      update: async () => { updates++; },
    },
  } as unknown as Prisma.TransactionClient;
  await projectMt5Positions(tx, { accountId: "account" } as Mt5DirectConnection, ["42"], [], []);
  assert.equal(updates, 0);
});

test("range history and position recovery persist the same broker deal once", async () => {
  let count = 0;
  const tx = {
    mt5BrokerDeal: { createMany: async ({ data, skipDuplicates }: any) => {
      assert.equal(skipDuplicates, true);
      count = data.length;
      return { count };
    } },
  } as unknown as Prisma.TransactionClient;
  const deal = { ticket: "100", position_id: "42", symbol: "EURUSD", type: 0, entry: 0, time: 1, volume: 1, price: 1.1 };
  await persistMt5Deals(tx, { accountId: "account", id: "connection" } as Mt5DirectConnection, [deal, deal]);
  assert.equal(count, 1);
});
