import type { BacktestReport } from "./engine";
export function advancedReport(
  trades: Pick<BacktestReport["trades"][number], "net">[],
) {
  let loss = 0,
    streak = 0,
    total = 0,
    best = 0;
  for (const { net } of trades) {
    total += net;
    best = Math.max(best, net);
    streak = net < 0 ? streak + 1 : 0;
    loss = Math.max(streak, loss);
  }
  const tail = trades
    .map((x) => x.net)
    .sort((a, b) => a - b)
    .slice(0, Math.ceil(trades.length * 0.05));
  return {
    worstStreak: loss,
    tailMean:
      trades.length >= 20
        ? tail.reduce((a, b) => a + b, 0) / tail.length
        : null,
    withoutBest: total - best,
    fragile: trades.length < 30 || total - best <= 0,
  };
}
