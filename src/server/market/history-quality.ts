import type { Candle } from "./market-data-service";
import { historicalFrameMs } from "@/lib/historical-csv";
import { calendarFor } from "@/lib/market-calendar";
import { iso, type Frame, type Entry } from "@/lib/market-history";
import { candleSchema } from "@/lib/ai-backtest/rules";
export type Window = { start: number; end: number; frame: Frame };
export function quality(bars: Candle[], w: Window, e: Entry, now = Date.now()) {
  const step = historicalFrameMs[w.frame],
    open = calendarFor({ ...e.profile, timeframe: w.frame });
  if (
    !Number.isFinite(w.start + w.end) ||
    w.start >= w.end ||
    w.start % step ||
    w.end % step ||
    w.end > now ||
    (w.end - w.start) / step > 300000
  )
    throw Error("Invalid, unfinished or oversized UTC window.");
  let prev = -Infinity,
    last = 0;
  const seen = new Set<number>();
  for (const b of bars) {
    const t = Date.parse(b.time);
    if (t <= prev) throw Error("Duplicate or out-of-order candles.");
    if (!candleSchema.safeParse(b).success || t % step || t < w.start || t + step > w.end || !open(t))
      throw Error("Invalid OHLC, timeframe or session at " + b.time);
    if (last && Math.abs(b.open / last - 1) > (e.symbol === "BTCUSD" ? 0.35 : 0.15))
      throw Error("Unexpected price discontinuity at " + b.time);
    seen.add(t);
    prev = t;
    last = b.close;
  }
  const gaps: { start: number; end: number }[] = [];
  let missing = 0,
    segment: (typeof gaps)[number] | undefined;
  for (let t = w.start; t < w.end; t += step) {
    if (!open(t)) continue;
    if (seen.has(t)) {
      segment = undefined;
      continue;
    }
    missing++;
    if (!segment) {
      segment = { start: t, end: t + step };
      gaps.push(segment);
    }
    segment.end = t + step;
  }
  return {
    count: bars.length,
    missing,
    gaps,
    quality: missing ? "Incomplete" : bars.length ? "Verified" : "No open sessions",
  };
}
export function aggregate(bars: Candle[], from: Frame, to: Frame, e: Entry) {
  const span = historicalFrameMs[to],
    step = historicalFrameMs[from];
  if (span < step || span % step || span > 3600000) throw Error("Unsupported aggregation.");
  if (span === step) return bars;
  const open = calendarFor({ ...e.profile, timeframe: from });
  const groups = new Map<number, Candle[]>();
  for (const b of bars) {
    const t = Math.floor(Date.parse(b.time) / span) * span;
    const g = groups.get(t) ?? [];
    g.push(b);
    groups.set(t, g);
  }
  const result: Candle[] = [];
  for (const [t, g] of groups) {
    const actual = new Set(g.map((b) => Date.parse(b.time)));
    let full = true;
    for (let i = t; i < t + span; i += step) if (open(i) && !actual.has(i)) full = false;
    if (!full || t + span > Date.now()) continue;
    result.push({
      time: iso(t),
      open: g[0].open,
      high: Math.max(...g.map((b) => b.high)),
      low: Math.min(...g.map((b) => b.low)),
      close: g[g.length - 1].close,
      ...(g.every((b) => b.volume !== undefined) ? { volume: g.reduce((v, b) => v + b.volume!, 0) } : {}),
    });
  }
  return result;
}
export function pages(w: Window) {
  const result: Window[] = [],
    size = 5000 * historicalFrameMs[w.frame];
  for (let start = w.start; start < w.end; start += size)
    result.push({ ...w, start, end: Math.min(start + size, w.end) });
  return result;
}
