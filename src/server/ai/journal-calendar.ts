// Values here are civil date keys, never UTC instants of trade openings.
export class InvalidJournalPeriod extends Error {}
const day = 86400000;
function invalid(): never {
  throw new InvalidJournalPeriod();
}

const isoDate = /(?<!\d)(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?!\d)/gu;
const before = /\bbefore|قبل از|پیش از|قبل(?: تاريخ)?|antes de|до|раньше/u;
const after = /\bafter|بعد از|پس از|بعد(?: تاريخ)?|después de|после/u;
const since = /\bsince|\bfrom|از|منذ|(?:^| )من|自|从|desde|(?:^| )с/u;
const through =
  /\bthrough|\buntil|截至|直到|至|تا پایان روز|تا|حتى|إلى|hasta(?: el)?|по/u;
const between = /\bbetween|بین(?: دو)?|بين|entre|между/u;
const on = /\bon|در|في|(?:^| )el|(?:^| )на/u;
type Consume = ((token: string) => void) | undefined;
const operators = [
  ["before", before, /^(?:之前|以前|前|(?:'?(?:den|dan|ten|tan) )?önce)/u],
  ["after", after, /^(?:之后|以后|后|(?:'?(?:den|dan|ten|tan) )?sonra)/u],
  ["through", through, /^(?:截至|(?:'?[ae] )?kadar)/u],
  ["between", between, null],
  ["since", since, /^(?:起|以来|(?:'?(?:den|dan|ten|tan) )?beri)/u],
  ["on", on, /^'?(?:de|da|te|ta)\b/u],
] as const;
function dateRange(s: string, consume: Consume) {
  const dates = [...s.matchAll(isoDate)];
  if (!dates.length) return;
  if (dates.length > 2) invalid();
  const [a, b] = dates.map(([, y, , m, d]) => {
    const t = Date.UTC(+y, +m - 1, +d);
    if (
      +y < 1900 ||
      +y > 9998 ||
      +m < 1 ||
      +m > 12 ||
      new Date(t).getUTCDate() !== +d
    )
      invalid();
    return t;
  });
  const prefix = s.slice(0, dates[0].index).trimEnd();
  const suffix = s
    .slice(dates.at(-1)!.index + dates.at(-1)![0].length)
    .trimStart();
  let op = "date";
  for (const [name, re, post] of operators) {
    const head = prefix.match(
      new RegExp("(?:" + re.source + ")(?: تاریخ| تاريخ)?$", "u"),
    )?.[0];
    const tail = post && suffix.match(post)?.[0];
    if (head || tail) {
      if (head) consume?.(head);
      if (tail) consume?.(tail);
      op = name;
      break;
    }
  }
  consume?.(
    s.slice(dates[0].index, dates.at(-1)!.index + dates.at(-1)![0].length),
  );
  if (b != null) {
    const separator = s
      .slice(dates[0].index + dates[0][0].length, dates[1].index)
      .trim();
    if (
      op === "before" ||
      op === "after" ||
      op === "on" ||
      b < a ||
      !/^(?:to|through|until|تا(?: تاریخ)?|إلى|الى|حتى|a|al|до|по|到|至|[-–—]|ile|و|and|y|и|和|与)$/u.test(
        separator,
      )
    )
      invalid();
    return { start: a, end: b + day };
  }
  if (op === "between") invalid();
  if (op === "before") return { start: null, end: a };
  if (op === "through") return { start: null, end: a + day };
  if (op === "since" || op === "after")
    return { start: a + (op === "after" ? day : 0), end: null };
  return { start: a, end: a + day };
}

const months = [
  "january ژانویه يناير ocak enero январь января январе",
  "february فوریه فبراير şubat febrero февраль февраля феврале",
  "march مارس mart marzo март марта марте",
  "april آوریل أبريل nisan abril апрель апреля апреле",
  "may مه مايو mayıs mayo май мая мае",
  "june ژوئن يونيو haziran junio июнь июня июне",
  "july ژوئیه جولای يوليو temmuz julio июль июля июле",
  "august اوت آگوست أغسطس ağustos agosto август августа августе",
  "september سپتامبر سبتمبر eylül septiembre сентябрь сентября сентябре",
  "october اکتبر أكتوبر ekim octubre октябрь октября октябре",
  "november نوامبر نوفمبر kasım noviembre ноябрь ноября ноябре",
  "december دسامبر ديسمبر aralık diciembre декабрь декабря декабре",
].map((x) => x.split(" "));
const ordinals = [
  "1 1st first اول نخست الأول الاول birinci primer primero первый первое 一",
  "2 2nd second دوم الثاني ikinci segundo второй второе 二",
  "3 3rd third سوم الثالث üçüncü tercer tercero третий 三",
  "4 4th fourth چهارم الرابع dördüncü cuarto четвертый четвёртый 四",
].map((x) => x.split(" "));
const ordinal = ordinals.flat().join("|");
const quarter = "quarter|فصل|سه ماهه|الربع|çeyrek|trimestre|квартал|季度";
const half = "half|نیمه|النصف|yarı|semestre|полугодие|半年";
function division(unit: string, short: string) {
  return new RegExp(
    String.raw`(?:\b${short}([1-4])|(?:${unit})\s*(${ordinal})|(?:第)?(${ordinal})\.?\s*(?:${unit}))(?!\d)`,
    "u",
  );
}
const q = division(quarter, "q"),
  h = division(half, "h");
export function calendarRange(s: string, year: number, consume?: Consume) {
  if (
    /شمسی|خورشیدی|هجری|هجري|قمری|جلالی|jalali|hijri|فروردین|اردیبهشت|خرداد|تیرماه|مرداد|شهریور|مهرماه|آبان|آذر|دی ماه|بهمن|اسفند|农历/u.test(
      s,
    )
  )
    invalid();
  if (/\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/u.test(s)) invalid();
  const explicit = dateRange(s, consume);
  if (explicit) return explicit;
  const years = [...s.matchAll(/(?<![a-z\d./-])\d{4}(?![a-z\d./-])/gu)];
  if (years.length > 1) invalid();
  const y = Number(years[0]?.[0] ?? year);
  if (y < 1900 || y > 9998) invalid();
  if (!years.length && !consume && !q.test(s) && !h.test(s)) return;
  const named = s
    .split(/[^\p{L}]+/u)
    .map((w) => months.findIndex((m) => m.includes(w)))
    .filter((i) => i >= 0);
  const numeric = s.match(/年\s*(\d{1,2})月/u);
  if (numeric) named.push(+numeric[1] - 1);
  const quarterMatch = s.match(q);
  const halfMatch = s.match(h) ?? s.match(/(上|下)半年/u);
  if (named.length + Number(!!quarterMatch) + Number(!!halfMatch) > 1)
    invalid();
  if (!years.length && !quarterMatch && !halfMatch && !named.length) return;
  if (named.length && (!years.length || named[0] < 0 || named[0] > 11))
    invalid();
  const width = quarterMatch ? 3 : halfMatch ? 6 : named.length ? 1 : 12;
  const match = quarterMatch ?? halfMatch;
  const token = match?.slice(1).find(Boolean);
  const index =
    token === "上"
      ? 0
      : token === "下"
        ? 1
        : token
          ? ordinals.findIndex((o) => o.includes(token))
          : (named[0] ?? 0);
  if (index < 0 || index * width >= 12) invalid();
  if (match) consume?.(match[0]);
  if (numeric) consume?.(numeric[0]);
  else if (named.length)
    consume?.(s.split(/[^\p{L}]+/u).find((w) => months[named[0]].includes(w))!);
  if (years.length) consume?.(years[0][0]);
  return {
    start: Date.UTC(y, index * width),
    end: Date.UTC(y, (index + 1) * width),
  };
}
