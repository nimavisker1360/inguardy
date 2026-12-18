// Run in an isolated test database after the browser scenario. No access to production jobs.
import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import { branchRun, readJob, type RunOutput } from "../src/server/ai-backtest/jobs";
import type { Rules } from "../src/lib/ai-backtest/rules";
import { providerReport } from "../src/server/market-intelligence/provider-transport";
import { setTimeout as delay } from "node:timers/promises";

async function audit() {
  const url = new URL(process.env.DATABASE_URL!);
  assert(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.includes("_test_"));
  const row = await prisma.aiBacktestJob.findUniqueOrThrow({ where: { id: process.argv[2] } });
  const { userId, id } = row;
  assert.equal(row.status, "completed");
  assert.equal(row.csv, null);
  assert.equal(await prisma.tradingAccount.count({ where: { userId } }), 0);
  const rules = (row.input as unknown as { rules: Rules }).rules;
  const report = row.output as unknown as RunOutput;
  const { dataset, main } = report;
  const { start, candles, testBars, warmupBars, minutes } = dataset.main;
  assert.equal(rules.dataSource.kind, "inguardy");
  assert.equal(rules.timeframe, "M5");
  assert.equal(rules.timezone, "Europe/London");
  assert.deepEqual(rules.session, { start: "08:00", end: "16:00", closeAtEnd: false });
  const gold = rules.symbol === "XAUUSD";
  const fx = ["EURUSD", "GBPUSD"].includes(rules.symbol);
  const scale = fx ? 100000 : gold ? 1000 : 100,
    slip = fx || gold ? 1 : 100,
    spread = fx ? 12 : gold ? 20 : 1000,
    stopTicks = (fx ? 0.0015 : gold ? 3 : 150) * scale;
  const ema = (n: number) => {
    let value = 0;
    return candles.map(
      ({ close }, i) => (value = i < n ? (value * i + close) / (i + 1) : value + ((close - value) * 2) / (n + 1)),
    );
  };
  const fast = ema(9),
    slow = ema(21),
    tick = (x: number) => Math.round(x * scale);
  let n = 0;
  // The checked samples are entirely in BST and EDT. Entries are next-open after close.
  for (let i = candles.findIndex((c) => Date.parse(c.time) >= start) + 1; i < candles.length; i++) {
    const b = candles[i],
      hour = +b.time.slice(11, 13);
    if (hour < 7 || hour >= 15 || fast[i - 2] > slow[i - 2] || fast[i - 1] <= slow[i - 1]) continue;
    const entry = tick(b.open) + spread + slip,
      stop = entry - stopTicks,
      target = entry + 2 * stopTicks;
    let price = 0;
    for (; i < candles.length; i++) {
      const bar = candles[i];
      const lower = minutes[bar.time];
      for (const m of lower?.length === 5 ? lower : [bar]) {
        if (tick(m.open) <= stop) price = tick(m.open);
        else if (tick(m.open) >= target) price = target;
        else if (tick(m.low) <= stop) price = stop;
        else if (tick(m.high) >= target) price = target;
        if (price) break;
      }
      if (price) break;
      if (i === candles.length - 1) {
        price = tick(bar.close);
        break;
      }
    }
    const trade = main.trades[n++];
    assert.equal(trade.entryBar, b.time);
    assert.equal(trade.exitBar, candles[i].time);
    assert.equal(trade.lots, 0.1);
    assert.deepEqual([trade.entry, trade.stop!, trade.target!, trade.exit].map(tick), [
      entry,
      stop,
      target,
      price - slip,
    ]);
    let swap = 0;
    for (let t = Date.parse(b.time.slice(0, 10)) + 21 * 3600000; t <= Date.parse(candles[i].time); t += 86400000) {
      const dow = new Date(t).getUTCDay();
      if (dow >= 1 && dow <= 5) swap -= (fx ? 0.5 : gold ? 2 : 1.5) * (dow === 3 ? 3 : 1);
    }
    const net = ((price - slip - entry) / scale) * (fx ? 10000 : gold ? 10 : 0.1) - (fx || gold ? 0.7 : 2) + swap;
    assert(Math.abs(trade.net - net) < 1e-6);
  }
  assert.equal(n, main.trades.length);
  console.log({
    symbol: rules.symbol,
    start: rules.startDate,
    end: rules.endDate,
    testBars,
    warmupBars,
    checked: n,
    ambiguous: main.ambiguous,
    resolved: main.trades.filter((t) => t.resolved).length,
    net: main.trades.reduce((s, t) => s + t.net, 0),
    wins: main.trades.filter((t) => t.net > 0).length,
    drawdown: Math.max(...main.equity.map((b) => b.drawdown)),
  });
  await assert.rejects(readJob("another-user", id, { page: 1, evaluation: false, trade: 0 }));
  const before = (await providerReport()).totalToday;
  const job = await branchRun(userId, id, "repeat");
  for (let i = 0; i < 45; i++) {
    const next = await prisma.aiBacktestJob.findUniqueOrThrow({ where: { id: job.id } });
    if (next.status === "completed") {
      const repeated = next.output as unknown as RunOutput;
      assert.equal(repeated.dataset.dataVersion, dataset.dataVersion);
      assert.deepEqual(repeated.main, main);
      assert.equal((await providerReport()).totalToday, before);
      console.log("Identical repeat and no new external credits");
      return;
    }
    assert.notEqual(next.status, "failed");
    await delay(1000);
  }
  throw Error("Start the worker for the isolated database.");
}
audit().finally(() => prisma.$disconnect());
