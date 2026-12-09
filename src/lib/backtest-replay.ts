import type { Candle, MarketTimeframe } from "../server/market/market-data-service";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const INTERVAL_MINUTES: Record<MarketTimeframe, number> = {
  M5: 5, M15: 15, H1: 60, H4: 240, D1: 1440,
};
const CHART_LOOKAHEAD_BARS = 400;

export function replayCandleEnd(candle: Candle, timeframe: MarketTimeframe, next?: Candle) {
  const nominalEnd = Date.parse(candle.time) + INTERVAL_MINUTES[timeframe] * 60_000;
  return next ? Math.min(nominalEnd, Date.parse(next.time)) : nominalEnd;
}

export function replayChartWindow(anchor: number, end: number, timeframe: MarketTimeframe, historyDays: 0 | 7, replayCount: number) {
  const lookaheadEnd = anchor + CHART_LOOKAHEAD_BARS * INTERVAL_MINUTES[timeframe] * 60_000;
  return {
    end: Math.min(end, lookaheadEnd),
    refreshAfter: lookaheadEnd < end ? lookaheadEnd : null,
    limit: replayHistoryLimit(timeframe, historyDays) + replayCount + CHART_LOOKAHEAD_BARS + 1,
  };
}

export function visibleReplayChartCandles(
  chartCandles: Candle[], chartTimeframe: MarketTimeframe, replayCandles: Candle[], replayTimeframe: MarketTimeframe, clock: number,
) {
  const nextIndex = chartCandles.findIndex((candle, index) => replayCandleEnd(candle, chartTimeframe, chartCandles[index + 1]) > clock);
  if (nextIndex === -1) return chartCandles;
  const visible = chartCandles.slice(0, nextIndex);
  const next = chartCandles[nextIndex];
  const start = Date.parse(next.time);
  if (start >= clock || INTERVAL_MINUTES[chartTimeframe] <= INTERVAL_MINUTES[replayTimeframe]) return visible;

  // Build a forming candle only from replay bars that have already closed.
  const bars = replayCandles.filter((candle, index) => Date.parse(candle.time) >= start
    && replayCandleEnd(candle, replayTimeframe, replayCandles[index + 1]) <= clock);
  if (bars[0]?.time !== next.time) return visible;
  return [...visible, {
    time: next.time,
    open: bars[0].open,
    high: Math.max(...bars.map((candle) => candle.high)),
    low: Math.min(...bars.map((candle) => candle.low)),
    close: bars.at(-1)!.close,
    ...(bars.every((candle) => candle.volume !== undefined)
      ? { volume: bars.reduce((sum, candle) => sum + (candle.volume ?? 0), 0) }
      : {}),
  }];
}

export function replayHistoryLimit(timeframe: MarketTimeframe, historyDays: 0 | 7) {
  // Zero preserves the original 200-bar context for saved sessions.
  return historyDays === 0 ? 200 : Math.ceil(7 * 24 * 60 / INTERVAL_MINUTES[timeframe]) + 1;
}

export function buildReplayWindow(candles: Candle[], replayCount: number, historyDays: 0 | 7) {
  if (!candles.length) return { candles: [], replayStartIndex: 0 };
  const warmupCount = candles.length > replayCount
    ? candles.length - replayCount
    : Math.min(80, candles.length - 1);
  if (historyDays === 0 || warmupCount === 0) {
    return { candles, replayStartIndex: warmupCount };
  }

  const cutoff = Date.parse(candles[warmupCount - 1].time) - WEEK_MS;
  const firstIndex = candles.findIndex((candle) => Date.parse(candle.time) >= cutoff);
  return {
    candles: candles.slice(firstIndex),
    replayStartIndex: warmupCount - firstIndex,
  };
}

export function replayFetchLimit(timeframe: MarketTimeframe, historyDays: 0 | 7, replayCount: number) {
  return replayCount + Math.max(replayCount, replayHistoryLimit(timeframe, historyDays));
}

export function buildReplayWithChartHistory(
  candles: Candle[], timeframe: MarketTimeframe, replayCount: number, historyDays: 0 | 7, imported = false,
) {
  // Preserve the original playback window so saved position indices keep referring to the same candles.
  const playback = candles.slice(-(replayCount + replayHistoryLimit(timeframe, historyDays)));
  const count = imported && playback.length <= replayCount
    ? playback.length - Math.min(80, Math.floor(playback.length / 4))
    : replayCount;
  const result = buildReplayWindow(playback, count, historyDays);
  const first = candles.length - result.candles.length;
  const extra = Math.max(0, replayCount - result.replayStartIndex);
  return { ...result, chartHistory: candles.slice(Math.max(0, first - extra), first) };
}
