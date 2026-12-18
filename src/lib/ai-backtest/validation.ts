import { runBacktest, type BacktestReport } from "./engine";
import type { Rules, Instrument } from "./rules";
import type { Candle } from "@/server/market/market-data-service";

type Period = { candles: Candle[]; start: number; end: number; minutes: Record<string, Candle[]> };
export function bootstrap(report: BacktestReport) {
  const trades = report.trades;
  if (trades.length < 10) return null;
  let seed = 28993;
  const paths = Array.from({ length: 250 }, () => {
    let total = 0;
    for (let i = 0; i < trades.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      total += trades[Math.floor((seed / 4294967296) * trades.length)].net;
    }
    return total;
  }).sort((a, b) => a - b);
  return { p05: paths[12], median: paths[124], p95: paths[237] };
}
export async function validateStrategy(
  period: Period,
  report: BacktestReport,
  rules: Rules,
  instrument: Instrument,
  conversion: number,
  check: () => Promise<void>,
) {
  const run = async (setup: Rules & { spreadShock?: number }, start = period.start, end = period.end) => {
    await check();
    const m = runBacktest(period.candles, setup, instrument, conversion, start, end, period.minutes).metrics;
    return { net: m.net, count: m.count, drawdown: m.maxDrawdown };
  };
  const stop = (multiple: number) => ({
    ...rules,
    stopLoss: { ...rules.stopLoss, value: rules.stopLoss.value * multiple },
  });
  const stress = [
    { test: "Slippage +1 tick / side", ...(await run({ ...rules, slippage: rules.slippage + 1 })) },
    { test: "Spread +1 tick", ...(await run({ ...rules, spread: rules.spread + 1, spreadShock: 1 })) },
    { test: "Stop ×0.9", ...(await run(stop(0.9))) },
    { test: "Stop ×1.1", ...(await run(stop(1.1))) },
  ];
  const walk = [];
  const dates = [
    ...new Set(period.candles.filter((c) => Date.parse(c.time) >= period.start).map((c) => c.time.slice(0, 10))),
  ];
  if (dates.length >= 12) {
    const bounds = [0.4, 0.6, 0.8].map((f) => Date.parse(dates[Math.floor(dates.length * f)]));
    bounds.push(period.end);
    for (let i = 0; i < 3; i++) {
      const end = bounds[i];
      const trials = [];
      for (const factor of [1, 0.9, 1.1]) trials.push({ factor, ...(await run(stop(factor), period.start, end)) });
      const best = trials.filter((t) => t.count).sort((a, b) => b.net - a.net)[0];
      if (!best) continue;
      walk.push({
        start: new Date(end).toISOString(),
        end: new Date(bounds[i + 1]).toISOString(),
        factor: best.factor,
        trainCount: best.count,
        ...(await run(stop(best.factor), end, bounds[i + 1])),
      });
    }
  }
  return { stress, walk, monteCarlo: bootstrap(report) };
}
