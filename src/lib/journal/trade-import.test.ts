import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@/lib/prisma";
import { importTradesForUser, parseImportedTrades, type ImportedTradeRow } from "./trade-import";

test("file import retains all rows, account/ticket identity and journal notes on replay", async (t) => {
  const trades: any[] = [];
  let batches = 0;
  const tx = {
    $queryRaw: async () => [],
    tradingAccount: { findFirst: async () => ({ id: "account" }) },
    checklistTemplate: { findMany: async () => [] },
    trade: {
      findFirst: async ({ where }: any) => {
        assert.equal(where.OR, undefined, "a known ticket must not fall back to price/time matching");
        return trades.find(trade => trade.mt5Ticket === where.mt5Ticket) ?? null;
      },
      create: async ({ data }: any) => { const trade = { id: data.mt5Ticket, ...data }; trades.push(trade); return trade; },
      update: async ({ where, data }: any) => {
        const trade = trades.find(trade => trade.id === where.id);
        Object.assign(trade, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
        return trade;
      },
      deleteMany: async () => { assert.fail("a partial report must never delete existing trades"); },
    },
  };
  const originalTransaction = prisma.$transaction;
  (prisma as any).$transaction = async (run: any) => { batches++; return run(tx); };
  t.after(() => { prisma.$transaction = originalTransaction; });
  const rows: ImportedTradeRow[] = Array.from({ length: 501 }, (_, i) => ({
    ticket: String(i), symbol: "EURUSD", direction: "BUY", entryPrice: 1.1, exitPrice: 1.11,
    profitLoss: -1, entryTime: "2026-09-01T10:00:00Z", exitTime: "2026-09-01T11:00:00Z", notes: "From file",
  }));
  const result = await importTradesForUser({ userId: "user", kind: "mt5-html", rows, fallbackAccountName: "test" });
  assert.equal(result.created, 501);
  assert.equal(batches, 6);
  assert.equal(trades[0].direction, "BUY", "net loss caused by fees must not invert the explicit side");
  trades[0].notes = "My review";
  await importTradesForUser({ userId: "user", kind: "mt5-html", rows: rows.slice(0, 1), fallbackAccountName: "test" });
  assert.equal(trades.length, 501);
  assert.equal(trades[0].notes, "My review");
});

test("parser keeps reused tickets on separate accounts", () => {
  const csv = "ticket,symbol,direction,entryPrice,entryTime,accountName\n42,EURUSD,BUY,1.1,2026-09-01,Account A\n42,EURUSD,BUY,1.1,2026-09-01,Account B";
  assert.equal(parseImportedTrades("excel", csv).rows.length, 2);
});

test("MT5 report retains a breakeven trade with stop and target", () => {
  const csv = "ticket,symbol,direction,entryPrice,exitPrice,profitLoss,entryTime,exitTime,stopLoss,takeProfit\n42,EURUSD,BUY,1.1,1.1,0,2026-09-01,2026-09-02,1.0,1.2";
  const html = `<table>${csv.split("\n").map(line => `<tr>${line.split(",").map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</table>`;
  assert.equal(parseImportedTrades("mt5-html", html).rows.length, 1);
});
