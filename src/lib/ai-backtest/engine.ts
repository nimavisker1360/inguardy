import { featureValues, definitions, type Feature, type Zone } from "./features";
import { statistics } from "./statistics";
import { emaValues, rsiValues } from "@/lib/chart-analysis";
import { historicalFrameMs } from "@/lib/historical-csv";
import type { Candle } from "@/server/market/market-data-service";
import { insideSession, localClock } from "./calendar";
import type { Expression, Instrument, Operand, Rules } from "./rules";

type HistoryBar = Candle & { openTime: number; closeTime: number };
type Indicator = Rules["indicators"][number];
type Series = (number | null)[];
type Side = "long" | "short";
type Decision = { time: string; side: Side; groups: number[]; values: Record<string, number | null> };
type Position = {
  entrySpread: number;
  margin: number | null;
  swap: number;
  entryBar: string;
  entry: number;
  referenceEntry: number;
  stop: number;
  target: number | null;
  lots: number;
  risk: number;
  signal: Decision;
};
type ExitReason = "stop" | "target" | "exitRule" | "sessionEnd" | "periodEnd";
export type Trade = Position & {
  ambiguous: boolean;
  resolved: boolean;
  holdingMinutes: number;
  exitBar: string;
  exitTime: string;
  exitPrecision: "open" | "close" | "withinBar";
  exit: number;
  reason: ExitReason;
  exitSignal: Decision | null;
  gross: number;
  net: number;
  commission: number;
  spreadCost: number;
  slippageAndRounding: number;
  r: number;
};

export function requiredSeedBars({ kind, period }: Indicator) {
  if (kind === "MACDSignal") return period * 3 + 29;
  return (
    ([
      "EMA",
      "RSI",
      "ATR",
      "ADX",
      "MACD",
      "swingHigh",
      "swingLow",
      "higherHigh",
      "higherLow",
      "lowerHigh",
      "lowerLow",
    ].includes(kind)
      ? period * 3
      : period) + 2
  );
}

function indicatorValues(
  bars: HistoryBar[],
  { kind, period }: Indicator,
  rules: Rules,
  tick: number,
  zones?: Zone[],
): Series {
  if (kind in definitions) return featureValues(bars, kind as Feature, period, rules, tick, zones);
  const closes = bars.map((bar) => bar.close);
  if (kind === "EMA") return emaValues(closes, period);
  if (kind === "RSI") return rsiValues(closes, period);
  let total = 0;
  return bars.map((bar, index) => {
    if (kind === "priorHigh" || kind === "priorLow") {
      if (index < period) return null;
      const window = bars.slice(index - period, index);
      return kind === "priorHigh"
        ? Math.max(...window.map((item) => item.high))
        : Math.min(...window.map((item) => item.low));
    }
    if (kind === "SMA") {
      total += bar.close - (closes[index - period] ?? 0);
      return index >= period - 1 ? total / period : null;
    }
    const previous = closes[index - 1] ?? bar.close;
    const range = Math.max(bar.high - bar.low, Math.abs(bar.high - previous), Math.abs(bar.low - previous));
    total = index < period ? total + range / period : (total * (period - 1) + range) / period;
    return index >= period - 1 ? total : null;
  });
}

function completeBuckets(bars: HistoryBar[], base: number, span: number) {
  const buckets: HistoryBar[] = [];
  let current: HistoryBar | undefined;
  let count = 0;
  for (const bar of bars) {
    const shift = span === 604800000 ? 345600000 : 0;
    const opening = Math.floor((bar.openTime - shift) / span) * span + shift;
    if (current?.openTime !== opening) {
      current = { ...bar, volume: 0, openTime: opening, closeTime: opening + span };
      count = 0;
    }
    current.volume = current.volume === undefined || bar.volume === undefined ? undefined : current.volume + bar.volume;
    current.high = Math.max(current.high, bar.high);
    current.low = Math.min(current.low, bar.low);
    current.close = bar.close;
    count++;
    if (count === span / base && bar.closeTime === current.closeTime) buckets.push(current);
  }
  return buckets;
}

export function buildIndicatorSeries(
  bars: HistoryBar[],
  rules: Rules,
  start: number,
  tick = rules.instrument?.tickSize ?? 0,
  zones?: Zone[],
) {
  const base = historicalFrameMs[rules.timeframe];
  const buckets = new Map<number, HistoryBar[]>([[base, bars]]);
  return new Map(
    rules.indicators.map((indicator) => {
      const span = historicalFrameMs[indicator.timeframe ?? rules.timeframe];
      const source = buckets.get(span) ?? completeBuckets(bars, base, span);
      buckets.set(span, source);
      if (source.filter((bar) => bar.closeTime <= start).length < requiredSeedBars(indicator)) {
        throw new Error(
          `Insufficient warm-up for ${indicator.id} (${indicator.timeframe ?? rules.timeframe}). Include more history before the test.`,
        );
      }
      const values = indicatorValues(source, indicator, rules, tick, zones);
      let cursor = -1;
      return [
        indicator.id,
        bars.map((bar) => {
          while (source[cursor + 1]?.closeTime <= bar.closeTime) cursor++;
          return values[cursor] ?? null;
        }),
      ] as const;
    }),
  );
}

function match(expression: Expression, index: number, get: (operand: Operand, index: number) => number | null) {
  return expression.flatMap((group, number) =>
    group.every(({ left, right, operator }) => {
      const a = get(left, index),
        b = get(right, index);
      if (a === null || b === null) return false;
      if (operator === "greaterThan") return a > b;
      if (operator === "lessThan") return a < b;
      const prevA = get(left, index - 1),
        prevB = get(right, index - 1);
      if (prevA === null || prevB === null) return false;
      return operator === "crossesAbove" ? a > b && prevA <= prevB : a < b && prevA >= prevB;
    })
      ? [number + 1]
      : [],
  );
}

function distance(
  level: Rules["stopLoss"] | NonNullable<Rules["takeProfit"]>,
  instrument: Instrument,
  price: number,
  signal: Decision,
  risk: number,
) {
  switch (level.unit) {
    case "price":
      return level.value;
    case "percent":
      return (price * level.value) / 100;
    case "pip":
      return level.value * (instrument.pipSize ?? NaN);
    case "point":
      return level.value * (instrument.pointSize ?? NaN);
    case "tick":
      return level.value * instrument.tickSize;
    case "atr":
      return level.value * (signal.values[level.indicator] ?? NaN);
    case "R":
      return level.value * risk;
  }
}

export function runBacktest(
  candles: Candle[],
  rules: Rules & { spreadShock?: number },
  instrument: Instrument,
  conversion: number,
  start: number,
  end: number,
  minutes: Record<string, Candle[]> = {},
) {
  const span = historicalFrameMs[rules.timeframe];
  const bars = candles.map((bar) => ({
    ...bar,
    openTime: Date.parse(bar.time),
    closeTime: bar.closeAt ? Date.parse(bar.closeAt) : Date.parse(bar.time) + span,
  }));
  const first = bars.findIndex((bar) => bar.openTime >= start);
  const last = bars.findLastIndex((bar) => bar.closeTime <= end);
  if (first < 0 || last - first < 1) throw new Error("At least two complete candles are needed in the test period.");
  const zones: Zone[] = [];
  const indicators = buildIndicatorSeries(bars, rules, start, instrument.tickSize, zones);
  const locate = localClock(rules.timezone);
  const inside = (clock: string) => !rules.session || insideSession(clock, rules.session.start, rules.session.end);
  const tradeValue = instrument.contractSize * conversion;
  const tick = instrument.tickSize;
  const snap = (price: number, up: boolean) =>
    (up ? Math.ceil(price / tick - 1e-8) : Math.floor(price / tick + 1e-8)) * tick;
  // Use the previous closed spread as a causal proxy, never the current bar's final spread.
  function spreadAt(index: number) {
    if (rules.spreadMode !== "historical") return rules.spread * tick;
    const points = bars[index - 1]?.spreadPoints;
    if (points === undefined || !instrument.pointSize)
      throw new Error("Historical spread or point size missing. Supply a fixed estimate.");
    return points * instrument.pointSize + (rules.spreadShock ?? 0) * tick;
  }
  let spread = 0;
  const adjustment = (buy: boolean) =>
    rules.priceBasis === "mid" ? (buy ? spread / 2 : -spread / 2) : buy ? spread : 0;
  const execute = (quote: number, buy: boolean) => snap(quote + (buy ? 1 : -1) * rules.slippage * tick, buy);
  const fill = (reference: number, buy: boolean) => execute(reference + adjustment(buy), buy);
  const swapClock = rules.swap && localClock(rules.swap.timezone);
  const get = (operand: Operand, index: number) => {
    if (operand.type === "close") return bars[index]?.close ?? null;
    return operand.type === "value" ? operand.value : (indicators.get(operand.id)?.[index] ?? null);
  };
  const decision = (side: Side, index: number, groups: number[]): Decision => ({
    side,
    time: new Date(bars[index].closeTime).toISOString(),
    groups,
    values: Object.fromEntries([
      ["close", bars[index].close],
      ...[...indicators].map(([id, series]) => [id, series[index]]),
    ]),
  });
  const trades: Trade[] = [];
  const skipped: { time: string; reason: string; signals: Decision[] }[] = [];
  const entries = new Map<string, number>();
  const equity = [
    { time: new Date(start).toISOString(), value: rules.initialCapital, balance: rules.initialCapital, drawdown: 0 },
  ];
  let balance = rules.initialCapital,
    peak = balance,
    maxDrawdown = 0,
    maxDrawdownPercent = 0,
    ambiguous = 0;
  let open: Position | null = null;
  let pending: Decision | null = null;
  let pendingExit: Decision | null = null;

  function close(
    position: Position,
    bar: HistoryBar,
    price: number,
    reason: ExitReason,
    exitSignal: Decision | null,
    exitPrecision: Trade["exitPrecision"],
    trigger = false,
    uncertain = false,
    resolved = false,
    time = bar.time,
  ) {
    const long = position.signal.side === "long";
    const reference = trigger ? price - adjustment(!long) : price;
    const exit = trigger ? execute(price, !long) : fill(price, !long);
    const delta = (long ? 1 : -1) * tradeValue * position.lots;
    const gross = (reference - position.referenceEntry) * delta;
    const afterFills = (exit - position.entry) * delta;
    const commission = rules.commission * 2 * position.lots;
    const spreadCost =
      (rules.priceBasis === "mid" ? (position.entrySpread + spread) / 2 : long ? position.entrySpread : spread) *
      tradeValue *
      position.lots;
    const net = Number((afterFills - commission + position.swap).toFixed(10));
    const exitTime = exitPrecision === "close" ? new Date(bar.closeTime).toISOString() : time;
    trades.push({
      ...position,
      exitBar: bar.time,
      exitTime,
      exitPrecision,
      ambiguous: uncertain,
      resolved,
      holdingMinutes: (Date.parse(exitTime) - Date.parse(position.entryBar)) / 60000,
      exit,
      reason,
      exitSignal,
      gross,
      net,
      commission,
      spreadCost,
      slippageAndRounding: Math.max(0, gross - afterFills - spreadCost),
      r: net / position.risk,
    });
    balance += net;
    open = null;
    pendingExit = null;
  }

  for (let i = first; i <= last; i++) {
    const bar = bars[i];
    if (open || pending) spread = spreadAt(i);
    const local = locate(bar.openTime);
    if (open && rules.swap && swapClock) {
      const prev = bars[i - 1].openTime;
      const before = swapClock(prev),
        now = swapClock(bar.openTime);
      const cutoff = rules.swap.rollover;
      const firstDate = Date.parse(before.date) + (before.clock >= cutoff ? 86400000 : 0);
      const lastDate = Date.parse(now.date) - (now.clock < cutoff ? 86400000 : 0);
      for (let d = firstDate; d <= lastDate; d += 86400000) {
        const day = new Date(d).getUTCDay();
        if (day > 0 && day < 6)
          open.swap += open.lots * rules.swap[open.signal.side] * (day === rules.swap.tripleDay ? 3 : 1);
      }
    }
    const sessionEnds =
      rules.session?.closeAtEnd && inside(locate(bar.closeTime - 1).clock) && !inside(locate(bar.closeTime).clock);
    // A gap may hide the session boundary. Close at the first observable price.
    if (
      open &&
      rules.session?.closeAtEnd &&
      (!inside(local.clock) || (i > first && bar.openTime > bars[i - 1].closeTime))
    ) {
      close(open, bar, bar.open, "sessionEnd", null, "open");
    }
    if (open && pendingExit) close(open, bar, bar.open, "exitRule", pendingExit, "open");
    if (pending) {
      const signal: Decision = pending;
      const buy = signal.side === "long";
      const entry = fill(bar.open, buy);
      const width = distance(rules.stopLoss, instrument, entry, signal, 0);
      const stop = snap(entry + (buy ? -width : width), !buy);
      const reward = rules.takeProfit
        ? distance(rules.takeProfit, instrument, entry, signal, Math.abs(entry - stop))
        : 0;
      const target = rules.takeProfit ? snap(entry + (buy ? reward : -reward), buy) : null;
      const unitRisk = Math.abs(entry - execute(stop, !buy)) * tradeValue + rules.commission * 2;
      // New positions are only opened flat, so balance and marked equity agree at sizing time.
      const desired =
        rules.positionSizing.type === "fixedLots"
          ? rules.positionSizing.value
          : (balance * rules.positionSizing.value) / 100 / unitRisk;
      const lots = Number(
        (
          Math.floor(Math.min(desired, instrument.volumeMax) / instrument.volumeStep + 1e-9) * instrument.volumeStep
        ).toPrecision(12),
      );
      let reason: string | null = null;
      if (open) reason = "positionAlreadyOpen";
      else if (!inside(local.clock)) reason = "outsideSession";
      else if ((entries.get(local.date) ?? 0) >= rules.maxTradesPerDay) reason = "dailyLimit";
      else if (
        !Number.isFinite(unitRisk) ||
        unitRisk <= 0 ||
        !(entry > 0 && stop > 0 && width > 0 && (target === null || (target > 0 && reward > 0)))
      )
        reason = "invalidLevels";
      else if (balance <= 0) reason = "capitalDepleted";
      else if (rules.positionSizing.type === "fixedLots" && Math.abs(lots - desired) > instrument.volumeStep * 1e-7)
        reason = "invalidFixedLot";
      else if (!(lots >= instrument.volumeMin)) reason = "belowMinimumLot";
      const margin = rules.marginPerLot ? lots * rules.marginPerLot : null;
      if (!reason && margin && margin + lots * rules.commission > balance) reason = "insufficientMargin";
      if (reason) skipped.push({ time: bar.time, reason, signals: [signal] });
      else {
        open = {
          entrySpread: spread,
          margin,
          swap: 0,
          entryBar: bar.time,
          entry,
          referenceEntry: bar.open,
          stop,
          target,
          lots,
          risk: unitRisk * lots,
          signal,
        };
        entries.set(local.date, (entries.get(local.date) ?? 0) + 1);
      }
      pending = null;
    }

    if (open) {
      const { stop, target, signal } = open;
      const buy = signal.side === "long";
      const offset = adjustment(!buy);
      const touches = (b: Candle) => ({
        stop: buy ? b.low + offset <= stop : b.high + offset >= stop,
        target: target !== null && (buy ? b.high + offset >= target : b.low + offset <= target),
      });
      const pastStop = buy ? bar.open + offset <= stop : bar.open + offset >= stop;
      const pastTarget = target !== null && (buy ? bar.open + offset >= target : bar.open + offset <= target);
      const hits = touches(bar);
      if (pastStop) close(open, bar, bar.open, "stop", null, "open");
      else if (pastTarget) close(open, bar, target!, "target", null, "open", true);
      else if (hits.stop || hits.target) {
        let at = bar.time,
          stopped = hits.stop,
          uncertain = hits.stop && hits.target;
        const lower = minutes[bar.time];
        const resolved =
          uncertain &&
          lower &&
          lower.length === span / 60000 &&
          lower.every((m, n) => Date.parse(m.time) === bar.openTime + n * 60000) &&
          lower[0].open === bar.open &&
          lower.at(-1)?.close === bar.close &&
          Math.max(...lower.map((m) => m.high)) === bar.high &&
          Math.min(...lower.map((m) => m.low)) === bar.low;
        let gap: number | undefined;
        if (resolved) {
          for (const m of lower) {
            const hit = touches(m);
            if (!hit.stop && !hit.target) continue;
            at = m.time;
            const beyondStop = buy ? m.open + offset <= stop : m.open + offset >= stop;
            const beyondTarget = buy ? m.open + offset >= target! : m.open + offset <= target!;
            if (beyondStop) gap = m.open + offset;
            stopped = hit.stop && !beyondTarget;
            uncertain = hit.stop && hit.target && !beyondStop && !beyondTarget;
            break;
          }
        }
        if (uncertain) ambiguous++;
        close(
          open,
          bar,
          gap ?? (stopped ? stop : target!),
          stopped ? "stop" : "target",
          null,
          "withinBar",
          true,
          uncertain,
          !!resolved && !uncertain,
          at,
        );
      } else if (sessionEnds) close(open, bar, bar.close, "sessionEnd", null, "close");
      else if (i === last) close(open, bar, bar.close, "periodEnd", null, "close");
    }

    if (open) {
      const groups = match(rules.exitRules[open.signal.side], i, get);
      if (groups.length) pendingExit = decision(open.signal.side, i, groups);
    }
    const long = match(rules.longEntry, i, get),
      short = match(rules.shortEntry, i, get);
    if (long.length && short.length)
      skipped.push({
        time: bar.time,
        reason: "conflictingSignals",
        signals: [decision("long", i, long), decision("short", i, short)],
      });
    else if (long.length || short.length) {
      const signal = long.length ? decision("long", i, long) : decision("short", i, short);
      const reason =
        i === last
          ? "endOfTest"
          : open && !pendingExit
            ? "positionAlreadyOpen"
            : open && !rules.allowSameOpenReentry
              ? "sameOpenReentryDisabled"
              : null;
      if (reason) skipped.push({ time: bar.time, reason, signals: [signal] });
      else pending = signal;
    }
    const mark = open
      ? (fill(bar.close, open.signal.side === "short") - open.entry) *
          tradeValue *
          open.lots *
          (open.signal.side === "long" ? 1 : -1) -
        rules.commission * 2 * open.lots +
        open.swap
      : 0;
    const value = balance + mark;
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, peak - value);
    maxDrawdownPercent = Math.max(maxDrawdownPercent, ((peak - value) / peak) * 100);
    equity.push({ time: new Date(bar.closeTime).toISOString(), value, balance, drawdown: peak - value });
  }

  const wins = trades.filter((trade) => trade.net > 0),
    losses = trades.filter((trade) => trade.net < 0);
  const totalWins = wins.reduce((sum, trade) => sum + trade.net, 0);
  const totalLosses = losses.reduce((sum, trade) => sum + trade.net, 0);
  const monthly = new Map<string, { month: string; trades: number; net: number }>();
  for (const trade of trades) {
    const month = trade.exitTime.slice(0, 7);
    const item = monthly.get(month) ?? { month, trades: 0, net: 0 };
    item.trades++;
    item.net += trade.net;
    monthly.set(month, item);
  }
  const net = balance - rules.initialCapital;
  const count = trades.length;
  const stats = statistics(trades, equity, maxDrawdown, !!rules.swap);
  return {
    charts: stats.charts,
    metrics: {
      ...stats.metrics,
      net,
      count,
      winRate: count ? (wins.length / count) * 100 : null,
      profitFactor: losses.length ? totalWins / -totalLosses : null,
      expectancy: count ? net / count : null,
      maxDrawdown,
      maxDrawdownPercent,
      averageWin: wins.length ? totalWins / wins.length : null,
      averageLoss: losses.length ? totalLosses / losses.length : null,
    },
    zones,
    equity,
    monthly: [...monthly.values()],
    trades,
    ambiguous,
    skipped,
  };
}

export type BacktestReport = ReturnType<typeof runBacktest>;
