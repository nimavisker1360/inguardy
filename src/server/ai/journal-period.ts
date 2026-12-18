import { validZone } from "@/lib/display-time";
import { digits } from "./classifier";
import { calendarRange, InvalidJournalPeriod } from "./journal-calendar";

export function journalZone(
  pref: { mode: string; zone: string | null } | null,
  device?: string,
) {
  if (pref?.mode === "manual" && validZone(pref.zone)) return pref.zone;
  return validZone(device) ? device : "UTC";
}

const day = 86_400_000;
const iso = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);
export { InvalidJournalPeriod };

// Journal entries store civil dates as UTC date keys. Trades store actual instants.
export function journalPeriod(
  prompt: string,
  timeZone: string,
  now = new Date(),
  consumed?: (token: string) => void,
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
  function range(lower: number | null, upper: number | null) {
    // Keep concrete civil keys for display consumers. Omit open sides in SQL.
    const start = lower ?? Date.UTC(1000, 0),
      end = upper ?? Date.UTC(9999, 0);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      throw new InvalidJournalPeriod();
    return {
      from: lower == null ? "−∞" : iso(start),
      openStart: lower == null,
      openEnd: upper == null,
      through: upper == null ? "+∞" : iso(end - day),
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
  const matches = (re: RegExp) => {
    const m = s.match(re);
    if (m) consumed?.(m[0]);
    return !!m;
  };
  const recentHours =
    s.match(
      /(?:last|past|son|últimas|آخر|последн(?:ие|их)|近|过去|最近)\s*(\d+)\s*(?:hours?|hrs?|saat|horas?|ساع(?:ة|ات)|час|小时)/u,
    ) ?? s.match(/(\d+)\s*(?:ساعت|ساعة|ساعات)\s*(?:اخیر|گذشته|الماضية)/u);
  if (recentHours) {
    consumed?.(recentHours[0]);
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
      /(?:last|past|previous|son|últim[oa]s|ultim[oa]s|[آا]خر|последн(?:ие|их)|近|过去|最近)\s*(\d+)\s*(weeks?|months?|hafta|ay\b|semanas?|meses|أسابيع|اسابيع|أشهر|اشهر|شهور|недел[а-я]*|месяц[а-я]*|周|个?月|هفته|ماه)/u,
    ) ??
    s.match(
      /(\d+)\s*(هفته|ماه|أسابيع|أشهر|شهور)\s*(?:اخیر|گذشته|قبل|الماضية|الأخيرة)/u,
    );
  if (
    rolling ||
    matches(
      /دو هفته (?:گذشته|اخیر)|last two weeks|الأسبوعين الماضيين|son iki hafta|últimas dos semanas|последние две недели|最近两周/u,
    )
  ) {
    if (rolling) consumed?.(rolling[0]);
    const n = Number(rolling?.[1] ?? 2);
    if (!n || n > 520) throw new InvalidJournalPeriod();
    if (
      !rolling ||
      /week|هفته|hafta|semana|سابيع|أسابيع|недел[а-я]*|周/u.test(rolling[2])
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
      /(?:last|past|previous|son|últimos|ultimos|آخر|اخر|الماضية|последн(?:ие|их)|近|过去|最近)\s*(\d+)\s*(?:days?|gün|d[ií]as?|أيام|ايام|يوم|дн[а-я]*|день|суток|天|روز)/u,
    ) ??
    s.match(
      /(\d+)\s*(?:روز|أيام|ايام|يوم|天)\s*(?:اخیر|گذشته|الماضية|الأخيرة|内)/u,
    );
  if (last) {
    consumed?.(last[0]);
    const n = Number(last[1]);
    if (n < 1 || n > 3650) throw new InvalidJournalPeriod();
    return range(tomorrow - n * day, tomorrow);
  }
  if (
    matches(/last seven days|past seven days|هفت روز (?:گذشته|اخیر)|最近七天/u)
  )
    return range(tomorrow - 7 * day, tomorrow);
  if (
    matches(
      /last thirty days|past thirty days|سی روز (?:گذشته|اخیر)|最近三十天/u,
    )
  )
    return range(tomorrow - 30 * day, tomorrow);
  const ago = s.match(
    /(\d+)\s*(?:days? ago|روز (?:پیش|قبل)|gün önce|дн[а-я]+ назад|天前)/u,
  );
  if (ago) {
    consumed?.(ago[0]);
    const n = Number(ago[1]);
    if (n > 3650) throw new InvalidJournalPeriod();
    return range(today - n * day, tomorrow - n * day);
  }
  const absolute = calendarRange(s, new Date(today).getUTCFullYear(), consumed);
  if (absolute) return range(absolute.start, absolute.end);
  if (matches(/yesterday|دیروز|[أا]مس(?!\p{L})|dün|\bayer\b|вчера|昨天/u))
    return range(today - day, today);
  if (matches(/today|امروز|اليوم|bugün|hoy|сегодня|今天/u))
    return range(today, tomorrow);
  const civil = new Date(today);
  const monday = today - ((civil.getUTCDay() + 6) % 7) * day;
  const year = civil.getUTCFullYear();
  const month = civil.getUTCMonth();
  const start = month - (month % 3);
  if (
    matches(
      /(?:last|previous) quarter|فصل (?:قبل|گذشته)|سه ماهه (?:قبل|گذشته)|الربع (?:الماضي|السابق)|geçen çeyrek|trimestre pasado|прошл[а-я]+ квартал|上季度/u,
    )
  )
    return range(Date.UTC(year, start - 3), Date.UTC(year, start));
  if (
    matches(
      /this quarter|این فصل|فصل جاری|سه ماهه جاری|هذا الربع|bu çeyrek|este trimestre|эт[а-я]+ квартал|本季度/u,
    )
  )
    return range(Date.UTC(year, start), tomorrow);
  if (
    matches(
      /(?:last|previous) week|هفته (?:گذشته|قبل|پیش)|(?:ال)?[اأ]سبوع (?:الماضي|السابق)|geçen hafta|semana (?:pasada|anterior)|прошл[а-я]+ недел[а-я]*|上周|上星期/u,
    )
  )
    return range(monday - 7 * day, monday);
  if (
    matches(
      /this week|week to date|این هفته|هفته (?:جاری|فعلی)|هذا ال[أا]سبوع|ال[أا]سبوع الحالي|bu hafta|esta semana|эт[а-я]+ недел[а-я]*|本周|这周|这星期/u,
    )
  )
    return range(monday, tomorrow);
  if (
    matches(
      /(?:last|previous) month|ماه (?:گذشته|قبل|پیش)|الشهر (?:الماضي|السابق)|geçen ay|mes (?:pasado|anterior)|прошл[а-я]+ месяц[а-я]*|上个?月/u,
    )
  )
    return range(Date.UTC(year, month - 1), Date.UTC(year, month));
  if (
    matches(
      /this month|month to date|این ماه|ماه (?:جاری|فعلی)|هذا الشهر|الشهر الحالي|bu ay|este mes|эт[а-я]+ месяц[а-я]*|本月|这个月/u,
    )
  )
    return range(Date.UTC(year, month), tomorrow);
  if (
    matches(
      /last year|previous year|سال (?:قبل|گذشته)|پارسال|السنة الماضية|العام الماضي|geçen yıl|año pasado|прошл[а-я]+ год|去年/u,
    )
  )
    return range(Date.UTC(year - 1, 0), Date.UTC(year, 0));
  if (
    matches(
      /this year|year to date|امسال|این سال|سال جاری|هذه السنة|هذا العام|bu yıl|este año|эт[а-я]+ год|今年/u,
    )
  )
    return range(Date.UTC(year, 0), tomorrow);
  return null;
}
