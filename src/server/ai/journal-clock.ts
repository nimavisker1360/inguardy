import { InvalidJournalPeriod } from "./journal-calendar";

export type ClockWindow = { start: number; end: number };
const clock = String.raw`(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm|صبح|عصر|شب|ظهر|صباحا|مساء))?`;
const pair = new RegExp(
  String.raw`(?<![\d:/.-])(?:(?:between|from|از|بین|من|بين|de|entre|с|desde|从)\s*)?(?:(?:ساعت|الساعة|saat|las)\s*)?${clock}\s*(?:to|until|and|تا|و|إلى|الى|ile|a|y|до|и|到|至|[-–—])\s*(?:(?:ساعت|الساعة|las)\s*)?${clock}(?![\d:/-])`,
  "u",
);
const single = new RegExp(
  String.raw`(?<![\d:/.-])(?:(before|after|قبل از|بعد از|قبل|بعد|antes de|después de|до|после)\s*(?:(?:ساعت|الساعة|las)\s*)?)?${clock}(?![\d:/-])(?:\s*('?(?:den|dan|ten|tan) (?:önce|sonra)|之前|之后))?`,
  "gu",
);
function minute(hour: string, mm = "0", marker?: string) {
  let h = +hour;
  if (marker) {
    if (!h || h > 12) throw new InvalidJournalPeriod();
    h = (h % 12) + (/pm|عصر|شب|ظهر|مساء/u.test(marker) ? 12 : 0);
  }
  if (h > 24 || +mm > 59 || (h === 24 && +mm)) throw new InvalidJournalPeriod();
  return h * 60 + +mm;
}
export function takeClock(s: string): { rest: string; clock?: ClockWindow } {
  const match = s.match(pair);
  const result = (token: string, start: number, end: number) => {
    if (start === end || start === 1440) throw new InvalidJournalPeriod();
    return { rest: s.replace(token, " ").trim(), clock: { start, end } };
  };
  if (
    match &&
    /:|ساعت|الساعة|saat|am|pm|صبح|عصر|ظهر|شب|صباحا|مساء/u.test(match[0])
  ) {
    const [, a, b, c, d, e, f] = match;
    // Persian "۹ تا ۱۲ صبح" denotes the morning ending at noon.
    return result(
      match[0],
      minute(a, b, c),
      minute(d, e, !c && f === "صبح" && +d === 12 ? undefined : f),
    );
  }
  for (const [token, pre, h, m, mark, post] of s.matchAll(single)) {
    if (!(pre || post) || !(m || mark || /ساعت|الساعة/u.test(token))) continue;
    const t = minute(h, m, mark);
    return /before|قبل|antes|до|önce|之前/u.test(pre || post)
      ? result(token, 0, t)
      : result(token, t, 1440);
  }
  return { rest: s };
}

export function displayClock({ start, end }: ClockWindow) {
  const fmt = (n: number) =>
    [Math.floor(n / 60), n % 60]
      .map((x) => String(x).padStart(2, "0"))
      .join(":");
  return "[" + fmt(start) + ", " + fmt(end) + (end < start ? " +1d" : "") + ")";
}
