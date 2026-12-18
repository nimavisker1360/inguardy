import type { Trade } from "./engine";

type Mark = { time: string; value: number; balance: number; drawdown: number };
function aggregate(trades: Trade[], key: (trade: Trade) => string) {
  const groups = new Map<string, { label: string; count: number; net: number }>();
  for (const trade of trades) {
    const label = key(trade);
    const row = groups.get(label) ?? { label, count: 0, net: 0 };
    row.net += trade.net;
    row.count++;
    groups.set(label, row);
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
}

export function statistics(trades: Trade[], marks: Mark[], maxDrawdown: number, swapEnabled: boolean) {
  const count = trades.length;
  const sum = (key: "commission" | "spreadCost" | "swap" | "slippageAndRounding" | "holdingMinutes" | "r") =>
    trades.reduce((n, t) => n + t[key], 0);
  const initial = marks[0].balance,
    final = marks.at(-1)!.balance;
  let wins = 0,
    losses = 0,
    winStreak = 0,
    lossStreak = 0,
    current = 0,
    peak = initial,
    balanceDrawdown = 0;
  const daily = new Map<string, number>();
  for (const m of marks.slice(1)) {
    peak = Math.max(peak, m.balance);
    balanceDrawdown = Math.max(balanceDrawdown, peak - m.balance);
    daily.set(new Date(Date.parse(m.time) - 1).toISOString().slice(0, 10), m.value);
  }
  const returns: number[] = [];
  let prev = initial;
  for (const end of daily.values()) {
    if (prev <= 0) {
      returns.length = 0;
      break;
    }
    returns.push(end / prev - 1);
    prev = end;
  }
  const mean = returns.reduce((s, v) => s + v, 0) / returns.length;
  const sd = Math.sqrt(returns.reduce((s, v) => s + (v - mean) ** 2, 0) / (returns.length - 1));
  const downside = Math.sqrt(returns.reduce((s, v) => s + Math.min(0, v) ** 2, 0) / returns.length);
  for (const t of trades) {
    if (t.net > 0) {
      wins++;
      current = Math.max(0, current) + 1;
    } else if (t.net < 0) {
      losses++;
      current = Math.min(0, current) - 1;
    } else current = 0;
    winStreak = Math.max(winStreak, current);
    lossStreak = Math.max(lossStreak, -current);
  }
  const profits = trades.map((t) => t.net);
  const positives = profits.filter((n) => n > 0),
    negatives = profits.filter((n) => n < 0);
  const bucket = (n: number, width: number) => String(Math.floor(n / width) * width);
  const width = Math.max(0.01, Math.ceil((Math.max(...profits.map(Math.abs), 0) / 10) * 100) / 100);
  const targets = trades.flatMap((t) =>
    t.target === null ? [] : [Math.abs(t.target - t.entry) / Math.abs(t.entry - t.stop)],
  );
  return {
    metrics: {
      initial,
      final,
      returnPercent: (final / initial - 1) * 100,
      wins,
      losses,
      breakEven: count - wins - losses,
      grossProfit: positives.reduce((a, b) => a + b, 0),
      grossLoss: negatives.reduce((a, b) => a + b, 0),
      balanceDrawdown,
      averageRewardRisk: targets.length ? targets.reduce((a, b) => a + b, 0) / targets.length : null,
      averageR: count ? sum("r") / count : null,
      dailySharpe: returns.length > 1 && sd > 0 ? mean / sd : null,
      dailySortino: returns.length > 1 && downside > 0 ? mean / downside : null,
      recovery: maxDrawdown ? (final - initial) / maxDrawdown : null,
      largestWin: wins ? Math.max(...positives) : null,
      largestLoss: losses ? Math.min(...negatives) : null,
      winStreak,
      lossStreak,
      meanMinutes: count ? sum("holdingMinutes") / count : null,
      commission: sum("commission"),
      spread: sum("spreadCost"),
      swap: swapEnabled ? sum("swap") : null,
      slippageAndRounding: sum("slippageAndRounding"),
      resolved: trades.filter((t) => t.resolved).length,
    },
    charts: {
      Monthly: aggregate(trades, (t) => t.exitTime.slice(0, 7)),
      Daily: aggregate(trades, (t) => t.exitTime.slice(0, 10)),
      "Hour UTC": aggregate(trades, (t) => t.entryBar.slice(11, 13)),
      "Weekday UTC": aggregate(
        trades,
        (t) => ["7 Sun", "1 Mon", "2 Tue", "3 Wed", "4 Thu", "5 Fri", "6 Sat"][new Date(t.entryBar).getUTCDay()],
      ),
      "Session UTC": aggregate(
        trades,
        (t) => ["00–08", "08–16", "16–24"][Math.floor(Number(t.entryBar.slice(11, 13)) / 8)],
      ),
      Outcome: aggregate(trades, (t) => (t.net > 0 ? "Win" : t.net < 0 ? "Loss" : "Flat")),
      "R bins (0.5)": aggregate(trades, (t) => bucket(t.r, 0.5)),
      ["P&L bins (" + width + ")"]: aggregate(trades, (t) => bucket(t.net, width)),
      Exit: aggregate(trades, (t) => t.reason),
    },
  };
}
