export const components = ["strategy", "risk", "preTrade", "psychology"] as const;
export type Component = (typeof components)[number];
export const groups = [
  "Fully Compliant",
  "Partially Compliant",
  "Critical Rule Violated",
  "Not Reviewed",
  "Retrospective Review",
] as const;
export type Policy = {
  version: number;
  weights: Record<Component, number>;
  minimum: number;
  criticalCap: number | null;
};
export const defaults: Policy = {
  version: 1,
  weights: { strategy: 35, risk: 30, preTrade: 20, psychology: 15 },
  minimum: 50,
  criticalCap: null,
};
export type Rule = {
  key: string;
  title: string;
  source: string;
  component: Component;
  critical: boolean;
  result: "pass" | "fail" | "na" | "missing";
  late: boolean;
};
export type Trade = {
  id: string;
  accountId: string;
  book: string;
  name: string;
  version: string;
  currency: string;
  symbol: string;
  session: string;
  direction: string;
  timeframe: string;
  source: string;
  opened: string | null;
  closed: string | null;
  net: number | null;
  r: number | null;
  rules: Rule[];
  pre: boolean | null;
  riskExceeded: boolean | null;
  dailyLimit: number | null;
  psychologyReviewed: boolean;
  lateReview: boolean;
};
export const dayMs = 86400000;
export const dateKey = (date: number) => new Date(date).toISOString().slice(0, 10);
export function monday(date: number) {
  const d = new Date(date);
  return dateKey(date - ((d.getUTCDay() + 6) % 7) * dayMs);
}
export const ratio = (n: number, d: number) => (d ? (100 * n) / d : null);
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
export function bucket<T>(rows: T[], key: (t: T) => string) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(row);
  }
  return [...map.entries()];
}
export const ids = (rows: Trade[]) => rows.map((t) => t.id);
export const evaluated = (r: Rule) => r.result === "pass" || r.result === "fail";
export function classify(t: Trade) {
  const applicable = t.rules.filter(evaluated);
  if (!applicable.length) return groups[3];
  if (t.lateReview || applicable.every((r) => r.late)) return groups[4];
  if (applicable.some((r) => r.critical && r.result === "fail")) return groups[2];
  return t.rules.some((r) => r.result === "fail" || r.result === "missing") ? groups[1] : groups[0];
}
export function discipline(rows: Trade[], policy: Policy) {
  let numerator = 0,
    available = 0,
    coverage = 0;
  const rules = rows.flatMap((t) => t.rules).filter(evaluated);
  const componentsData = components.map((key) => {
    const matches = rules.filter((r) => r.component === key);
    const rate = ratio(matches.filter((r) => r.result === "pass").length, matches.length);
    const weight = policy.weights[key];
    const covered = rows.filter((t) => t.rules.some((r) => r.component === key && evaluated(r))).length;
    if (rate != null && weight) {
      available += weight;
      numerator += weight * rate;
      coverage += (weight * covered) / rows.length;
    }
    return { key, rate, covered, count: matches.length };
  });
  const critical = rules.length ? rules.filter((r) => r.critical && r.result === "fail").length : null;
  const raw = available && coverage + 1e-8 >= policy.minimum ? numerator / available : null;
  const score =
    raw != null && critical && policy.criticalCap != null ? Math.min(raw, policy.criticalCap) : raw;
  const eligible = rows.filter((t) => t.pre != null);
  return {
    score,
    coverage,
    critical,
    componentsData,
    reviewed: rows.filter((t) => t.rules.some(evaluated)).length,
    preTrade: ratio(eligible.filter((t) => t.pre).length, eligible.length),
    eligible: eligible.length,
    compliance: ratio(rules.filter((r) => r.result === "pass").length, rules.length),
  };
}
export function performance(rows: Trade[]) {
  const closed = rows.filter((t) => t.net != null);
  const count = closed.length;
  const currencies = new Set(rows.map((t) => t.currency));
  const currency = currencies.size === 1 ? rows[0].currency : null;
  const monetary = !!(count && currency);
  const values = closed.map((t) => t.net!);
  const wins = values.filter((n) => n > 0);
  const grossLoss = -sum(values.filter((n) => n < 0));
  const rs = closed.flatMap((t) => (t.r == null ? [] : [t.r]));
  const net = monetary ? sum(values) : null;
  const average = net == null ? null : net / count;
  let drawdown: number | null = null;
  if (monetary && closed.every((t) => t.closed)) {
    let level = 0,
      peak = 0;
    drawdown = 0;
    for (const [, batch] of bucket(closed, (t) => t.closed!).sort(([a], [b]) => a.localeCompare(b))) {
      level += sum(batch.map((t) => t.net!));
      peak = Math.max(peak, level);
      drawdown = Math.max(drawdown, peak - level);
    }
  }
  const minutes = rows.flatMap((t) =>
    t.closed && t.opened && t.closed >= t.opened
      ? [(Date.parse(t.closed) - Date.parse(t.opened)) / 60000]
      : [],
  );
  const dates = rows.flatMap((t) => (t.opened ? [t.opened.slice(0, 10)] : [])).sort();
  const from = dates[0] ?? null,
    to = dates.at(-1) ?? null;
  return {
    total: rows.length,
    count,
    currency,
    winRate: ratio(wins.length, count),
    net,
    average,
    expectancy: average,
    averageR: rs.length ? sum(rs) / rs.length : null,
    rCount: rs.length,
    drawdown,
    profitFactor: monetary && grossLoss ? sum(wins) / grossLoss : null,
    minutes: minutes.length ? sum(minutes) / minutes.length : null,
    from,
    to,
    frequency:
      dates.length === rows.length && from && to
        ? dates.length / (1 + (Date.parse(to) - Date.parse(from)) / dayMs)
        : null,
  };
}
export function ruleTable(rows: Trade[]) {
  const observations = rows.flatMap((t) => t.rules.map((rule) => ({ rule, t })));
  return bucket(observations, (r) => r.rule.key)
    .map(([, items]) => {
      const { title, source, component, critical } = items[0].rule;
      const subset = (result: Rule["result"]) =>
        items.filter((i) => i.rule.result === result).map((i) => i.t);
      const followed = subset("pass"),
        violated = subset("fail");
      const a = performance(followed),
        b = performance(violated);
      const evaluated = followed.length + violated.length;
      return {
        title,
        source,
        component,
        critical,
        evaluated,
        passed: followed.length,
        failed: violated.length,
        unanswered: subset("missing").length,
        na: subset("na").length,
        rate: ratio(followed.length, evaluated),
        followed: ids(followed),
        violated: ids(violated),
        all: items.map((i) => i.t.id),
        versions: [...new Set(items.map((i) => i.t.version))],
        passR: a.averageR,
        failR: b.averageR,
        currency: a.currency === b.currency ? a.currency : null,
        delta: a.currency === b.currency ? diff(a.net, b.net) : null,
      };
    })
    .sort((a, b) => b.failed - a.failed || b.evaluated - a.evaluated || a.title.localeCompare(b.title));
}
export const dimensions = [
  "accountId",
  "book",
  "version",
  "symbol",
  "session",
  "direction",
  "timeframe",
] as const;
export type Filters = Partial<Record<(typeof dimensions)[number] | "from" | "to", string>>;
export function matches(t: Trade, f: Filters) {
  const date = t.opened?.slice(0, 10);
  return (
    (!f.from || (!!date && date >= f.from)) &&
    (!f.to || (!!date && date <= f.to)) &&
    dimensions.every((k) => !f[k] || t[k] === f[k])
  );
}
export function aggregate(rows: Trade[], policy: Policy) {
  const overview = { ...performance(rows), ...discipline(rows, policy) };
  const comparison = groups.map((label) => {
    const selected = rows.filter((t) => classify(t) === label);
    return {
      label,
      ...performance(selected),
      ids: ids(selected),
      symbols: [...new Set(selected.map((t) => t.symbol))],
      sessions: [...new Set(selected.map((t) => t.session))],
    };
  });
  const series = (key: (t: Trade) => string) =>
    bucket(rows, key)
      .filter(([k]) => k)
      .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
      .map(([key, part]) => {
        const { score, compliance, critical, preTrade } = discipline(part, policy);
        const { net, averageR, total, currency, winRate } = performance(part);
        return { key, score, compliance, critical, preTrade, net, averageR, total, currency, winRate };
      });
  return {
    overview,
    comparison,
    rules: ruleTable(rows),
    days: series((t) => t.opened?.slice(0, 10) || ""),
    months: series((t) => t.opened?.slice(0, 7) || ""),
    sessions: series((t) => t.session),
    books: series((t) => t.name + " · " + t.book.slice(-5)),
    weekdays: series((t) =>
      t.opened
        ? ["7 Sun", "1 Mon", "2 Tue", "3 Wed", "4 Thu", "5 Fri", "6 Sat"][new Date(t.opened).getUTCDay()]
        : "",
    ),
    versions: series((t) => t.name + " · " + t.book.slice(-5) + " · v" + t.version),
    sources: [...new Set(rows.map((t) => t.source))],
    trades: rows.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      symbol: t.symbol,
      opened: t.opened,
      name: t.name,
      version: t.version,
      session: t.session,
      direction: t.direction,
      timeframe: t.timeframe,
      net: t.net,
      currency: t.currency,
      r: t.r,
      group: classify(t),
      compliance: discipline([t], policy).compliance,
      psychologyReviewed: t.psychologyReviewed,
    })),
  };
}
export type Analysis = ReturnType<typeof aggregate>;
export function weekly(rows: Trade[], policy: Policy, start: string) {
  const week = (offset: number) =>
    rows.filter(
      (t) =>
        t.opened &&
        Date.parse(t.opened) >= Date.parse(start) + offset * dayMs &&
        Date.parse(t.opened) < Date.parse(start) + (offset + 7) * dayMs,
    );
  const current = week(0),
    previous = week(-7);
  const now = discipline(current, policy),
    before = discipline(previous, policy);
  const most = ruleTable(current).find((r) => r.failed);
  const best = bucket(
    current.filter((t) => t.book !== "none"),
    (t) => t.book,
  )
    .map(([, part]) => ({ name: part[0].name, ...discipline(part, policy) }))
    .filter((x) => x.compliance != null)
    .sort((a, b) => b.compliance! - a.compliance! || b.reviewed - a.reviewed)[0];
  return {
    start,
    total: current.length,
    ...now,
    change: diff(now.compliance, before.compliance),
    scoreChange: diff(now.score, before.score),
    most: most ? { title: most.title, failed: most.failed } : null,
    best: best ? { name: best.name, rate: best.compliance, count: best.reviewed } : null,
  };
}
