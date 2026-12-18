import assert from "node:assert/strict";
import { test } from "node:test";
import {
  historyFloor,
  frameRange,
  ranges,
  defaultEntry,
  type Offer,
} from "../src/lib/market-history";
import { rangeStudy } from "../src/lib/market-intelligence/archive-radar";
import { advancedReport } from "../src/lib/ai-backtest/research";
import { checkLimits } from "../src/server/market/policy";
import type { Settings } from "../src/lib/ai-backtest/rules";
test("calendar windows cover leap day and do not retroactively limit shared terms", () => {
  assert.equal(historyFloor("2026-09-30", 1), "2025-10-01");
  assert.equal(historyFloor("2026-09-30", 5), "2021-10-01");
  assert.equal(historyFloor("2024-02-29", 1), "2023-03-01");
  assert.equal(historyFloor("2026-09-30"), "0001-01-01");
});
test("private sample spans training plus holdout, advanced validation is server gated", () => {
  const s = {
    timeframe: "H1",
    startDate: "2024-01-01",
    endDate: "2024-10-31",
    outOfSample: { startDate: "2024-11-01", endDate: "2024-12-31" },
    dataSource: { kind: "csv" },
  } as Settings;
  checkLimits(s, { years: 1, standard: true });
  assert.throws(() =>
    checkLimits({ ...s, startDate: "2023-12-31" }, { years: 1 }),
  );
  assert.throws(() =>
    checkLimits({ ...s, validation: true }, { standard: true }),
  );
  checkLimits({ ...s, validation: true }, { years: 5, standard: false });
  checkLimits({ ...s, validation: true }, {});
});
test("M1 never inherits a five-year range from M5", () => {
  const o: Offer = {
    ...defaultEntry("XAUUSD", "reference"),
    version: "v",
    description: "archive",
    credit: "test",
    limits: { years: 5 },
    first: "2021-10-01",
    last: "2026-09-30",
    coverage: { M1: { first: "2026-09-24", last: "2026-09-30" } },
  };
  assert.equal(frameRange(o, "M1").first, "2026-09-24");
  assert.equal(frameRange(o, "M5").first, "2021-10-01");
  assert.equal(
    ranges(o, "M1").some((r) => r.allowed && r.startDate < "2026-09-24"),
    false,
  );
});
test("price ranges exclude the current candle and never invent depth or sides", () => {
  const prior = Array.from({ length: 144 }, (_, i) => ({
    open: 10,
    close: 10,
    high: 11,
    low: 9,
    time: new Date(i * 300000).toISOString(),
  }));
  const bars = [
    ...prior,
    {
      open: 10,
      close: 10,
      high: 14,
      low: 8,
      time: new Date(144 * 300000).toISOString(),
    },
  ];
  assert.equal(rangeStudy(bars, false).length, 1);
  const [one, ...others] = rangeStudy(bars, true);
  assert.equal(others.length, 2);
  assert.equal(one.high, 11);
  assert.equal(one.low, 9);
  assert.ok("upper" in one && one.upper && one.lower && one.rangeRatio === 3);
  assert.ok(!("upper" in rangeStudy(bars, false)[0]));
  assert.deepEqual(rangeStudy([], true), []);
});
test("advanced report highlights samples dominated by one win", () => {
  const a = advancedReport(
    [30, -4, -3, 2, -7, ...Array(15).fill(0)].map((net) => ({ net })),
  );
  assert.deepEqual(a, {
    worstStreak: 2,
    tailMean: -7,
    withoutBest: -12,
    fragile: true,
  });
  assert.equal(advancedReport([{ net: 2 }]).tailMean, null);
});
