import { emaValues } from "@/lib/chart-analysis";
import { insideSession, localClock } from "./calendar";
import type { Rules } from "./rules";
import type { Candle } from "@/server/market/market-data-service";

export const definitions = {
  MACD: "EMA(half period rounded down) minus EMA(period), or EMA12 minus EMA26 for period 26",
  MACDSignal: "9-bar EMA of MACD",
  upperBand: "SMA ± two population standard deviations, upper",
  lowerBand: "SMA ± two population standard deviations, lower",
  VWAP: "Rolling typical price weighted by tick volume",
  Stochastic: "Fast %K over the last period",
  ADX: "Wilder ADX",
  swingHigh: "Last confirmed pivot high with period bars strictly lower on both sides",
  swingLow: "Last confirmed pivot low with period bars strictly higher on both sides",
  higherHigh: "New confirmed pivot exceeds previous high",
  higherLow: "New confirmed pivot exceeds previous low",
  lowerHigh: "New confirmed pivot below previous high",
  lowerLow: "New confirmed pivot below previous low",
  support: "Lowest low of previous period",
  resistance: "Highest high of previous period",
  breakout: "Close outside prior range",
  retest: "First revisit and close beyond last breakout level before expiry",
  engulfing: "Opposite body fully covers prior body",
  pinBar: "Dominant wick at least period times body and twice opposite wick",
  insideBar: "High and low strictly within prior candle",
  FVG: "Three-bar wick gap. Latest zone stays active until a full fill, replacement or expiry",
  orderBlock:
    "Last opposite full candle before a close outside prior range. Invalid at close beyond distal edge, replacement or expiry",
  mitigation: "First later touch of a valid order block",
  BOS: "Close through prior range in existing or initial direction",
  CHoCH: "First opposite range break after a directional break",
  sweep: "Wick through prior range followed by close back inside",
  equalHighs: "High within one tick of prior range high",
  equalLows: "Low within one tick of prior range low",
  premium: "Close above prior range midpoint",
  discount: "Close below prior range midpoint",
  sessionHigh: "Running high of strategy entry session",
  sessionLow: "Running low of strategy entry session",
  previousDayHigh: "High of last observed strategy calendar day",
  previousDayLow: "Low of last observed strategy calendar day",
};
export type Feature = keyof typeof definitions;
export type Zone = {
  kind: string;
  formed: string;
  confirmed: string;
  invalidated: string | null;
  low: number;
  high: number;
  side: number;
};
type Bar = Candle & { openTime: number; closeTime: number };
type Series = (number | null)[];

function adx(bars: Bar[], p: number): Series {
  let plus = 0,
    minus = 0,
    tr = 0,
    total = 0;
  return bars.map((b, i) => {
    if (!i) return null;
    const prev = bars[i - 1],
      up = b.high - prev.high,
      down = prev.low - b.low;
    const decay = i <= p ? 1 : (p - 1) / p;
    plus = plus * decay + (up > 0 && up > down ? up : 0);
    minus = minus * decay + (down > 0 && down > up ? down : 0);
    tr = tr * decay + Math.max(b.high - b.low, Math.abs(b.high - prev.close), Math.abs(b.low - prev.close));
    if (i < p) return null;
    const dx = tr && plus + minus ? (100 * Math.abs(plus - minus)) / (plus + minus) : 0;
    total = i < 2 * p ? total + dx / p : (total * (p - 1) + dx) / p;
    return i >= 2 * p - 1 ? total : null;
  });
}

export function featureValues(
  bars: Bar[],
  kind: Feature,
  p: number,
  rules: Pick<Rules,"timezone"|"session">,
  tick: number,
  zones?: Zone[],
): Series {
  if (kind === "ADX") return adx(bars, p);
  if (kind === "MACD" || kind === "MACDSignal") {
    const prices = bars.map((c) => c.close),
      fast = emaValues(prices, p === 26 ? 12 : Math.max(1, Math.floor(p / 2))),
      slow = emaValues(prices, p);
    const diff = slow.map((s, i) => (s === null ? null : fast[i]! - s));
    if (kind === "MACD") return diff;
    const sig = emaValues(diff.slice(p - 1) as number[], 9);
    return diff.map((_, i) => sig[i - p + 1] ?? null);
  }
  const locate = localClock(rules.timezone);
  const iso = (t: number) => new Date(t).toISOString();
  let lastHigh: number | null = null,
    lastLow: number | null = null,
    trend = 0,
    level = 0,
    expiry = 0;
  let day = "",
    priorH: number | null = null,
    priorL: number | null = null,
    dayH = 0,
    dayL = Infinity;
  let zone: Zone | undefined,
    touched = false,
    sessionKey = "",
    high = 0,
    low = Infinity;
  return bars.map((b, i) => {
    const prev = bars[i - 1],
      body = b.close - b.open;
    if (kind === "previousDayHigh" || kind === "previousDayLow" || kind === "sessionHigh" || kind === "sessionLow") {
      const local = locate(b.openTime);
      if (day !== local.date) {
        if (day) {
          priorH = dayH;
          priorL = dayL;
        }
        day = local.date;
        dayH = 0;
        dayL = Infinity;
      }
      dayH = Math.max(dayH, b.high);
      dayL = Math.min(dayL, b.low);
      if (kind === "previousDayHigh") return priorH;
      if (kind === "previousDayLow") return priorL;
      const session = rules.session;
      if (!session) throw new Error("Define session hours for a session high or low.");
      if (insideSession(local.clock, session.start, session.end)) {
        const key = String(Date.parse(day) - (session.start > session.end && local.clock < session.end ? 86400000 : 0));
        if (key !== sessionKey) {
          high = 0;
          low = Infinity;
          sessionKey = key;
        }
        high = Math.max(high, b.high);
        low = Math.min(low, b.low);
      }
      return sessionKey ? (kind === "sessionHigh" ? high : low) : null;
    }
    if (kind === "insideBar") return Number(!!prev && b.high < prev.high && b.low > prev.low);
    if (kind === "engulfing")
      return !prev
        ? 0
        : body > 0 && prev.close < prev.open && b.close >= prev.open && b.open <= prev.close
          ? 1
          : body < 0 && prev.close > prev.open && b.close <= prev.open && b.open >= prev.close
            ? -1
            : 0;
    if (kind === "pinBar") {
      const top = b.high - Math.max(b.open, b.close),
        bottom = Math.min(b.open, b.close) - b.low;
      return bottom >= p * Math.abs(body) && bottom > 2 * top
        ? 1
        : top >= p * Math.abs(body) && top > 2 * bottom
          ? -1
          : 0;
    }
    if (["swingHigh", "swingLow", "higherHigh", "higherLow", "lowerHigh", "lowerLow"].includes(kind)) {
      if (i < 2 * p) return null;
      const at = i - p,
        center = bars[at];
      let h = true,
        l = true;
      for (let j = i - 2 * p; j <= i; j++)
        if (j !== at) {
          h &&= bars[j].high < center.high;
          l &&= bars[j].low > center.low;
        }
      const dh = h && lastHigh !== null ? center.high - lastHigh : 0,
        dl = l && lastLow !== null ? center.low - lastLow : 0;
      if (h) lastHigh = center.high;
      if (l) lastLow = center.low;
      if (kind === "swingHigh") return lastHigh;
      if (kind === "swingLow") return lastLow;
      return Number(
        kind === "higherHigh" ? dh > 0 : kind === "higherLow" ? dl > 0 : kind === "lowerHigh" ? dh < 0 : dl < 0,
      );
    }
    const inclusive = ["upperBand", "lowerBand", "VWAP", "Stochastic"].includes(kind);
    const end = inclusive ? i + 1 : i;
    if (end < p) return null;
    let hi = -Infinity,
      lo = Infinity,
      sum = 0,
      volume = 0;
    for (let j = end - p; j < end; j++) {
      const c = bars[j];
      hi = Math.max(hi, c.high);
      lo = Math.min(lo, c.low);
      if (kind === "VWAP") {
        if (c.volume == null) throw new Error("VWAP needs historical volume.");
        sum += (c.volume * (c.high + c.low + c.close)) / 3;
        volume += c.volume;
      } else sum += c.close;
    }
    if (kind === "VWAP") return volume ? sum / volume : null;
    if (kind === "upperBand" || kind === "lowerBand") {
      let variance = 0;
      for (let j = end - p; j < end; j++) variance += (bars[j].close - sum / p) ** 2 / p;
      return sum / p + (kind === "upperBand" ? 2 : -2) * Math.sqrt(variance);
    }
    if (kind === "Stochastic") return hi === lo ? null : (100 * (b.close - lo)) / (hi - lo);
    const side = b.close > hi ? 1 : b.close < lo ? -1 : 0;
    if (kind === "resistance") return hi;
    if (kind === "support") return lo;
    if (kind === "premium") return Number(b.close > (hi + lo) / 2);
    if (kind === "discount") return Number(b.close < (hi + lo) / 2);
    if (kind === "equalHighs") return Number(Math.abs(b.high - hi) <= tick + 1e-10);
    if (kind === "equalLows") return Number(Math.abs(b.low - lo) <= tick + 1e-10);
    if (kind === "breakout") return side;
    if (kind === "sweep") return !side && b.low < lo && b.high <= hi ? 1 : !side && b.high > hi && b.low >= lo ? -1 : 0;
    if (kind === "BOS" || kind === "CHoCH") {
      const flip = !!trend && side === -trend;
      if (side) trend = side;
      return flip === (kind === "CHoCH") ? side : 0;
    }
    if (kind === "retest") {
      const hit =
        i <= expiry &&
        (trend === 1 ? b.low <= level && b.close > level : trend === -1 && b.high >= level && b.close < level);
      const signal = hit ? trend : 0;
      if (hit) trend = 0;
      if (side) {
        trend = side;
        level = side > 0 ? hi : lo;
        expiry = i + p;
      }
      return signal;
    }
    const gap = kind === "FVG";
    const time = iso(b.closeTime);
    if (
      zone &&
      (i > expiry ||
        (zone.side === 1
          ? gap
            ? b.low <= zone.low
            : b.close < zone.low
          : gap
            ? b.high >= zone.high
            : b.close > zone.high))
    ) {
      zone.invalidated = time;
      zone = undefined;
    }
    let mitigation = 0;
    if (zone && !touched && b.low <= zone.high && b.high >= zone.low) {
      mitigation = zone.side;
      touched = true;
    }
    const create = (side: number, at: number, low: number, high: number) => {
      if (zone) zone.invalidated = time;
      zone = { kind, side, formed: iso(bars[at].openTime), confirmed: time, invalidated: null, low, high };
      touched = false;
      expiry = i + p;
      zones?.push(zone);
    };
    if (gap) {
      if (b.low > bars[i - 2].high) create(1, i - 2, bars[i - 2].high, b.low);
      if (b.high < bars[i - 2].low) create(-1, i - 2, b.high, bars[i - 2].low);
    } else if (side) {
      for (let j = i - 1; j >= i - p; j--) {
        if ((bars[j].close - bars[j].open) * side < 0) {
          if (zone?.formed !== iso(bars[j].openTime)) create(side, j, bars[j].low, bars[j].high);
          break;
        }
      }
    }
    return kind === "mitigation" ? mitigation : (zone?.side ?? 0);
  });
}
