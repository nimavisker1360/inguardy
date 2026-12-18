import assert from "node:assert/strict";
import test from "node:test";
import { buildReplayWithChartHistory, buildReplayWindow, loadReplayBatches, replayCandleEnd, replayChartWindow, replayFetchLimit, replayHistoryLimit, visibleReplayChartCandles } from "./backtest-replay";

function candles(count: number, intervalMinutes: number) {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(Date.UTC(2026, 9, 1) + index * intervalMinutes * 60_000).toISOString(),
    open: 100, high: 102, low: 99, close: 101,
  }));
}

test("requests enough context for seven calendar days for each timeframe", () => {
  assert.equal(replayHistoryLimit("M5", 7), 2017);
  assert.equal(replayHistoryLimit("M15", 7), 673);
  assert.equal(replayHistoryLimit("H1", 7), 169);
  assert.equal(replayHistoryLimit("H4", 7), 43);
  assert.equal(replayHistoryLimit("D1", 7), 8);
  assert.equal(replayHistoryLimit("D1", 0), 200);
});

test("caps past context at one week while keeping all future replay candles hidden", () => {
  const input = candles(1500, 15);
  const result = buildReplayWindow(input, 500, 7);
  assert.equal(result.replayStartIndex, 673);
  assert.equal(result.candles.length - result.replayStartIndex, 500);
  assert.deepEqual(result.candles.slice(result.replayStartIndex), input.slice(-500));
  assert.equal(
    Date.parse(result.candles[result.replayStartIndex - 1].time) - Date.parse(result.candles[0].time),
    7 * 86400_000
  );
});

test("counts calendar days across a weekend gap", () => {
  const input = candles(1500, 60).filter((candle) => ![0, 6].includes(new Date(candle.time).getUTCDay()));
  const result = buildReplayWindow(input, 120, 7);
  assert.equal(result.replayStartIndex, 121);
  assert.equal(result.candles.length - result.replayStartIndex, 120);
});

test("adds 1000 previous chart candles without moving the saved replay cursor or exposing later candles", () => {
  const input = candles(3000, 15).filter(candle => ![0, 6].includes(new Date(candle.time).getUTCDay())).slice(-2000);
  const oldWindow = buildReplayWindow(input.slice(-1673), 1000, 7);
  const { chartHistory, ...replay } = buildReplayWithChartHistory(input, "M15", 1000, 7);
  assert.equal(replayFetchLimit("M15", 7, 1000), 2000);
  assert.deepEqual(replay, oldWindow);
  assert.equal(chartHistory.length + replay.replayStartIndex, 1000);
  assert.deepEqual([...chartHistory, ...replay.candles.slice(0, replay.replayStartIndex)], input.slice(0, 1000));
  assert.deepEqual(replay.candles.slice(replay.replayStartIndex), input.slice(-1000));
});

test("extends the chart for legacy sessions and uses only history present in an imported file", () => {
  const input = candles(1800, 15);
  const legacy = buildReplayWithChartHistory(input, "M15", 1000, 0);
  assert.equal(legacy.replayStartIndex, 200);
  assert.equal(legacy.chartHistory.length, 600);
  assert.deepEqual(legacy.candles, input.slice(-1200));
  const shortImport = buildReplayWithChartHistory(input.slice(0, 400), "M15", 1000, 7, true);
  assert.equal(shortImport.replayStartIndex, 80);
  assert.equal(shortImport.candles.length - shortImport.replayStartIndex, 320);
  assert.equal(shortImport.chartHistory.length, 0);
});

test("long M15 replays show months of history and keep playback candles hidden", () => {
  for (const size of [2000, 5000, 10000]) {
    const input = candles(replayFetchLimit("M15", 7, size), 15);
    const result = buildReplayWithChartHistory(input, "M15", size, 7);
    assert.deepEqual([...result.chartHistory, ...result.candles.slice(0, result.replayStartIndex)], input.slice(0, size));
    assert.deepEqual(result.candles.slice(result.replayStartIndex), input.slice(-size));
  }
});

test("a short daily archive still has both past history and hidden playback", () => {
  const input = candles(1786, 1440);
  const result = buildReplayWithChartHistory(input, "D1", 10000, 7, true);
  assert.equal(result.chartHistory.length + result.replayStartIndex, 893);
  assert.deepEqual(result.candles.slice(result.replayStartIndex), input.slice(893));
});

test("broker pages respect the MT5 limit and have no overlaps across market closures", async () => {
  const input = candles(30000, 15).filter(row => ![0, 6].includes(new Date(row.time).getUTCDay()));
  const end = new Date(replayCandleEnd(input.at(-1)!, "M15"));
  const sizes: number[] = [];
  const result = await loadReplayBatches(end, 20000, async (cutoff, size) => {
    sizes.push(size);
    return input.filter(row => Date.parse(row.time) < cutoff.getTime()).slice(-size);
  });
  assert.deepEqual(sizes, [4000, 4000, 4000, 4000, 4000]);
  assert.deepEqual(result, input.slice(-20000));
  assert.deepEqual(await loadReplayBatches(end, 20000, async () => input.slice(-150)), input.slice(-150));
});

test("keeps legacy session indices and handles limited data", () => {
  const input = candles(700, 15);
  assert.deepEqual(buildReplayWindow(input, 500, 0), { candles: input, replayStartIndex: 200 });
  const short = buildReplayWindow(candles(40, 1440), 500, 7);
  assert.equal(short.replayStartIndex, 8);
  assert.equal(short.candles.length - short.replayStartIndex, 1);
  assert.deepEqual(buildReplayWindow([], 500, 7), { candles: [], replayStartIndex: 0 });
});

test("anchors the display request to the replay clock regardless of the session end date", () => {
  const anchor = Date.UTC(2026, 9, 1);
  const end = Date.UTC(2026, 10, 1);
  const view = replayChartWindow(anchor, end, "M5", 7, 500);
  assert.equal(view.end, anchor + 400 * 5 * 60_000);
  assert.equal(view.refreshAfter, view.end);
  assert.ok(view.limit > 2017 + 400);
  assert.deepEqual(replayChartWindow(end, end, "H1", 7, 500), { end, refreshAfter: null, limit: 1070 });
});

test("shows only closed five-minute candles at the hourly replay clock", () => {
  const hours = candles(3, 60);
  const minutes = candles(36, 5);
  const clock = replayCandleEnd(hours[0], "H1", hours[1]);
  assert.deepEqual(visibleReplayChartCandles(minutes, "M5", hours.slice(0, 1), "H1", clock), minutes.slice(0, 12));
});

test("builds a forming hourly candle from revealed five-minute prices only", () => {
  const hours = candles(3, 60).map((candle) => ({ ...candle, high: 1000, low: 1, close: 999, volume: 9999 }));
  const minutes = candles(14, 5).map((candle, index) => ({ ...candle, close: index, volume: 1 }));
  const clock = replayCandleEnd(minutes[13], "M5");
  assert.deepEqual(visibleReplayChartCandles(hours, "H1", minutes, "M5", clock), [
    hours[0], { time: hours[1].time, open: 100, high: 102, low: 99, close: 13, volume: 2 },
  ]);
  assert.deepEqual(visibleReplayChartCandles(hours, "H1", minutes.slice(13), "M5", clock), [hours[0]]);
});
