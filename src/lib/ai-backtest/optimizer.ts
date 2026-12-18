import { runBacktest } from "./engine";
import { rulesSchema, type Rules, type Instrument } from "./rules";
import type { Candle } from "@/server/market/market-data-service";
type Period = {
  candles: Candle[];
  minutes: Record<string, Candle[]>;
  start: number;
  end: number;
};
export function variant(r: Rules, factor: number, reward: number) {
  if (![0.9, 1, 1.1].includes(factor) || ![1, 1.5, 2].includes(reward))
    throw Error("Unknown parameter combination.");
  return rulesSchema.parse({
    ...r,
    stopLoss: { ...r.stopLoss, value: r.stopLoss.value * factor },
    takeProfit: { unit: "R", value: reward },
    validation: false,
  });
}
// Only the training sample participates in selection. Evaluate the selected pair once on the untouched tail.
export async function optimize(
  period: Period,
  r: Rules,
  instrument: Instrument,
  conversion: number,
  check: (s: string) => Promise<void>,
) {
  const { candles, start, end, minutes } = period;
  if (
    candles.length > 12000 ||
    Object.values(minutes).reduce((n, v) => n + v.length, 0) > 24000
  )
    throw Error("Reduce the sample to 12,000 bars.");
  const bars = candles.filter(
    (b) => Date.parse(b.time) >= start && Date.parse(b.time) < end,
  );
  if (
    bars.length < 100 ||
    bars.some(
      (b, i) => i > 0 && Date.parse(b.time) <= Date.parse(bars[i - 1].time),
    )
  )
    throw Error("Insufficient or unordered bars.");
  const split = Date.parse(bars[Math.floor(bars.length * 0.7)].time),
    began = Date.now();
  let runs = 0;
  const simulate = async (factor: number, reward: number, test = false) => {
    if (Date.now() - began > 45000)
      throw Error("Computation time limit reached.");
    await check("optimizer " + ++runs + "/10");
    const report = runBacktest(
      candles,
      variant(r, factor, reward),
      instrument,
      conversion,
      test ? split : start,
      test ? end : split,
      minutes,
    );
    const { count, net, maxDrawdown } = report.metrics;
    return {
      factor,
      reward,
      count,
      net,
      maxDrawdown,
      curve: report.equity
        .filter(
          (_, i, a) => i % Math.ceil(a.length / 60) === 0 || i === a.length - 1,
        )
        .map((p) => p.value),
    };
  };
  const grid = [];
  for (const f of [0.9, 1, 1.1])
    for (const t of [1, 1.5, 2]) grid.push(await simulate(f, t));
  const ranked = grid
    .filter((x) => x.count >= 20)
    .sort((a, b) => b.net - b.maxDrawdown - (a.net - a.maxDrawdown));
  const best = ranked[0];
  const test = best ? await simulate(best.factor, best.reward, true) : null;
  return {
    grid,
    test,
    split: new Date(split).toISOString(),
    positive: ranked.filter((x) => x.net > 0).length,
    qualified: ranked.length,
  };
}
