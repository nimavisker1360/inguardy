import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import {
  createBacktestSessionSchema,
  updateBacktestSessionSchema,
  summarizeBacktestTrades,
  type BacktestSessionRecord,
} from "./backtest-sessions";

test("validates replay session boundaries", () => {
  assert.equal(createBacktestSessionSchema.safeParse({
    symbol: "XAUUSD",
    timeframe: "H1",
    endDate: "2026-09-10",
    historySize: 1000,
    speed: 700,
  }).success, true);

  assert.equal(createBacktestSessionSchema.safeParse({
    symbol: "XAUUSD",
    timeframe: "H2",
    endDate: "2026-09-10",
    historySize: 1000,
    speed: 700,
  }).success, false);
});

test("session creation and saving enforce the expanded replay boundary", () => {
  const settings = { symbol: "XAUUSD", timeframe: "M15", endDate: "2026-09-30" };
  for (const historySize of [2000, 5000, 10000, 10001, 119]) {
    const valid = historySize >= 120 && historySize <= 10000;
    assert.equal(createBacktestSessionSchema.safeParse({ ...settings, historySize }).success, valid);
    assert.equal(updateBacktestSessionSchema.safeParse({ historySize }).success, valid);
  }
});

test("persists the week history setting without adding it to unrelated patches", () => {
  const input = { symbol: "XAUUSD", timeframe: "M15", endDate: "2026-10-30", historySize: 500 };
  assert.equal(createBacktestSessionSchema.parse(input).historyDays, 7);
  assert.equal(createBacktestSessionSchema.parse({ ...input, historyDays: 0 }).historyDays, 0);
  assert.equal(createBacktestSessionSchema.safeParse({ ...input, historyDays: 8 }).success, false);
  assert.equal("historyDays" in updateBacktestSessionSchema.parse({ speed: 700 }), false);
});

test("summarizes only completed backtest trades", () => {
  const trades = [
    { status: "WON", resultR: new Prisma.Decimal(2), profitLoss: new Prisma.Decimal(100) },
    { status: "LOST", resultR: new Prisma.Decimal(-1), profitLoss: new Prisma.Decimal(-50) },
    { status: "OPEN", resultR: null, profitLoss: null },
  ] as BacktestSessionRecord["trades"];

  assert.deepEqual(summarizeBacktestTrades(trades), {
    totalTrades: 2,
    wins: 1,
    losses: 1,
    winRate: 50,
    netR: 1,
    netProfitLoss: 50,
  });
});
