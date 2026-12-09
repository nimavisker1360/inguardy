import type { Book, Candle, VerifiedSeries } from "./types";

export const sessionDefinitions = [
  { id: "asia", name: "Tokyo", zone: "Asia/Tokyo", open: 9, close: 18, color: "#38bdf8" },
  { id: "london", name: "London", zone: "Europe/London", open: 8, close: 17, color: "#a78bfa" },
  { id: "new-york", name: "New York", zone: "America/New_York", open: 8, close: 17, color: "#2dd4bf" },
  { id: "sydney", name: "Sydney", zone: "Australia/Sydney", open: 8, close: 17, color: "#fb923c" },
] as const;

export type SessionHours = { open: number; close: number }[];
const day = 86_400;
const formatters = new Map<string, Intl.DateTimeFormat>();

function zonedParts(seconds: number, zone: string) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(seconds * 1000).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000;
}

export function localToUtc(local: number, zone: string) {
  const offsets = new Set([-day, 0, day].map(offset => zonedParts(local + offset, zone) - (local + offset)));
  const candidates = [...offsets].map(offset => local - offset);
  const exact = candidates.filter(candidate => zonedParts(candidate, zone) === local);
  if (exact.length) return Math.min(...exact);
  return Math.min(...candidates.filter(candidate => zonedParts(candidate, zone) > local));
}

export function sessionWindows(start: number, end: number, hours?: SessionHours) {
  return sessionDefinitions.flatMap((definition, index) => {
    const { open, close } = hours?.[index] ?? definition;
    const localDay = Math.floor(zonedParts(start, definition.zone) / day) * day;
    const windows = [];
    for (let midnight = localDay - day; midnight <= localDay + (end - start) + 2 * day; midnight += day) {
      const weekday = new Date(midnight * 1000).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      const from = localToUtc(midnight + open * 3600, definition.zone);
      const to = localToUtc(midnight + close * 3600 + (close < open ? day : 0), definition.zone);
      if (from < end && to > start) windows.push({ ...definition, from, to });
    }
    return windows;
  }).sort((a, b) => a.from - b.from);
}

export function sessionSummary(now: number, hours?: SessionHours) {
  const windows = sessionWindows(now - 4 * day, now + 8 * day, hours);
  return sessionDefinitions.map(definition => {
    const own = windows.filter(window => window.id === definition.id);
    return {
      ...definition,
      current: own.find(window => window.from <= now && now < window.to),
      previous: own.findLast(window => window.to <= now),
      upcoming: own.find(window => window.from > now),
    };
  });
}

function average(values: number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

export function volatility(candles: Candle[], period: number) {
  if (candles.length < period + 1 || period < 2) return null;
  const ranges = candles.slice(1).map((candle, index) =>
    Math.max(candle.high - candle.low, Math.abs(candle.high - candles[index].close), Math.abs(candle.low - candles[index].close))
  );
  const recent = candles.slice(-period);
  const price = candles.at(-1)!.close;
  const atr = average(ranges.slice(-period));
  const previousRanges = ranges.slice(0, -period);
  const baseline = previousRanges.length >= period ? average(previousRanges.slice(-period * 4)) : null;
  const relative = baseline && baseline > 0 ? atr / baseline : null;
  const intensity = relative === null ? "Insufficient baseline" : relative < 0.75 ? "Low" : relative < 1.25 ? "Medium" : relative < 1.75 ? "High" : "Very high";
  return {
    atr, atrPercent: 100 * atr / price, relative, intensity,
    range: Math.max(...recent.map(candle => candle.high)) - Math.min(...recent.map(candle => candle.low)),
    change: 100 * (price / candles.at(-period - 1)!.close - 1),
  };
}

export function density(prices: number[], count: number) {
  if (prices.length < 2 || count < 1) return [];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  if (min === max) return [{ low: min, high: max, count: prices.length }];
  const width = (max - min) / count;
  const bins = Array.from({ length: count }, (_, index) => ({ low: min + index * width, high: index === count - 1 ? max : min + (index + 1) * width, count: 0 }));
  for (const price of prices) bins[Math.min(count - 1, Math.floor((price - min) / width))].count++;
  return bins;
}

export function bookMetrics(book: Pick<Book, "bids" | "asks">) {
  const total = (levels: Book["bids"]) => levels.reduce((sum, level) => sum + level.quantity, 0);
  const largest = (levels: Book["bids"]) => levels.reduce<(typeof levels)[number] | null>((best, level) => !best || level.quantity > best.quantity ? level : best, null);
  const bid = total(book.bids);
  const ask = total(book.asks);
  return {
    bid, ask, largestBid: largest(book.bids), largestAsk: largest(book.asks),
    imbalance: bid + ask ? (bid - ask) / (bid + ask) : 0,
    spread: book.asks[0] && book.bids[0] ? book.asks[0].price - book.bids[0].price : null,
  };
}

export function verifiedSummary(series: VerifiedSeries | null, period: number) {
  if (!series || series.source.environment !== "production" ||
    !["VERIFIED_LIVE", "VERIFIED_DELAYED"].includes(series.source.classification)) return null;
  return { source: series.source, volatility: volatility(series.candles, period), close: series.candles.at(-1)?.close };
}
