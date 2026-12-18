import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import db from "../src/lib/prisma";
import { tradeQuery } from "../src/server/ai/trade-query";

async function reproduce() {
  const url = "postgresql://lab@127.0.0.1:55438/router_test_ai";
  assert.equal(process.env.DATABASE_URL, url);
  assert.equal(process.env.DIRECT_URL, url);
  const {
    id: userId,
    tradingAccounts: [{ id: accountId }],
  } = await db.user.create({
    data: {
      name: "Audit",
      email: randomUUID() + "@example.invalid",
      tradingAccounts: { create: { name: "Lab" } },
    },
    include: { tradingAccounts: true },
  });
  const rows: [string, string, number][] = [
    ["2024-12-31T20:59", "XAUUSD", 1],
    ["2024-12-31T21:00", "XAUUSD", 4],
    ["2025-12-31T20:59", "XAUUSD", 3],
    ["2025-12-31T21:00", "XAUUSD", -2],
    ["2026-11-30T21:00", "XAUUSD", -2],
    ["2026-12-17T05:59", "AAPL", 1],
    ["2026-12-17T06:00", "XAUUSD", 1],
    ["2026-12-17T08:59", "AAPL", 2],
    ["2026-12-17T09:00", "XAUUSD", -3],
    ["2026-12-17T21:00", "AAPL", 2],
    ["2026-12-18T06:00", "XAUUSD", 1],
    ["2026-12-18T07:00", "EURUSD", -1],
  ];
  await db.trade.createMany({
    data: rows.map(([time, symbol, profitLoss]) => ({
      userId,
      accountId,
      symbol,
      profitLoss,
      openedAt: new Date(time + "Z"),
      closedAt: new Date(Date.parse(time + "Z") + 1000),
      commission: 0,
      status: "CLOSED",
      direction: "BUY",
    })),
  });
  const cases: [string, number[][]][] = [
    ["نرخ برد معاملات طلا در سال ۲۰۲۵", [[2, 100]]],
    [
      "نرخ برد امروز و دیروز",
      [
        [3, 200 / 3],
        [4, 75],
      ],
    ],
    ["نرخ برد معاملات AAPL دیروز", [[2, 100]]],
    ["نرخ برد دیروز از ساعت ۹ تا ۱۲", [[2, 100]]],
    ["نرخ برد معاملات طلا قبل از 2026-12-01", [[4, 75]]],
  ];
  const failures: string[] = [];
  for (const [prompt, expected] of cases) {
    const { answer, meta } = await tradeQuery(
      userId,
      null,
      prompt,
      "fa",
      "Europe/Istanbul",
      new Date("2026-12-18T12:00Z"),
    );
    console.log(prompt + "\n" + answer);
    try {
      assert.deepEqual(
        meta.groups.map((g) => [g.entries[0].n, g.entries[0].value]),
        expected,
      );
      if (expected.length === 2)
        assert.match(answer, /-8\.3333 pp.*-11\.1111%/);
    } catch {
      failures.push(prompt);
    }
  }
  assert.deepEqual(failures, []);
}
reproduce().finally(() => db.$disconnect());
