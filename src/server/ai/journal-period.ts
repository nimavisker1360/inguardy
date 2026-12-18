import { validZone } from "@/lib/display-time";
import { digits } from "./classifier";

export function journalZone(
  pref: { mode: string; zone: string | null } | null,
  device?: string,
) {
  if (pref?.mode === "manual" && validZone(pref.zone)) return pref.zone;
  return validZone(device) ? device : "UTC";
}

const day = 86_400_000;
const iso = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);
export class InvalidJournalPeriod extends Error {}

// Journal entries store civil dates as UTC date keys. Trades store actual instants.
export function journalPeriod(
  prompt: string,
  timeZone: string,
  now = new Date(),
) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  function dateKey(ms: number) {
    const parts = Object.fromEntries(
      fmt.formatToParts(ms).map((p) => [p.type, p.value]),
    );
    return [parts.year, parts.month, parts.day].join("-");
  }
  // Find the first instant of each local day separately, including midnight transitions.
  function boundary(key: number) {
    const target = iso(key);
    let lo = key - day,
      hi = key + day;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (dateKey(mid) < target) lo = mid;
      else hi = mid;
    }
    return new Date(hi);
  }
  function range(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      throw new InvalidJournalPeriod();
    return {
      from: iso(start),
      through: iso(end - day),
      timeZone,
      hours: null as number | null,
      openedAt: { gte: boundary(start), lt: boundary(end) },
      date: { gte: new Date(start), lt: new Date(end) },
    };
  }
  const s = digits(prompt.normalize("NFKC").toLowerCase())
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ");
  const today = Date.parse(dateKey(+now));
  const tomorrow = today + day;
  const dates = [...s.matchAll(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/g)].map(
    ([, y, m, d]) => {
      const key = [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-");
      const stamp = Date.parse(key);
      if (
        !Number.isFinite(stamp) ||
        iso(stamp) !== key ||
        +y < 1900 ||
        +y > 9998
      )
        throw new InvalidJournalPeriod();
      return stamp;
    },
  );
  if (dates.length > 2) throw new InvalidJournalPeriod();
  if (dates.length) {
    const since = /since|از (?:تاریخ )?\d|منذ|desde|с \d|以来/u.test(s);
    const untilToday = /today|امروز|اليوم|bugün|hoy|сегодня|今天/u.test(s);
    return range(
      dates[0],
      dates[1] != null
        ? dates[1] + day
        : since || untilToday
          ? tomorrow
          : dates[0] + day,
    );
  }
  const recentHours =
    s.match(
      /(?:last|past|son|últimas|آخر|последн(?:ие|их)|近|过去|最近)\s*(\d+)\s*(?:hours?|hrs?|saat|horas?|ساع(?:ة|ات)|час|小时)/u,
    ) ?? s.match(/(\d+)\s*(?:ساعت|ساعة|ساعات)\s*(?:اخیر|گذشته|الماضية)/u);
  if (recentHours) {
    const hours = Number(recentHours[1]);
    if (hours < 1 || hours > 8760) throw new InvalidJournalPeriod();
    const gte = new Date(+now - hours * 3600000);
    return {
      ...range(Date.parse(dateKey(+gte)), tomorrow),
      openedAt: { gte, lt: now },
      hours,
    };
  }
  const rolling =
    s.match(
      /(?:last|past|previous|son|últim[oa]s|ultim[oa]s|[آا]خر|последн(?:ие|их)|近|过去|最近)\s*(\d+)\s*(weeks?|months?|hafta|ay\b|semanas?|meses|أسابيع|اسابيع|أشهر|اشهر|شهور|недел|месяц|周|个?月|هفته|ماه)/u,
    ) ??
    s.match(
      /(\d+)\s*(هفته|ماه|أسابيع|أشهر|شهور)\s*(?:اخیر|گذشته|قبل|الماضية|الأخيرة)/u,
    );
  if (
    rolling ||
    /دو هفته (?:گذشته|اخیر)|last two weeks|الأسبوعين الماضيين|son iki hafta|últimas dos semanas|последние две недели|最近两周/u.test(
      s,
    )
  ) {
    const n = Number(rolling?.[1] ?? 2);
    if (!n || n > 520) throw new InvalidJournalPeriod();
    if (
      !rolling ||
      /week|هفته|hafta|semana|سابيع|أسابيع|недел|周/u.test(rolling[2])
    )
      return range(tomorrow - 7 * n * day, tomorrow);
    if (n > 120) throw new InvalidJournalPeriod();
    const end = new Date(tomorrow);
    const y = end.getUTCFullYear(),
      m = end.getUTCMonth() - n;
    return range(
      Date.UTC(
        y,
        m,
        Math.min(
          end.getUTCDate(),
          new Date(Date.UTC(y, m + 1, 0)).getUTCDate(),
        ),
      ),
      tomorrow,
    );
  }
  const last =
    s.match(
      /(?:last|past|previous|son|últimos|ultimos|آخر|اخر|الماضية|последн(?:ие|их)|近|过去|最近)\s*(\d+)\s*(?:days?|gün|d[ií]as?|أيام|ايام|يوم|дн|день|суток|天|روز)/u,
    ) ??
    s.match(
      /(\d+)\s*(?:روز|أيام|ايام|يوم|天)\s*(?:اخیر|گذشته|الماضية|الأخيرة|内)/u,
    );
  if (last) {
    const n = Number(last[1]);
    if (n < 1 || n > 3650) throw new InvalidJournalPeriod();
    return range(tomorrow - n * day, tomorrow);
  }
  if (
    /last seven days|past seven days|هفت روز (?:گذشته|اخیر)|最近七天/u.test(s)
  )
    return range(tomorrow - 7 * day, tomorrow);
  if (
    /last thirty days|past thirty days|سی روز (?:گذشته|اخیر)|最近三十天/u.test(
      s,
    )
  )
    return range(tomorrow - 30 * day, tomorrow);
  const ago = s.match(
    /(\d+)\s*(?:days? ago|روز (?:پیش|قبل)|gün önce|дн[а-я]+ назад|天前)/u,
  );
  if (ago) {
    const n = Number(ago[1]);
    if (n > 3650) throw new InvalidJournalPeriod();
    return range(today - n * day, tomorrow - n * day);
  }
  if (/yesterday|دیروز|[أا]مس(?!\p{L})|dün|\bayer\b|вчера|昨天/u.test(s))
    return range(today - day, today);
  if (/today|امروز|اليوم|bugün|hoy|сегодня|今天/u.test(s))
    return range(today, tomorrow);
  const civil = new Date(today);
  const monday = today - ((civil.getUTCDay() + 6) % 7) * day;
  const year = civil.getUTCFullYear();
  const month = civil.getUTCMonth();
  const q = s.match(
    /(?:\bq|quarter |فصل |الربع |çeyrek |trimestre |квартал |第)([1-4])(?!\d)(?:季度)?(?:\s+(\d{4}))?/u,
  );
  if (q) {
    const y = Number(q[2] ?? s.match(/\b\d{4}\b/)?.[0] ?? year);
    if (y < 1900 || y > 9998) throw new InvalidJournalPeriod();
    return range(Date.UTC(y, (+q[1] - 1) * 3), Date.UTC(y, +q[1] * 3));
  }
  const start = month - (month % 3);
  if (
    /(?:last|previous) quarter|فصل (?:قبل|گذشته)|سه ماهه (?:قبل|گذشته)|الربع (?:الماضي|السابق)|geçen çeyrek|trimestre pasado|прошл[а-я]+ квартал|上季度/u.test(
      s,
    )
  )
    return range(Date.UTC(year, start - 3), Date.UTC(year, start));
  if (
    /this quarter|این فصل|فصل جاری|سه ماهه جاری|هذا الربع|bu çeyrek|este trimestre|эт[а-я]+ квартал|本季度/u.test(
      s,
    )
  )
    return range(Date.UTC(year, start), tomorrow);
  if (
    /(?:last|previous) week|هفته (?:گذشته|قبل|پیش)|[اأ]سبوع (?:الماضي|السابق)|geçen hafta|semana (?:pasada|anterior)|прошл[а-я]+ недел|上周|上星期/u.test(
      s,
    )
  )
    return range(monday - 7 * day, monday);
  if (
    /this week|week to date|این هفته|هفته (?:جاری|فعلی)|هذا ال[أا]سبوع|ال[أا]سبوع الحالي|bu hafta|esta semana|эт[а-я]+ недел|本周|这周|这星期/u.test(
      s,
    )
  )
    return range(monday, tomorrow);
  if (
    /(?:last|previous) month|ماه (?:گذشته|قبل|پیش)|الشهر (?:الماضي|السابق)|geçen ay|mes (?:pasado|anterior)|прошл[а-я]+ месяц|上个?月/u.test(
      s,
    )
  )
    return range(Date.UTC(year, month - 1), Date.UTC(year, month));
  if (
    /this month|month to date|این ماه|ماه (?:جاری|فعلی)|هذا الشهر|الشهر الحالي|bu ay|este mes|эт[а-я]+ месяц|本月|这个月/u.test(
      s,
    )
  )
    return range(Date.UTC(year, month), tomorrow);
  if (
    /last year|previous year|سال (?:قبل|گذشته)|پارسال|السنة الماضية|العام الماضي|geçen yıl|año pasado|прошл[а-я]+ год|去年/u.test(
      s,
    )
  )
    return range(Date.UTC(year - 1, 0), Date.UTC(year, 0));
  if (
    /this year|year to date|امسال|این سال|سال جاری|هذه السنة|هذا العام|bu yıl|este año|эт[а-я]+ год|今年/u.test(
      s,
    )
  )
    return range(Date.UTC(year, 0), tomorrow);
  return null;
}
