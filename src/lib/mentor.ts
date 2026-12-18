import { dayMs, type Trade } from "./discipline/analytics";
export function review(rows: Trade[], end: number, days: number) {
  const from = end - days * dayMs;
  const trades = rows
    .filter(
      (t) =>
        t.opened && Date.parse(t.opened) >= from && Date.parse(t.opened) < end,
    )
    .sort((a, b) => Date.parse(a.opened!) - Date.parse(b.opened!));
  const signals: {
    title: string;
    hits: number;
    n: number;
    exercise: string;
    examples: string[];
  }[] = [];
  function signal(
    title: string,
    base: Trade[],
    match: (t: Trade) => boolean,
    exercise: string,
  ) {
    const flagged = base.filter(match);
    if (base.length)
      signals.push({
        title,
        hits: flagged.length,
        n: base.length,
        exercise,
        examples: flagged
          .slice(-3)
          .map((t) => t.symbol + " · " + t.opened?.slice(0, 16) + " UTC"),
      });
  }
  signal(
    "Risk above your limit",
    trades.filter((t) => t.riskExceeded !== null),
    (t) => t.riskExceeded === true,
    "Check position size against your limit on the next paper trade.",
  );
  signal(
    "Missing psychology review",
    trades,
    (t) => !t.psychologyReviewed,
    "Record your emotion before and after a paper trade.",
  );
  signal(
    "Missed strategy rule",
    trades.filter((t) =>
      t.rules.some(
        (r) =>
          r.component === "strategy" && ["pass", "fail"].includes(r.result),
      ),
    ),
    (t) =>
      t.rules.some((r) => r.component === "strategy" && r.result === "fail"),
    "Replay a missed setup beside the original playbook rules.",
  );
  signal(
    "Missing pre-trade check",
    trades.filter((t) => t.pre !== null),
    (t) => t.pre === false,
    "Run the checklist before opening a practice position.",
  );
  const daily = new Map<string, number>(),
    over = new Set<string>();
  for (const t of trades) {
    const k = t.accountId + "/" + t.opened!.slice(0, 10);
    const n = (daily.get(k) ?? 0) + 1;
    daily.set(k, n);
    if (t.dailyLimit && n > t.dailyLimit) over.add(t.id);
  }
  signal(
    "Overtrading · entries beyond daily limit (UTC)",
    trades.filter((t) => !!t.dailyLimit),
    (t) => over.has(t.id),
    "Set a daily stopping rule and track prior entries per account.",
  );
  const closed = trades
    .filter((t) => t.closed && Date.parse(t.closed) < end && t.net !== null)
    .sort((a, b) => Date.parse(a.closed!) - Date.parse(b.closed!));
  const recent = new Map<string, Trade>(),
    eligible: Trade[] = [],
    fast = new Set<string>();
  let i = 0;
  for (const t of trades) {
    const at = Date.parse(t.opened!);
    while (i < closed.length && Date.parse(closed[i].closed!) <= at) {
      const prior = closed[i++];
      recent.set(prior.accountId, prior);
    }
    const prev = recent.get(t.accountId);
    if (prev && prev.id !== t.id && prev.net! < 0) {
      eligible.push(t);
      if (at - Date.parse(prev.closed!) <= 300000) fast.add(t.id);
    }
  }
  signal(
    "Possible revenge pattern · re-entry within 5 minutes of a loss",
    eligible,
    (t) => fast.has(t.id),
    "Pause after a loss and write down the next setup. Timing alone cannot establish intent.",
  );
  signals.sort((a, b) => b.hits / b.n - a.hits / a.n || b.n - a.n);
  return {
    days,
    n: trades.length,
    signals,
    sources: [...new Set(trades.map((t) => t.source))].map((source) => ({
      source,
      count: trades.filter((t) => t.source === source).length,
    })),
  };
}
