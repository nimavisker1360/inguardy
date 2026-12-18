export class JournalChatAccountError extends Error {
  constructor() {
    super("Trading account not found");
  }
}
import { Prisma } from "@prisma/client";
import db from "@/lib/prisma";
import { checkData, mergeIntegrity, recordedNet, type TradeEvidence } from "./data-integrity";
import { integrityReply } from "./integrity-language";
import { checkStoredTrades } from "./stored-integrity";
import {
  languages,
  requestedMetrics,
  type Language,
  type Metric,
} from "./classifier";
import { chatText, labels } from "./journal-language";
import { InvalidJournalPeriod } from "./journal-period";
import { displayClock } from "./journal-clock";
import {
  fail,
  normalize,
  parseScope,
  split,
  resolveSymbol,
  strategy,
  playbook,
  sessions,
  type Inventory,
} from "./journal-scope";

const names = {
  netPnl: [
    "Net P&L",
    "سود و زیان خالص",
    "صافي الربح",
    "Net kâr",
    "Beneficio neto",
    "Чистая прибыль",
    "净盈亏",
  ],
  expectancy: [
    "Expectancy",
    "امید ریاضی",
    "التوقع",
    "Beklenti",
    "Esperanza",
    "Матожидание",
    "期望",
  ],
  averageWin: [
    "Average win",
    "میانگین سود",
    "متوسط الربح",
    "Ortalama kazanç",
    "Ganancia media",
    "Средняя прибыль",
    "平均盈利",
  ],
  averageLoss: [
    "Average loss",
    "میانگین زیان",
    "متوسط الخسارة",
    "Ortalama zarar",
    "Pérdida media",
    "Средний убыток",
    "平均亏损",
  ],
  consecutiveWins: [
    "Longest winning streak",
    "بیشترین برد متوالی",
    "أطول سلسلة أرباح",
    "Üst üste kazanç",
    "Victorias consecutivas",
    "Побед подряд",
    "最长连胜",
  ],
  consecutiveLosses: [
    "Longest losing streak",
    "بیشترین باخت متوالی",
    "أطول سلسلة خسائر",
    "Üst üste zarar",
    "Pérdidas consecutivas",
    "Убытков подряд",
    "最长连亏",
  ],
};
type Row = {
  profitLoss: Prisma.Decimal | null;
  rr: Prisma.Decimal | null;
  status: string;
  openedAt: Date | null;
  closedAt: Date | null;
};
export function calculate(rows: Row[]) {
  const closed = rows
    .filter((r) => r.status === "CLOSED")
    .sort(
      (a, b) => +(a.closedAt ?? a.openedAt!) - +(b.closedAt ?? b.openedAt!),
    );
  const outcomes = closed.flatMap((r) =>
    r.profitLoss == null ? [] : [Math.round(recordedNet(r)! * 100)],
  );
  const ratios = rows.flatMap((r) => (r.rr == null ? [] : [Number(r.rr)]));
  let profit = 0,
    loss = 0,
    wins = 0,
    losses = 0,
    w = 0,
    l = 0,
    high = 0,
    dd = 0,
    winRun = 0,
    lossRun = 0;
  for (const cents of outcomes) {
    if (cents > 0) {
      profit += cents;
      wins++;
    } else if (cents < 0) {
      loss -= cents;
      losses++;
    }
    w = cents > 0 ? w + 1 : 0;
    l = cents < 0 ? l + 1 : 0;
    winRun = Math.max(winRun, w);
    lossRun = Math.max(lossRun, l);
    high = Math.max(high, profit - loss);
    dd = Math.max(dd, high - profit + loss);
  }
  const n = outcomes.length,
    complete = n > 0 && n === closed.length;
  const values: Record<Metric, number | null> = {
    tradingStatistics: rows.length,
    winRate: n ? (100 * wins) / n : null,
    netPnl: complete ? (profit - loss) / 100 : null,
    profitFactor: loss ? profit / loss : null,
    riskReward: ratios.length
      ? ratios.reduce((a, b) => a + b, 0) / ratios.length
      : null,
    drawdown: complete ? dd / 100 : null,
    expectancy: n ? (profit - loss) / 100 / n : null,
    averageWin: wins ? profit / 100 / wins : null,
    averageLoss: losses ? -loss / 100 / losses : null,
    consecutiveWins: complete ? winRun : null,
    consecutiveLosses: complete ? lossRun : null,
  };
  const samples = (k: Metric) =>
    k === "tradingStatistics"
      ? rows.length
      : k === "riskReward"
        ? ratios.length
        : k === "averageWin"
          ? wins
          : k === "averageLoss"
            ? losses
            : n;
  return { values, samples, closed: closed.length };
}
export async function tradeQuery(
  userId: string,
  accountId: string | null | undefined,
  prompt: string,
  language: Language,
  zone: string,
  now: Date,
) {
  const s = normalize(prompt);
  const empty = {
    integrity: checkData({trades:[]}),
    totalTrades: 0,
    closedTrades: 0,
    accountName: null,
    period: null,
    groups: [],
    differences: [],
    clarification: true,
    model: "LOCAL",
    credits: 0,
  };
  const clarify = () => ({
    answer: chatText(language, "clarify"),
    meta: empty,
  });
  const accounts = await db.tradingAccount.findMany({
    where: { userId },
    select: { id: true, name: true, currency: true },
  });
  if (accountId && !accounts.some((x) => x.id === accountId))
    throw new JournalChatAccountError();
  try {
    const parts = split(s);
    const metrics = requestedMetrics(s);
    if (!metrics.length) metrics.push("tradingStatistics", "winRate", "netPnl");
    const select = { id: true, name: true };
    const books =
      strategy.test(s) || playbook.test(s)
        ? await db.playbookStrategy.findMany({ where: { userId }, select })
        : [];
    const legacy = playbook.test(s)
      ? await db.playbook.findMany({ where: { userId }, select })
      : [];
    const scopes = parts.map((part) =>
      parseScope(part, zone, now, accounts, books, legacy),
    );
    // A single specified dimension is shared across groups. A comparison must still differ.
    for (const key of Object.keys(
      scopes[0],
    ) as (keyof (typeof scopes)[number])[]) {
      const defined = scopes.filter((x) => x[key] != null);
      if (defined.length === 1)
        for (const x of scopes) Object.assign(x, { [key]: defined[0][key] });
      else if (defined.length && defined.length !== scopes.length) fail();
    }
    if (new Set(scopes.map((x) => JSON.stringify(x))).size !== parts.length)
      fail();
    const sql = Prisma.sql;
    const accountFilter = accountId ? sql`AND a.id=${accountId}` : Prisma.empty;
    const inventory = scopes.some((x) => x.token)
      ? await db.$queryRaw<Inventory[]>`
      SELECT t."accountId",t.symbol FROM "Trade" t JOIN "TradingAccount" a ON a.id=t."accountId"
      WHERE t."userId"=${userId} AND a."userId"=${userId} ${accountFilter}
      UNION
      SELECT a.id,s.symbol FROM "SymbolSpecification" s JOIN "TradingAccount" a ON a.id=s."accountId"
      WHERE a."userId"=${userId} ${accountFilter}`
      : [];
    const text = labels[language];
    // Compile and validate every group before executing any statistics query.
    const plans = scopes.map((spec) => {
      const {
        period,
        clock,
        window,
        session,
        acc,
        strat,
        book,
        direction,
        status,
        outcome,
        token,
      } = spec;
      const selected = acc?.id ?? accountId;
      const symbol = resolveSymbol(token, inventory, selected, prompt);
      if (clock && period?.hours) fail();
      const overnight = clock && clock.start > clock.end;
      const effectiveStatus =
        status ??
        (outcome || !metrics.includes("tradingStatistics")
          ? "CLOSED"
          : "OPEN+CLOSED");
      if (
        status === "OPEN" &&
        metrics.some((k) => k !== "tradingStatistics" && k !== "riskReward")
      )
        fail();
      if (acc && accountId && acc.id !== accountId) fail();
      if (status === "OPEN" && outcome) fail();
      // Apply every predicate, including the session, before LIMIT/OFFSET.
      // A recorded session wins. Unlabelled rows use journal analytics' UTC buckets.

      const filters = [sql`t."userId"=${userId}`, sql`a."userId"=${userId}`];
      if (selected) filters.push(sql`t."accountId"=${selected}`);
      const local = sql`((t."openedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${zone})`;
      if (clock) {
        // Compare wall times after converting each instant. Repeated DST
        // hours match twice and nonexistent minutes match no rows.
        const minutes = sql`(extract(hour from ${local})*60+extract(minute from ${local}))`;
        if (overnight) {
          filters.push(
            sql`(${minutes}>=${clock.start} OR ${minutes}<${clock.end})`,
          );
          const anchor = sql`(${local}::date - CASE WHEN ${minutes}<${clock.end} THEN 1 ELSE 0 END)`;
          if (period && !period.openStart)
            filters.push(sql`${anchor}>=${period.from}::date`);
          if (period && !period.openEnd)
            filters.push(sql`${anchor}<=${period.through}::date`);
        } else
          filters.push(
            sql`${minutes}>=${clock.start} AND ${minutes}<${clock.end}`,
          );
      }
      if (period && !overnight) {
        if (!period.openStart)
          filters.push(
            sql`t."openedAt">=${period.openedAt.gte}::timestamptz AT TIME ZONE 'UTC'`,
          );
        if (!period.openEnd)
          filters.push(
            sql`t."openedAt"<${period.openedAt.lt}::timestamptz AT TIME ZONE 'UTC'`,
          );
      }
      if (window) filters.push(sql`t."openedAt" IS NOT NULL`);
      if (effectiveStatus === "OPEN") filters.push(sql`t.status='OPEN'`);
      else if (effectiveStatus === "CLOSED")
        filters.push(sql`t.status='CLOSED'`);
      else filters.push(sql`t.status IN ('OPEN','CLOSED')`);
      if (direction) filters.push(sql`t.direction::text=${direction}`);
      if (symbol) filters.push(sql`t.symbol=${symbol}`);
      // Match recordedNet before applying any time window or offset.
      const net = sql`(t."profitLoss"+CASE WHEN t.source IN ('MT4','MT5_DIRECT','CTRADER_DIRECT','TRADELOCKER_DIRECT')
        THEN 0 ELSE coalesce(t.commission,0)+coalesce(t.swap,0) END)`;
      const outcomeFilter = outcome === "win" ? sql`${net}>0` : sql`${net}<0`;
      if (outcome) filters.push(outcomeFilter);
      if (book) filters.push(sql`t."playbookId"=${book.id}`);
      if (strat)
        filters.push(sql`(t."playbookId"=${strat.id} OR EXISTS (
              SELECT 1 FROM "TradeStrategyReview" r WHERE r."tradeId"=t.id AND
              (r."strategyId"=${strat.id} OR (r."strategyId" IS NULL AND r."strategyNameSnapshot"=${strat.name}))))`);
      if (session) {
        const pattern = sessions.find(([, value]) => value === session)![0]
          .source;
        const [lo, hi] = {
          Asia: [0, 7],
          London: [7, 13],
          "New York": [13, 21],
          Sydney: [0, 0],
        }[session];
        filters.push(sql`(t.session ~* ${pattern} OR (nullif(trim(t.session),'') IS NULL AND
                extract(hour from t."openedAt")>=${lo} AND extract(hour from t."openedAt")<${hi}))`);
      }
      const size = window?.size;
      const limit = window
        ? sql`LIMIT ${window.size} OFFSET ${window.previous ? window.size : 0}`
        : Prisma.empty;
      const query = sql`
              SELECT t.status::text,t."openedAt",t."closedAt",t."profitLoss",t.rr,a.currency,
                t.id,t."accountId",t.symbol,t.direction::text,t."mt5Ticket",t."tradeLockerPositionId",
                t."entryPrice",t."exitPrice",t."initialStopLoss",t."initialTakeProfit",t."stopLoss",t."takeProfit",
                t."lotSize",t."grossProfit",t.commission,t.swap,t.source,t."balanceAtOpen",t."balanceAtClose"
              FROM "Trade" t JOIN "TradingAccount" a ON a.id=t."accountId"
              WHERE ${Prisma.join(filters, " AND ")}
              ORDER BY t."openedAt" DESC NULLS LAST,t."createdAt" DESC,t.id DESC ${limit}`;
      // Check both the shape and bound parameters of the final query.
      // Open date operators deliberately have just one bound.
      const lower =
        period && !period.openStart
          ? overnight
            ? period.from
            : period.openedAt.gte
          : null;
      const upper =
        period && !period.openEnd
          ? overnight
            ? period.through
            : period.openedAt.lt
          : null;
      const required = [
        't."userId"=?',
        'a."userId"=?',
        selected && 't."accountId"=?',
        lower && (overnight ? "END)>=?::date" : 't."openedAt">=?::timestamptz'),
        upper && (overnight ? "END)<=?::date" : 't."openedAt"<?::timestamptz'),
        clock && "extract(minute from",
        symbol && "t.symbol=?",
        session && "t.session ~* ?",
        direction && "t.direction::text=?",
        strat && 'r."strategyId"=?',
        book && 't."playbookId"=?',
        window && "LIMIT ? OFFSET ?",
        outcome && outcomeFilter.sql,
        effectiveStatus === "OPEN+CLOSED"
          ? "t.status IN ('OPEN','CLOSED')"
          : "t.status='" + effectiveStatus + "'",
      ];
      if (
        required.some((fragment) => fragment && !query.sql.includes(fragment))
      )
        fail();
      const expected = [
        userId,
        selected,
        lower,
        upper,
        symbol,
        book?.id,
        strat?.id,
        direction,
        window?.size,
        window ? (window.previous ? window.size : 0) : null,
        ...(clock ? [zone, clock.start, clock.end] : []),
        session ? sessions.find(([, v]) => v === session)![0].source : null,
      ];
      if (expected.some((v) => v != null && !query.values.includes(v))) fail();
      return { ...spec, effectiveStatus, selected, symbol, query, size };
    });
    if (
      !metrics.length ||
      plans.length !== parts.length ||
      new Set(plans.map((p) => JSON.stringify([p.query.sql, p.query.values])))
        .size !== plans.length
    )
      fail();
    const groups = await db.$transaction(
      async (tx) =>
        Promise.all(
          plans.map(
            async ({
              period,
              clock,
              window,
              session,
              symbol,
              acc,
              strat,
              book,
              direction,
              effectiveStatus,
              outcome,
              selected,
              query,
              size,
            }) => {
              const rows =
                await tx.$queryRaw<(Row & TradeEvidence & { currency: string })[]>(query);
              const integrity = await checkStoredTrades(tx,rows,{statistics:true});
              const currencies = new Set(rows.map((r) => r.currency));
              const currency = currencies.size === 1 ? rows[0].currency : null;
              const { values, samples, closed } = calculate(rows);
              const incomplete = !!size && rows.length < size;
              if (incomplete) {
                integrity.issues.push("sample");
                if (integrity.status === "VERIFIED") integrity.status = "INSUFFICIENT_DATA";
              }
              const entries = metrics.map((key) => ({
                key,
                n: samples(key),
                value:
                  integrity.status === "CONFLICTING_DATA" || integrity.status === "INVALID_DATA" ||
                  (outcome && integrity.status !== "VERIFIED") ||
                  (integrity.status !== "VERIFIED" && key !== "tradingStatistics" && key !== "riskReward") ||
                  (incomplete && key !== "tradingStatistics") ||
                  (currencies.size > 1 &&
                    (money.has(key) || key === "profitFactor"))
                    ? null
                    : values[key],
              }));
              const scope = [
                acc?.name ?? accounts.find((a) => a.id === selected)?.name,
                symbol,
                session,
                strat?.name,
                book?.name,
                direction,
                effectiveStatus,
                outcome,
                size ? (window?.previous ? "−" : "#") + size : null,
                period?.hours
                  ? "[" +
                    period.openedAt.gte.toISOString() +
                    ", " +
                    period.openedAt.lt.toISOString() +
                    ")"
                  : period
                    ? period.from + " – " + period.through
                    : text.all,
                clock ? displayClock(clock) : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return {
                integrity,
                scope: scope || text.all,
                currency,
                entries,
                total: rows.length,
                closed,
                incomplete,
              };
            },
          ),
        ),
      { isolationLevel: "RepeatableRead" },
    );
    const label = (k: Metric) =>
      k in names
        ? names[k as keyof typeof names][languages.indexOf(language)]
        : text[k as keyof typeof text];
    const fmt = (v: number | null) =>
      v == null ? text.missing : String(Number(v.toFixed(4)));
    const differences = groups.slice(1).flatMap((g, j) =>
      g.entries.map(({ key, value: b, n }, i) => {
        const { value: a, n: first } = groups[0].entries[i];
        const delta =
          a == null ||
          b == null ||
          !first ||
          !n ||
          groups[0].incomplete ||
          g.incomplete ||
          (money.has(key) && g.currency !== groups[0].currency)
            ? null
            : a - b;
        return {
          group: j + 2,
          key,
          delta,
          percent: delta == null || !b ? null : (100 * delta) / Math.abs(b),
        };
      }),
    );
    const lines = groups.flatMap((g, j) =>
      g.entries.map(({ key, value, n }) =>
        [
          label(key),
          (groups.length > 1 ? "[" + (j + 1) + "] " : "") +
            g.scope +
            " (" +
            zone +
            ")",
          g.total !== n || groups.length > 1 ? "N=" + g.total : null,
          "n=" + n,
          g.incomplete && value != null ? text.missing : null,
          fmt(value) +
            (value == null
              ? ""
              : key === "winRate"
                ? "%"
                : money.has(key) && g.currency
                  ? " " + g.currency
                  : ""),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    for (const d of differences)
      lines.push(
        label(d.key) +
          " Δ [1] − [" +
          d.group +
          "] · " +
          fmt(d.delta) +
          (d.key === "winRate" && d.delta != null ? " pp" : "") +
          " · Δ% " +
          fmt(d.percent) +
          (d.percent == null ? "" : "%"),
      );
    const integrity = mergeIntegrity(...groups.map(g=>g.integrity));
    const blocked = ["CONFLICTING_DATA","INVALID_DATA"].includes(integrity.status);
    if (integrity.status !== "VERIFIED") lines.unshift(integrityReply(integrity,language));
    return {
      answer: blocked ? integrityReply(integrity,language) : lines.join("\n"),
      meta: {
        ...empty,
        integrity,
        groups: blocked ? [] : groups,
        differences: blocked ? [] : differences,
        clarification: blocked,
        totalTrades: groups[0].total,
        closedTrades: groups[0].closed,
        accountName:
          accounts.find((a) => a.id === (scopes[0].acc?.id ?? accountId))
            ?.name ?? null,
        period: scopes[0].period,
      },
    };
  } catch (error) {
    if (error instanceof InvalidJournalPeriod) return clarify();
    throw error;
  }
}
const money = new Set<Metric>([
  "netPnl",
  "averageWin",
  "averageLoss",
  "expectancy",
  "drawdown",
]);
