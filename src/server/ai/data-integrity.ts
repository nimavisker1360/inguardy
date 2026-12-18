import { conflict, digits } from "./classifier";

export type IntegrityStatus =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "INSUFFICIENT_DATA"
  | "CONFLICTING_DATA"
  | "INVALID_DATA";
export type Issue =
  | "pnl"
  | "sources"
  | "missing"
  | "stop"
  | "target"
  | "balance"
  | "duplicate"
  | "commission"
  | "currency"
  | "time"
  | "market"
  | "sample"
  | "overlap"
  | "number"
  | "outcome";
type SourceLabel = Source["source"] | "closing" | "a" | "b";
export type Integrity = {
  status: IntegrityStatus;
  issues: Issue[];
  // Only labels from the server and normalized amounts can enter a local reply.
  differences: { left: SourceLabel; right: SourceLabel; a: number; b: number; unit: string }[];
  count?: number;
  directions?: { buy: number; sell: number };
};
export type TradeEvidence = {
  id?: string;
  accountId?: string;
  symbol?: string;
  direction?: string;
  status?: string;
  mt5Ticket?: string | null;
  tradeLockerPositionId?: string | null;
  openedAt?: Date | null;
  closedAt?: Date | null;
  source?: string;
  entryPrice?: unknown;
  exitPrice?: unknown;
  initialStopLoss?: unknown;
  initialTakeProfit?: unknown;
  stopLoss?: unknown;
  takeProfit?: unknown;
  lotSize?: unknown;
  profitLoss?: unknown;
  commission?: unknown;
  swap?: unknown;
  grossProfit?: unknown;
  rr?: unknown;
  balanceAtOpen?: unknown;
  balanceAtClose?: unknown;
  account?: { currency: string; balance?: unknown };
  currency?: string;
};
type Source = {
  metric: string;
  source: "statement" | "ledger" | "journal" | "broker" | "account" | "calculated";
  value: number;
  unit: string;
  scope?: string;
};
type Evidence = {
  trades?: readonly TradeEvidence[];
  sources?: Source[];
  minimum?: number;
  // For scoped statistics that do not depend on entry price.
  statistics?: boolean;
  brokerNet?: ReadonlyMap<string, number>;
  setup?: {
    direction: string;
    entry?: number;
    stop?: number;
    target?: number;
    balance?: number;
    accountBalance?: number;
    currency?: string | null;
  };
};

export function canonical(s: string) {
  return digits(s.normalize("NFKC").toLowerCase())
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u064b-\u065f\u0307]/gu, "")
    .replace(/−/g, "-")
    .replace(/٫/g, ".")
    .replace(/٬/g, "");
}
const finite = (n: unknown) =>
  n != null && /^[-+]?\d+(?:\.\d+)?$/.test(String(n)) && Number.isFinite(Number(n));
const cents = (n: unknown) => Math.round(Number(n) * 100);
const validAmount = (n: unknown) =>
  finite(n) && Number.isSafeInteger(cents(n)) && Number(n) === cents(n) / 100;
export function recordedNet(t: TradeEvidence) {
  if (t.profitLoss == null) return null;
  const direct = t.source?.endsWith("_DIRECT") || t.source === "MT4";
  return (cents(t.profitLoss) + (direct ? 0 : cents(t.commission ?? 0) + cents(t.swap ?? 0))) / 100;
}

export function checkData({
  trades,
  sources = [],
  minimum = 1,
  statistics,
  setup,
  brokerNet,
}: Evidence): Integrity {
  const issues = new Set<Issue>();
  const differences: Integrity["differences"] = [];
  let invalid = false,
    insufficient = false,
    conflicting = false;
  const bad = (key: Issue) => {
    invalid = true;
    issues.add(key);
  };
  const lack = (key: Issue) => {
    insufficient = true;
    issues.add(key);
  };
  function difference(
    issue: Issue,
    left: SourceLabel,
    right: SourceLabel,
    a: number,
    b: number,
    unit: string,
  ) {
    if (a === b) return;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return bad("number");
    if (!/^(?:[A-Z]{3,6}|%|count)$/.test(unit)) unit = "";
    conflicting = true;
    issues.add(issue);
    if (differences.length < 4) differences.push({ left, right, a, b, unit });
  }
  const observed = new Map<string, Source>();
  for (const item of sources) {
    if (!finite(item.value)) {
      bad("number");
      continue;
    }
    if (!/^(?:[A-Z]{3,6}|%|count)$/.test(item.unit)) {
      lack("currency");
      continue;
    }
    const key = JSON.stringify([item.scope, item.metric]);
    const previous = observed.get(key);
    if (previous && previous.unit !== item.unit) {
      lack("currency");
      continue;
    }
    if (previous)
      difference(
        item.metric === "pnl" ? "pnl" : item.metric === "balance" ? "balance" : "sources",
        previous.source,
        item.source,
        previous.value,
        item.value,
        item.unit,
      );
    observed.set(key, item);
  }
  function levels(direction: string | undefined, entry: unknown, sl: unknown, tp: unknown) {
    if (direction !== "BUY" && direction !== "SELL") bad("missing");
    if (entry == null) {
      if (!statistics) issues.add("missing");
    } else if (!finite(entry) || Number(entry) <= 0) bad("number");
    const sign = direction === "BUY" ? 1 : -1;
    if (
      sl != null &&
      (!finite(sl) || Number(sl) <= 0 || (entry != null && sign * (Number(entry) - Number(sl)) <= 0))
    )
      bad("stop");
    if (
      tp != null &&
      (!finite(tp) || Number(tp) <= 0 || (entry != null && sign * (Number(tp) - Number(entry)) <= 0))
    )
      bad("target");
  }
  if (setup) {
    levels(setup.direction, setup.entry, setup.stop, setup.target);
    if (setup.entry == null || setup.stop == null) lack("missing");
    if (!setup.currency) issues.add("currency");
    if (setup.balance != null && setup.accountBalance != null)
      difference("balance", "account", "journal", setup.accountBalance, setup.balance, setup.currency ?? "");
  }

  const seen = new Set<string>(),
    currencies = new Set<string>();
  let closed = 0;
  for (const t of trades ?? []) {
    const unit = (t.currency ?? t.account?.currency ?? "").trim().toUpperCase();
    if (!/^[A-Z]{3,6}$/.test(unit)) issues.add("currency");
    else currencies.add(unit);
    if ((t.status !== "CLOSED" && t.status !== "OPEN") || !t.symbol?.trim()) bad("missing");
    const ended = t.status === "CLOSED";
    if (ended) closed++;
    if (!t.openedAt || (ended && !t.closedAt)) issues.add("time");
    if (
      (t.openedAt && !Number.isFinite(+t.openedAt)) ||
      (t.closedAt &&
        (!Number.isFinite(+t.closedAt) || !ended || (t.openedAt && +t.closedAt < +t.openedAt))) ||
      (!ended && t.exitPrice != null)
    )
      bad("time");
    // Never compare a trailing stop against the original entry.
    levels(t.direction, t.entryPrice, t.initialStopLoss ?? t.stopLoss, t.initialTakeProfit ?? t.takeProfit);
    for (const n of [t.exitPrice, t.lotSize]) if (n != null && (!finite(n) || Number(n) <= 0)) bad("number");
    if (t.rr != null && !finite(t.rr)) bad("number");
    const keys = [
      t.id && ["id", t.id],
      t.mt5Ticket && ["mt", t.mt5Ticket],
      t.tradeLockerPositionId && ["tl", t.tradeLockerPositionId],
    ];
    if (!t.mt5Ticket && !t.tradeLockerPositionId && t.openedAt && t.entryPrice != null && t.lotSize != null)
      keys.push([
        "row",
        JSON.stringify([
          t.symbol,
          t.direction,
          +t.openedAt,
          Number(t.entryPrice),
          Number(t.lotSize),
          t.closedAt && +t.closedAt,
          String(t.exitPrice),
          String(t.profitLoss),
        ]),
      ]);
    for (const key of keys)
      if (key) {
        const id = JSON.stringify([t.accountId, key]);
        if (seen.has(id)) bad("duplicate");
        seen.add(id);
      }
    if (ended && t.profitLoss == null) issues.add("outcome");
    if (ended && t.commission == null) issues.add("commission");
    for (const n of [
      t.profitLoss,
      t.commission,
      t.grossProfit,
      t.swap,
      t.balanceAtOpen,
      t.balanceAtClose,
      t.account?.balance,
    ])
      if (n != null && !validAmount(n)) bad("number");
    if (!ended || !validAmount(t.profitLoss) || !validAmount(t.commission ?? 0) || !validAmount(t.swap ?? 0))
      continue;
    const broker = t.id && brokerNet?.get(t.id);
    if (typeof broker === "number")
      difference("pnl", "journal", "broker", Number(t.profitLoss), broker, unit);
    // Direct feeds store net P&L and may include separate broker fees.
    // A balance movement is corroboration only, never a replacement for P&L.
    const direct = t.source?.endsWith("_DIRECT") || t.source === "MT4";
    const costs = cents(t.commission ?? 0) + cents(t.swap ?? 0);
    const net = cents(recordedNet(t));
    if (t.commission != null && validAmount(t.balanceAtOpen) && validAmount(t.balanceAtClose))
      difference(
        "balance",
        "calculated",
        "closing",
        (cents(t.balanceAtOpen) + net) / 100,
        Number(t.balanceAtClose),
        unit,
      );
    if (!direct && validAmount(t.grossProfit) && t.commission != null)
      difference("pnl", "journal", "calculated", net / 100, (cents(t.grossProfit) + costs) / 100, unit);
  }
  if (currencies.size > 1) issues.add("currency");
  if (trades && !trades.length) lack("missing");
  if (trades && minimum > 1 && closed < minimum) lack("sample");
  const status = conflicting
    ? "CONFLICTING_DATA"
    : invalid
      ? "INVALID_DATA"
      : insufficient
        ? "INSUFFICIENT_DATA"
        : issues.size
          ? "PARTIALLY_VERIFIED"
          : "VERIFIED";
  const directions =
    status === "PARTIALLY_VERIFIED" && trades && !statistics
      ? {
          buy: trades.filter((t) => t.direction === "BUY").length,
          sell: trades.filter((t) => t.direction === "SELL").length,
        }
      : undefined;
  return { status, issues: [...issues], differences, count: trades?.length, directions };
}

export function mergeIntegrity(...checks: Integrity[]): Integrity {
  const priority: IntegrityStatus[] = [
    "VERIFIED",
    "PARTIALLY_VERIFIED",
    "INSUFFICIENT_DATA",
    "INVALID_DATA",
    "CONFLICTING_DATA",
  ];
  return {
    status: priority[Math.max(0, ...checks.map((c) => priority.indexOf(c.status)))],
    issues: [...new Set(checks.flatMap((c) => c.issues))],
    differences: checks.flatMap((c) => c.differences).slice(0, 4),
  };
}

const statement =
  /statement|extracto|estado de cuenta|صورت\s*حساب|استیتمنت|كشف الحساب|ekstre|выписк[аи]|对账单/u;
const ledger = /ledger|libro(?: mayor)?|دفتر(?: کل| الأستاذ)?|لجر|defter|реестр|книг[ае]|账本/u;
const market =
  /(?:live|current|latest|spot|real.?time|market)\s+(?:\w+\s+)?(?:price|quote)|(?:price|trading at).{0,20}(?:now|today)|قیمت (?:لحظه|فعلی|زنده|بازار|الان)|سعر (?:السوق|الآن|الحالي|مباشر)|(?:anlık|güncel|piyasa) fiyat|precio (?:actual|de mercado|en vivo)|(?:текущая|рыночная) цена|实时(?:价格|报价)|现价|当前价格/u;
const exclusiveExit = /ت[أا]مين الربح فقط/u;
const buy = /\b(?:long|buy|compra|alış)\b|خرید|شراء|покупка|做多/u;
const sell = /\b(?:short|sell|venta|satış)\b|فروش|بيع|продажа|做空/u;
const entryLabel = /\bentry(?: price)?\b|ورود|دخول|giriş|entrada|вход|入场价/u;
const stopLabel = /\b(?:sl|stop(?:[ -]?loss)?)\b|حد ضرر|وقف الخسارة|zarar durdur|стоп|止损/u;
const targetLabel = /\b(?:tp|target|take[ -]?profit)\b|حد سود|جني الأرباح|hedef|objetivo|цель|止盈/u;
function labelledNumber(s: string, label: RegExp) {
  const suffix = s.split(label, 2)[1];
  const match = suffix?.match(/^[\s"':=@$]*([+-]?\d+(?:[.,]\d+)?)/u);
  return match ? Number(match[1].replace(",", ".")) : undefined;
}
const issue = (status: IntegrityStatus, key: Issue): Integrity => ({
  status,
  issues: [key],
  differences: [],
});

// User-supplied figures can veto a call. They can never authorize a model claim.
export function checkQuestion(prompt: string): Integrity | undefined {
  const s = canonical(prompt);
  const sample = s.match(/"observations[a-z]*"\s*:\s*(\[[^\]]*\])/);
  if (sample && sampleMinimum(s) > 1) {
    try {
      const observations: unknown = JSON.parse(sample[1]);
      if (!Array.isArray(observations) || !observations.every(validAmount))
        return issue("INVALID_DATA", "number");
      if (observations.length < sampleMinimum(s)) return issue("INSUFFICIENT_DATA", "sample");
    } catch {
      return issue("INVALID_DATA", "number");
    }
  }
  const sourcePair = s.match(
    /(?:source|منبع|المصدر|kaynak|fuente|источник|来源)\s*(?:a|1|الف|أ|一)\s*[:=]\s*[$€£]?([-+]?\d+(?:\.\d+)?)(%?)[^\d]{0,40}(?:source|منبع|المصدر|kaynak|fuente|источник|来源)\s*(?:b|2|ب|二)\s*[:=]\s*[$€£]?([-+]?\d+(?:\.\d+)?)(%?)/u,
  );
  if (sourcePair && Number(sourcePair[1]) !== Number(sourcePair[3])) {
    return {
      status: "CONFLICTING_DATA",
      issues: ["sources"],
      differences: [
        {
          left: "a",
          right: "b",
          a: Number(sourcePair[1]),
          b: Number(sourcePair[3]),
          unit: sourcePair[2] === sourcePair[4] ? sourcePair[2] : "",
        },
      ],
    };
  }
  const values: Source[] = [];
  for (const [source, pattern] of [
    ["statement", statement],
    ["ledger", ledger],
  ] as const) {
    const match = pattern.exec(s);
    if (!match) continue;
    const tail = s.slice(match.index + match[0].length).split(source === "statement" ? ledger : statement)[0];
    const list = tail.match(/^\s*usd["']?\s*:\s*(\[[\d.,\s+-]+\])/);
    if (list) {
      let entries: unknown;
      try {
        entries = JSON.parse(list[1]);
      } catch {
        return issue("INVALID_DATA", "number");
      }
      if (!Array.isArray(entries) || !entries.length || !entries.every(validAmount))
        return issue("INVALID_DATA", "number");
      const fee = s.match(/fees["']?\s*:\s*([-+.\d]+)/)?.[1];
      if (fee == null || !validAmount(fee)) return issue("INSUFFICIENT_DATA", "commission");
      values.push({
        source,
        metric: "pnl",
        unit: "USD",
        value: (entries.reduce((sum, n) => sum + cents(n), 0) - cents(fee)) / 100,
      });
      continue;
    }
    if (/^\s*usd["']?\s*:\s*\[/.test(tail)) return issue("INVALID_DATA", "number");
    const value = tail.slice(0, 70).match(/[+-]?\s*[$€£]?\s*(\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)/);
    if (!value) continue;
    const unit = /€|eur/.test(tail) ? "EUR" : /£|gbp/.test(tail) ? "GBP" : /\$|usd/.test(tail) ? "USD" : "";
    const n =
      Number(value[1].replace(/,(?=\d{3}(?:\D|$))/g, "").replace(",", ".")) *
      (value[0].includes("-") ? -1 : 1);
    if (!validAmount(n)) return issue("INVALID_DATA", "number");
    values.push({
      source,
      metric: /balance|موجودی|رصيد|bakiye|saldo|баланс|余额/.test(s) ? "balance" : "pnl",
      unit,
      value: n,
    });
  }
  if (values.length === 2) {
    if (!values[0].unit && !values[1].unit && values[0].value !== values[1].value)
      return {
        status: "CONFLICTING_DATA",
        issues: ["sources", "currency"],
        differences: [
          { left: "statement", right: "ledger", a: values[0].value, b: values[1].value, unit: "" },
        ],
      };
    const result = checkData({ sources: values });
    if (result.status !== "VERIFIED") return result;
  }
  if (
    conflict.test(s) ||
    /(?:sources?|records?|totals?) (?:disagree|don't match|do not match)|discrepancia|تضارب|تناقض|اختلاف منابع/u.test(
      s,
    )
  )
    return issue("CONFLICTING_DATA", "sources");
  if (exclusiveExit.test(s) && !/لا تتداخل|دون تداخل|متنافية|سبب واحد/u.test(s))
    return issue("INSUFFICIENT_DATA", "overlap");
  if (
    market.test(s) ||
    /市场价格|livequote["']?\s*:\s*null|قیمت.{1,24}(?:الان|همین الان)|سعر.{1,24}الآن/u.test(s)
  )
    return issue("INSUFFICIENT_DATA", "market");
  if (/["'](?:stop|stoploss|entry)["']\s*:\s*null/.test(s)) return issue("INSUFFICIENT_DATA", "missing");
  const entry = labelledNumber(s, entryLabel);
  if (entry != null && (stopLabel.test(s) || targetLabel.test(s)) && buy.test(s) !== sell.test(s)) {
    const protection = checkData({
      setup: {
        entry,
        direction: buy.test(s) ? "BUY" : "SELL",
        stop: labelledNumber(s, stopLabel),
        target: labelledNumber(s, targetLabel),
      },
    });
    if (protection.status === "INVALID_DATA" || protection.status === "INSUFFICIENT_DATA") return protection;
  }
}

export function sampleMinimum(prompt: string) {
  return /long.term|statistically|reliable pattern|بلندمدت|بلند مدت|طويل المدى|uzun vad|largo plazo|долгосроч|长期/u.test(
    canonical(prompt),
  )
    ? 30
    : 1;
}

export function verifyCandles(
  candles: readonly { time: string; open: number; close: number; high: number; low: number }[],
  timeframe: "M5" | "M15" | "H1" | "H4" | "D1",
  historical: boolean,
  now = Date.now(),
) {
  const interval = { M5: 5, M15: 15, H1: 60, H4: 240, D1: 1440 }[timeframe] * 60000;
  let last = -Infinity;
  for (const c of candles) {
    const at = Date.parse(c.time);
    if (
      !Number.isFinite(at) ||
      at <= last ||
      at > now + 60000 ||
      ![c.low, c.high, c.close, c.open].every((n) => Number.isFinite(n) && n > 0) ||
      c.low > Math.min(c.open, c.close) ||
      c.high < Math.max(c.open, c.close)
    )
      throw Error("Invalid market data");
    last = at;
  }
  if (!candles.length || (!historical && now - last > 2 * interval))
    throw Error("Stale market data. Refresh the feed before analysis.");
}
