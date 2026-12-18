export class JournalChatAccountError extends Error {
  constructor() {
    super("Trading account not found");
  }
}
import { Prisma } from "@prisma/client";
import db from "@/lib/prisma";
import {
  compareCommand,
  compareSeparator,
  digits,
  languages,
  recentTrades,
  requestedMetrics,
  type Language,
  type Metric,
} from "./classifier";
import { chatText, labels } from "./journal-language";
import { InvalidJournalPeriod, journalPeriod } from "./journal-period";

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
    r.profitLoss == null ? [] : [Math.round(Number(r.profitLoss) * 100)],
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
const normalize = (s: string) =>
  digits(s.normalize("NFKC").toLowerCase())
    .replace(/\u0307/g, "")
    .replace(/[\s\u200c]+/g, " ")
    .trim();
const sessions = [
  [/london|لندن|londra|londres|лондон|伦敦/u, "London"],
  [
    /new[ _-]?york|نیویورک|نیو یورک|نيويورك|نيو يورك|nueva york|нью[ -]йорк|纽约/u,
    "New York",
  ],
  [
    /asia|tokyo|آسیا|توکیو|آسيا|طوكيو|asya|tokio|азиат|токио|亚洲|东京/u,
    "Asia",
  ],
  [/sydney|سیدنی|سيدني|sidney|сидней|悉尼/u, "Sydney"],
] as const;
const account =
  /(?<!افت )(\baccounts?\b|حساب(?! (?:کن|شود|کرد))|hesap(?!la)|cuenta|сч[её]т|账户)/u;
const strategy =
  /strateg(?:y|ies)|استراتژی|استراتيجي|strateji|estrategia|стратег|策略/u;
const playbook = /playbook|پلی ?بوک|دليل التداول|плейбук|交易手册/u;
const gold = /\bgold\b|طلا|الذهب|altın|\boro\b|золот|黄金/u;
const fail = () => {
  throw new InvalidJournalPeriod();
};
function one<T>(xs: T[]) {
  if (xs.length > 1) fail();
  return xs[0] as T | undefined;
}
type Named = { id: string; name: string };
function lookup(s: string, list: Named[]) {
  const found = list
    .filter((x) => {
      const name = normalize(x.name);
      if (!name) return false;
      const i = s.indexOf(name);
      return (
        i >= 0 &&
        (/[\u4e00-\u9fff]/u.test(name) ||
          (!/[\p{L}\d]/u.test(s[i - 1] ?? "") &&
            !/[\p{L}\d]/u.test(s[i + name.length] ?? "")))
      );
    })
    .sort((a, b) => b.name.length - a.name.length);
  return one(found.filter((x) => x.name.length === found[0].name.length));
}
function windowSize(s: string) {
  const match = s.match(recentTrades);
  if (match && /(?:[-.]\s*)$/u.test(s.slice(0, match.index))) fail();
  if (!match) return;
  const size = Number(match[0].match(/\d+/)?.[0]);
  if (size < 1 || size > 10000) fail();
  return {
    size,
    previous: /previous|قبل|السابقة|önceki|anteriores|предыдущ|之前/u.test(
      match[0],
    ),
  };
}
const all =
  /all (?:my )?(?:history|time|trades)|تمام (?:سوابق|تاریخچه|معاملات)|همه معاملات|كل الصفقات|tüm işlemler|todas las operaciones|все сделки|全部交易/u;
function split(s: string) {
  // Weak conjunctions can also join metrics or qualify a group.
  const explicit =
    compareCommand.test(s) || /\bvs\b|versus|مقابل|对比/u.test(s);
  const paired =
    /(?:today|yesterday|week|month|امروز|دیروز|هفته|ماه|روز|لندن|نیویورک|طلا|معامله|london|gold|trades?|今天|本周|伦敦|黄金).*(?: with | با |和).*(?:yesterday|today|week|month|دیروز|امروز|هفته|ماه|روز|نیویورک|لندن|طلا|معامله|new york|eurusd|trades?|昨天|上周|纽约)/u.test(
      s,
    );
  if (!explicit && !paired) return [s];
  let parts = s.split(compareSeparator);
  if (parts.length > 1 && parts[0] === "")
    parts = s.slice(2).split(/和|与|、/u);
  if (parts.length === 1 && explicit)
    parts = s.split(/\s+(?:and|و|y|ve|и)\s+|与|、/u);
  if (parts.length > 4 || parts.some((x) => !x.trim())) fail();
  if (parts.length === 1 && explicit) fail();
  return parts;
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
    const specs = parts.map((part) => {
      const period = journalPeriod(part, zone, now);
      if (
        (part.match(/\d{4}[-/]/g)?.length ?? 0) !==
        (part.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}(?!\d)/g)?.length ?? 0)
      )
        fail();
      const window = windowSize(part);
      const session = one(sessions.filter(([re]) => re.test(part)))?.[1];
      const ticker = one(
        [
          ...part.matchAll(
            /\b(?:[a-z]{3}\/?(?:usd|eur|jpy|gbp|chf|aud|cad|nzd|try|cny|btc|usdt)|us30|nas100|spx500|us500|dax40|btc|eth)\b/gu,
          ),
        ].map((x) => x[0].replace("/", "").toUpperCase()),
      );
      const custom = part.match(
        /(?:symbol|ticker|نماد|رمز|sembol|símbolo|символ|品种)\s*[:=]?\s*([a-z][a-z0-9._-]{0,19})/u,
      )?.[1];
      if (gold.test(part) && ticker && ticker !== "XAUUSD") fail();
      if (
        !period &&
        /(?:\b(?:january|february|march|april|june|july|august|september|october|november|december|since|between|during|recently)\b|پارماه|اخیراً|از تاریخ|از اول|از ابتدای|سال گذشته|ماه پیش)/u.test(
          part,
        )
      )
        fail();
      const symbol = gold.test(part)
        ? "XAUUSD"
        : (ticker ?? custom?.toUpperCase());
      const acc = account.test(s) ? lookup(part, accounts) : undefined;
      const strat = strategy.test(s) ? lookup(part, books) : undefined;
      const book = playbook.test(s)
        ? lookup(part, [...books, ...legacy])
        : undefined;
      const direction = one(
        [
          /\bbuy\b|\blong\b|خرید|شراء|alış|compra|покуп|买入/u.test(part)
            ? "BUY"
            : null,
          /\bsell\b|\bshort\b|فروش|بيع|satış|venta|продаж|卖出/u.test(part)
            ? "SELL"
            : null,
        ].filter(Boolean),
      );
      const status = one(
        [
          /\bopen\b|(?:^| )باز(?: |$)|مفتوح|açık|abiert|открыт|未平仓/u.test(
            part,
          )
            ? "OPEN"
            : null,
          /\bclosed\b|بسته|مغلق|kapalı|cerrad|закрыт|已平仓/u.test(part)
            ? "CLOSED"
            : null,
        ].filter(Boolean),
      );
      const outcome = one(
        [
          /(?:winning|profitable) (?:trade|position)|برنده|سودده|رابح|kârlı|ganadoras|прибыльн|盈利交易/u.test(
            part,
          )
            ? "win"
            : null,
          /losing (?:trade|position)|بازنده|زیان ?ده|خاسر|zararlı|perdedoras|убыточн|亏损交易/u.test(
            part,
          )
            ? "loss"
            : null,
        ].filter(Boolean),
      );
      if (
        /(?:\b(?:last|past|previous) +(?!week\b|year\b|month\b|quarter\b|seven days|thirty days|two weeks|\d+\s*(?:days?|weeks?|months?|hours?|hrs?|(?:winning |losing |profitable )?trades?))|next (?:week|month|year)|tomorrow|فردا|هفته بعد|ماه بعد|سال بعد|به زودی|\bq(?:[05-9]|\d{2}))/u.test(
          part,
        )
      )
        fail();
      if (
        (account.test(part) && !acc) ||
        (strategy.test(part) && !strat) ||
        (playbook.test(part) && !book) ||
        (/(?:session|سشن|جلسة|seans|sesión|сесси|时段)/u.test(part) &&
          !session) ||
        (/(?:symbol|ticker|نماد|رمز|sembol|símbolo|символ|品种)/u.test(part) &&
          !symbol) ||
        (!period &&
          !window &&
          /last |past |previous |this |recent|اخیر|گذشته|قبلی|هفته|ماه|دیروز|دیگر|الماضي|últim|прошл|最近|\d{4}[-/]|quarter|\bq\d/u.test(
            part,
          )) ||
        (/\d+\s*(?:trade|معامله|صفق|işlem|operaci|сдел|笔)/u.test(part) &&
          !window &&
          !period)
      )
        fail();
      if (
        !period &&
        !window &&
        !symbol &&
        !session &&
        !acc &&
        !book &&
        !strat &&
        !direction &&
        !status &&
        !outcome &&
        !all.test(part)
      )
        fail();
      return {
        period,
        window,
        session,
        symbol,
        acc,
        strat,
        book,
        direction,
        status,
        outcome,
      };
    });
    // A single specified dimension is shared across groups. A comparison must still differ.
    for (const key of Object.keys(
      specs[0],
    ) as (keyof (typeof specs)[number])[]) {
      const defined = specs.filter((x) => x[key] != null);
      if (defined.length === 1)
        for (const x of specs) Object.assign(x, { [key]: defined[0][key] });
      else if (defined.length && defined.length !== specs.length) fail();
    }
    if (new Set(specs.map((x) => JSON.stringify(x))).size !== parts.length)
      fail();
    const text = labels[language];
    const groups = await db.$transaction(
      async (tx) =>
        Promise.all(
          specs.map(async (spec) => {
            const {
              period,
              window,
              session,
              symbol,
              acc,
              strat,
              book,
              direction,
              status,
              outcome,
            } = spec;
            if (acc && accountId && acc.id !== accountId) fail();
            if (status === "OPEN" && outcome) fail();
            // Apply every predicate, including the session, before LIMIT/OFFSET.
            // A recorded session wins. Unlabelled rows use journal analytics' UTC buckets.
            const sql = Prisma.sql;
            const filters = [
              sql`t."userId"=${userId}`,
              sql`a."userId"=${userId}`,
            ];
            const selected = acc?.id ?? accountId;
            if (selected) filters.push(sql`t."accountId"=${selected}`);
            if (period)
              filters.push(
                sql`t."openedAt">=${period.openedAt.gte}::timestamptz AT TIME ZONE 'UTC' AND t."openedAt"<${period.openedAt.lt}::timestamptz AT TIME ZONE 'UTC'`,
              );
            if (window) filters.push(sql`t."openedAt" IS NOT NULL`);
            if (status === "OPEN") filters.push(sql`t.status='OPEN'`);
            else if (
              status ||
              outcome ||
              !metrics.includes("tradingStatistics")
            )
              filters.push(sql`t.status='CLOSED'`);
            else filters.push(sql`t.status IN ('OPEN','CLOSED')`);
            if (direction) filters.push(sql`t.direction::text=${direction}`);
            if (symbol) filters.push(sql`upper(t.symbol)=${symbol}`);
            if (outcome)
              filters.push(
                outcome === "win"
                  ? sql`t."profitLoss">0`
                  : sql`t."profitLoss"<0`,
              );
            if (book) filters.push(sql`t."playbookId"=${book.id}`);
            if (strat)
              filters.push(sql`(t."playbookId"=${strat.id} OR EXISTS (
              SELECT 1 FROM "TradeStrategyReview" r WHERE r."tradeId"=t.id AND
              (r."strategyId"=${strat.id} OR (r."strategyId" IS NULL AND r."strategyNameSnapshot"=${strat.name}))))`);
            if (session) {
              const pattern = sessions.find(
                ([, value]) => value === session,
              )![0].source;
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
            const rows = await tx.$queryRaw<(Row & { currency: string })[]>`
              SELECT t.status::text,t."openedAt",t."closedAt",t."profitLoss",t.rr,a.currency
              FROM "Trade" t JOIN "TradingAccount" a ON a.id=t."accountId"
              WHERE ${Prisma.join(filters, " AND ")}
              ORDER BY t."openedAt" DESC NULLS LAST,t."createdAt" DESC,t.id DESC ${limit}`;
            const currencies = new Set(rows.map((r) => r.currency));
            const currency = currencies.size === 1 ? rows[0].currency : null;
            const { values, samples, closed } = calculate(rows);
            const incomplete = !!size && rows.length < size;
            const entries = metrics.map((key) => ({
              key,
              n: samples(key),
              value:
                (incomplete && key !== "tradingStatistics") ||
                (currencies.size > 1 &&
                  (money.has(key) || key === "profitFactor"))
                  ? null
                  : values[key],
            }));
            const scope = [
              acc?.name,
              symbol,
              session,
              strat?.name,
              book?.name,
              direction,
              status,
              outcome,
              size ? (window?.previous ? "−" : "#") + size : null,
              period ? period.from + " – " + period.through : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return {
              scope: scope || text.all,
              currency,
              entries,
              total: rows.length,
              closed,
              incomplete,
            };
          }),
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
    return {
      answer: lines.join("\n"),
      meta: {
        ...empty,
        groups,
        differences,
        clarification: false,
        totalTrades: groups[0].total,
        closedTrades: groups[0].closed,
        accountName:
          accounts.find((a) => a.id === (specs[0].acc?.id ?? accountId))
            ?.name ?? null,
        period: specs[0].period,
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
