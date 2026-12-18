import {
  compareCommand,
  compareSeparator,
  digits,
  recentTrades,
  withoutMetrics,
  unsupportedMetric,
} from "./classifier";
import { InvalidJournalPeriod, journalPeriod } from "./journal-period";
import { takeClock } from "./journal-clock";

export const normalize = (s: string) =>
  digits(s.normalize("NFKC").toLowerCase())
    .replace(/\u0307/g, "")
    .replace(/[\s\u200c]+/g, " ")
    .trim();
export const sessions = [
  [/london|لندن|londra|londres|лондон[а-я]*|伦敦/u, "London"],
  [
    /new[ _-]?york|نیویورک|نیو یورک|نيويورك|نيو يورك|nueva york|нью[ -]йорк|纽约/u,
    "New York",
  ],
  [
    /asia|tokyo|آسیا|توکیو|آسيا|طوكيو|asya|tokio|азиат|токио|亚洲|东京/u,
    "Asia",
  ],
  [/sydney|سیدنی|سيدني|sidney|сидней|сиднейская|悉尼/u, "Sydney"],
] as const;
const account =
  /\baccounts?\b|حساب(?! (?:کن|شود|کرد))|hesap(?!la)|cuenta|сч[её]т|账户/u;
export const strategy =
  /strateg(?:y|ies)|استراتژی|استراتيجية|استراتيجي|strateji|estrategia|стратегия|策略/u;
export const playbook = /playbook|پلی ?بوک|دليل التداول|плейбук|交易手册/u;
const sessionWord = /session|سشن|جلسة|seans[ıi]?|sesión|сессия|时段/u;
const symbolWord = /\bsymbol\b|\bticker\b|نماد|رمز|sembol|símbolo|символ|品种/u;
const all =
  /all (?:my )?(?:history|time|trades)|تمام (?:سوابق|تاریخچه|معاملات)|همه معاملات|كل الصفقات|tüm işlemler|todas las operaciones|все сделки|全部交易/u;
export function fail(): never {
  throw new InvalidJournalPeriod();
}
function one<T>(items: T[]) {
  if (items.length > 1) fail();
  return items[0] as T | undefined;
}
type Named = { id: string; name: string };
export type Inventory = { accountId: string; symbol: string };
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
  return (
    one(found.filter((x) => x.name.length === found[0].name.length)) ?? fail()
  );
}

// Remove only recognized syntax. Any remaining token must resolve to exactly one
// scoped instrument. This also catches unsupported filters alongside a valid date.
const filler = new Set(
  (
    "what is was are were the my i how many did have do show me please calculate for of on in during at trades trade positions position count number maximum statistics results and " +
    "معاملات معامله معاملاتم ترید من چند چقدر است بود داشتم دارم را رو حساب کن محاسبه نمایش بده در طی برای روی میلادی آمار و " +
    "الصفقات صفقات صفقة كم عدد في عام سنة من احسب لي و أقصى " +
    "işlem işlemler işlemlerim kaç yaptım için yılında yılı en büyük ve " +
    "cuántas cuantas operaciones hice de del en para mi el año y " +
    "сколько сделок в за году год и максимальная"
  ).split(" "),
);
const gold = /^(?:gold|طلا|الذهب|altın|oro|золото|黄金)$/u;
const bitcoin = /^(?:bitcoin|بیتکوین|بيتكوين|биткоин|比特币|btc)$/u;
export function resolveSymbol(
  token: string | undefined,
  inventory: Inventory[],
  selected?: string | null,
  prompt = "",
) {
  if (!token) return;
  const symbols = [
    ...new Set(
      inventory
        .filter((r) => !selected || selected === r.accountId)
        .map((r) => r.symbol),
    ),
  ];
  const exact = symbols.filter((x) => normalize(x) === token);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    const written = prompt.split(/[\s?؟!，,،]+/u);
    return one(exact.filter((x) => written.includes(x))) ?? fail();
  }
  const alias = gold.test(token) ? "xauusd" : token.replace("/", "");
  const candidates = symbols.filter((x) =>
    bitcoin.test(token)
      ? /^btc(?:usd|usdt)?$/u.test(normalize(x))
      : normalize(x) === alias,
  );
  return one(candidates) ?? fail();
}

const conjunction = /\s+(?:and|و|y|ve|и)\s+|和|与|、/u;
export function split(s: string) {
  if (unsupportedMetric.test(s)) fail();
  const explicit =
    compareCommand.test(s) || /\bvs\b|versus|مقابل|对比/u.test(s);
  if (/(?:\band| و| ve| и| y|和|与|\bvs)\s*[?؟!]*$/u.test(s)) fail();
  const stripped = withoutMetrics(s)
    .replace(
      /(?:compare|compara|مقایسه|قارن|karşılaştır|сравни|比较|^对比)/u,
      " ",
    )
    .trim();
  // Conjunctions in a BETWEEN expression belong to its bounds.
  const bounds =
    /(?:between|بین|بين|entre|между|从).*\d\s*(?:and|و|y|и|和|与)\s*\d/u;
  const parts =
    (explicit || / با | with |مقابل/u.test(stripped)) && !bounds.test(stripped)
      ? stripped.split(compareSeparator)
      : [stripped];
  const groups = parts
    .flatMap((part) => {
      if (bounds.test(part)) return [part];
      return part.split(conjunction);
    })
    .map((x) => x.trim())
    .filter((x) => x && !/^(?:and|و|y|ve|и|和|与)$/u.test(x));
  if (!groups.length || groups.length > 4 || (explicit && groups.length < 2))
    fail();
  return groups;
}

export function parseScope(
  part: string,
  zone: string,
  now: Date,
  accounts: Named[],
  books: Named[],
  legacy: Named[],
) {
  let s = part;
  function named(pattern: RegExp, values: Named[]) {
    if (!pattern.test(s)) return;
    s = s.replace(pattern, " ");
    const found = lookup(s, values);
    s = s.replace(normalize(found.name), " ");
    return found;
  }
  const acc = named(account, accounts);
  const strat = named(strategy, books);
  const book = named(playbook, [...books, ...legacy]);
  // An explicit symbol label disambiguates words such as "IN" or "OPEN".
  const labelled = s.match(
    new RegExp("(?:" + symbolWord.source + ")\\s*[:=]?\\s*(\\S+)", "u"),
  );
  if (symbolWord.test(s) && !labelled) fail();
  if (labelled) s = s.replace(labelled[0], " ");
  if (symbolWord.test(s)) fail();
  const session = one(sessions.filter(([pattern]) => pattern.test(s)));
  if (sessionWord.test(s) && !session) fail();
  if (session) s = s.replace(session[0], " ").replace(sessionWord, " ");
  const history = all.test(s);
  if (history) s = s.replace(all, " ");
  const { rest, clock } = takeClock(s);
  s = rest;
  function choice<T extends string>(values: [RegExp, T][]) {
    const found = one(values.filter(([pattern]) => pattern.test(s)));
    if (found) s = s.replace(found[0], " ");
    return found?.[1];
  }
  const direction = choice([
    [/\bbuy\b|\blong\b|خرید|شراء|alış|compra|покупка|买入/u, "BUY"],
    [/\bsell\b|\bshort\b|فروش|بيع|satış|venta|продажа|卖出/u, "SELL"],
  ]);
  const status = choice([
    [
      /\bopen\b|(?:^| )باز(?= |$)|مفتوحة?|açık|abiertas?|открытые|未平仓/u,
      "OPEN",
    ],
    [/\bclosed\b|بسته|مغلقة?|kapalı|cerradas?|закрытые|已平仓/u, "CLOSED"],
  ]);
  const outcome = one(
    [
      /\b(?:winning|profitable)\b|برنده|سودده|رابح|kârlı|ganadoras|прибыльн|盈利交易/u.test(
        s,
      )
        ? "win"
        : null,
      /\blosing\b|بازنده|زیان ?ده|خاسر|zararlı|perdedoras|убыточн|亏损交易/u.test(
        s,
      )
        ? "loss"
        : null,
    ].filter(Boolean),
  );
  const match = s.match(recentTrades);
  let window;
  if (match) {
    const size = Number(match[0].match(/\d+/)?.[0]);
    if (size < 1 || size > 10000 || /[-.]\s*$/u.test(s.slice(0, match.index)))
      fail();
    window = {
      size,
      previous: /previous|قبل|السابقة|önceki|anteriores|предыдущ|之前/u.test(
        match[0],
      ),
    };
    s = s.replace(match[0], " ");
  }
  if (outcome)
    s = s.replace(
      /winning|losing|profitable|برنده|بازنده|سودده|زیان ?ده|رابحة?|خاسرة?|kârlı|zararlı|ganadoras|perdedoras|прибыльных|убыточных|盈利交易|亏损交易/u,
      " ",
    );
  s = normalize(s);
  const period = journalPeriod(s, zone, now, (token) => {
    s = s.replace(token, " ");
  });

  if (period) s = s.replace(/(?:^| )(?:year|سال|ماه)(?= |$)/gu, " ");
  s = s
    .replace(symbolWord, " ")
    .replace(/بیت کوین/u, "بیتکوین")
    .replace(/盈利交易|亏损交易|交易|有|多少|笔|的|在|年|和|与/gu, " ")
    .replace(/[?؟!¿،,。；;()]/gu, " ")
    .replace(/\.$/u, "")
    .trim();
  const words = s.split(/\s+/u).filter(Boolean);
  const token = one([
    ...(labelled ? [labelled[1].replace(/[?؟!,،]$/u, "")] : []),
    ...words.filter((w) => !filler.has(w)),
  ]);
  if (labelled && !token) fail();

  if (
    !period &&
    !window &&
    !token &&
    !session &&
    !acc &&
    !strat &&
    !book &&
    !direction &&
    !status &&
    !outcome &&
    !history &&
    !clock
  )
    fail();
  return {
    period,
    window,
    clock,
    session: session?.[1],
    token,
    acc,
    strat,
    book,
    direction,
    status,
    outcome,
  };
}
