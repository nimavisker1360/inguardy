import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@/lib/prisma";
import { saveMt5JournalTrade } from "./trade-journal-service";
import type { VerifiedJournalAccount } from "./verify-journal-secret";
import type { Mt5JournalPayload } from "./schemas";

for (const platform of ["MT4", "MT5"]) test(`${platform} EA events preserve ticket identity, totals and final state across retries and reordering`, async (t) => {
  const trades = new Map<string, any>();
  const events: any[] = [];
  let locked = false;
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      if (sql.join("").includes("FOR UPDATE")) locked = true;
      return [];
    },
    tradingAccount: { update: async () => ({}) },
    mt5JournalEvent: {
      findFirst: async ({ where }: any) => events.find(e => e.dealTicket === where.dealTicket && e.mt5Ticket === where.mt5Ticket),
      createMany: async ({ data }: any) => {
        if (events.some(e => e.eventKey === data.eventKey && e.mt5Ticket === data.mt5Ticket && e.eventType === data.eventType)) return { count: 0 };
        events.push({ id: String(events.length), ...data }); return { count: 1 };
      },
    },
    trade: {
      findFirst: async ({ where }: any) => {
        assert.ok(locked, "accumulated values must be read after acquiring the lock");
        assert.equal(typeof where.mt5Ticket, "string", "never merge tickets using trade attributes");
        return trades.get(where.mt5Ticket) ?? null;
      },
      create: async ({ data }: any) => {
        const trade = { id: data.mt5Ticket, ...data }; trades.set(data.mt5Ticket, trade); return trade;
      },
      update: async ({ where, data }: any) => {
        const trade = trades.get(where.id);
        Object.assign(trade, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
        return trade;
      },
    },
    tradeUpdateLog: { create: async () => ({}) },
  };
  const originalTransaction = prisma.$transaction;
  const originalChallenges = prisma.propFirmChallenge.findMany;
  (prisma as any).$transaction = async (run: any) => { locked = false; return run(tx); };
  (prisma.propFirmChallenge as any).findMany = async () => [];
  t.after(() => { prisma.$transaction = originalTransaction; prisma.propFirmChallenge.findMany = originalChallenges; });
  const account = { id: "account", userId: "user", name: "123", mt5AccountNumber: "123", platform } as VerifiedJournalAccount;
  const payload = (overrides: Partial<Mt5JournalPayload>): Mt5JournalPayload => ({
    secret: "test", accountNumber: "123", currency: "USD", ticket: "42", eventType: "open", symbol: "EURUSD", side: "BUY",
    openedAt: "2026-09-01T10:00:00Z", entryPrice: 1.1, lot: 1, ...overrides,
  });
  const save = (overrides: Partial<Mt5JournalPayload>) => saveMt5JournalTrade({ account, payload: payload(overrides), shouldBindAccountNumber: false });

  await save({ eventType: "close", dealTicket: "final", profitLoss: 20, commission: -2, exitPrice: 1.2, closedAt: "2026-09-01T11:00:00Z" });
  await save({ eventType: "partial_close", dealTicket: "partial", profitLoss: 5, commission: -1, exitPrice: 1.15, lot: 0.5 });
  await save({ dealTicket: "opening", commission: -1 });
  await save({ dealTicket: "opening", commission: -1 });
  await save({ eventType: "update", stopLoss: 0.8 });
  await save({ eventType: "close", dealTicket: "partial", profitLoss: 5, commission: -1 });
  const completed = trades.get("42");
  assert.equal(completed.status, "CLOSED");
  assert.equal(Number(completed.profitLoss), 25);
  assert.equal(Number(completed.commission), -4);
  assert.equal(Number(completed.exitPrice), 1.2);
  assert.equal(completed.closedAt.toISOString(), "2026-09-01T11:00:00.000Z");
  assert.equal(completed.source, platform);
  await save({ eventType: "close", dealTicket: "earlier-close", profitLoss: 7, commission: -1, exitPrice: 1.15, closedAt: "2026-09-01T10:30:00Z" });
  assert.equal(Number(completed.profitLoss), 32);
  assert.equal(completed.closedAt.toISOString(), "2026-09-01T11:00:00.000Z");
  assert.equal(Number(completed.exitPrice), 1.2);

  await save({ ticket: "43", dealTicket: "second-open" });
  await save({ ticket: "44", eventType: "update" });
  assert.equal(trades.size, 3, "identical trades with distinct tickets remain independent");
});
