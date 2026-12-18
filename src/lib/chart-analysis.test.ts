import assert from "node:assert/strict";
import test from "node:test";
import { chartAnalysisSchema, emptyChartAnalysis, logicalToTime, timeToLogical, emaValues, rsiValues, macdValues, replayDrawings, replaceReplayDrawings, type ChartDrawing } from "./chart-analysis";
import { chartDrawingSchema, drawingPointCount, drawingToolSchema } from "./chart-analysis";

test("each drawing tool round-trips in a replay and requires its anchors", () => {
  const drawings = drawingToolSchema.options.map(type => {
    const points = Array.from({length:drawingPointCount(type)}, (_,i)=>({time:10000+300*i,price:100+i}));
    const drawing = chartDrawingSchema.parse({ id:type, type, points, color:"#2962ff", width:2, style:"solid", text:"★" });
    assert.equal(chartDrawingSchema.safeParse({...drawing,points:points.slice(1)}).success,false,type);
    return drawing;
  });
  const analysis = replaceReplayDrawings(emptyChartAnalysis(), drawings, "M15");
  assert.deepEqual(replayDrawings(chartAnalysisSchema.parse(JSON.parse(JSON.stringify(analysis)))),drawings);
  assert.equal(drawingPointCount("xabcd"),5);
  assert.equal(drawingPointCount("headShoulders"),7);
  assert.equal(drawingPointCount("short"),3);
  assert.equal(drawingPointCount("symbol"),1);
});

test("time anchors round-trip across session gaps and beyond the loaded history", () => {
  const times = [10000, 10300, 10600, 20000, 20300];
  for (const logical of [-12, -.5, 0, .25, 1.8, 2.5, 3, 4, 4.75, 18]) {
    assert.ok(Math.abs(timeToLogical(logicalToTime(logical, times, 300), times, 300) - logical) < 1e-10);
  }
  assert.equal(timeToLogical(20000, times, 300), 3);
  // Prepending history changes the logical index, never the saved timestamp.
  assert.equal(timeToLogical(20000, [9400, 9700, ...times], 300), 5);
});

test("validates server documents and rejects malformed or oversized drawings", () => {
  const analysis = emptyChartAnalysis();
  assert.equal(chartAnalysisSchema.safeParse(analysis).success, true);
  const drawing = { id: "line", type: "trend", points: [{ time: 10000, price: 3900 }, { time: 10300, price: 3890 }], color: "#2962ff", width: 2, style: "solid" };
  analysis.drawings.M15 = [drawing as typeof analysis.drawings.M15[number]];
  assert.equal(chartAnalysisSchema.safeParse(analysis).success, true);
  for (const invalid of [
    { ...drawing, points: [{ time: 10000, price: 1 }] },
    { ...drawing, type: "channel" },
    { ...drawing, points: [{ time: 1, price: NaN }, { time: 2, price: 3 }] },
    { ...drawing, color: "url(https://example.com)" },
    { ...drawing, text: "x".repeat(501) },
  ]) assert.equal(chartAnalysisSchema.safeParse({ ...analysis, drawings: { ...analysis.drawings, M15: [invalid] } }).success, false);
  assert.equal(chartAnalysisSchema.safeParse({ ...analysis, drawings: { ...analysis.drawings, M15: Array(201).fill(drawing) } }).success, false);
});

test("EMA uses an SMA seed and waits for enough history", () => {
  assert.deepEqual(emaValues([1, 2], 3), [null, null]);
  assert.deepEqual(emaValues([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
});

test("shares existing replay drawings and saves changes without duplicating anchors", () => {
  const analysis = emptyChartAnalysis();
  const line: ChartDrawing = { id: "hour", type: "horizontal", points: [{ time: 3600, price: 101 }], color: "#2962ff", width: 2, style: "solid" };
  const trend: ChartDrawing = { ...line, id: "minutes", type: "trend", points: [{ time: 3300, price: 100 }, { time: 3900, price: 102 }] };
  analysis.drawings.H1.push(line);
  analysis.drawings.M5.push(trend);
  assert.deepEqual(replayDrawings(analysis), [trend, line]);

  const edited = { ...line, color: "#ff0000" };
  const added = { ...line, id: "new" };
  const saved = replaceReplayDrawings(analysis, [edited, added], "M5");
  assert.deepEqual(saved.drawings.H1, [edited]);
  assert.deepEqual(saved.drawings.M5, [added]);
  assert.deepEqual(replayDrawings(chartAnalysisSchema.parse(saved)), [added, edited]);
  assert.deepEqual(replayDrawings(replaceReplayDrawings(saved, [], "H1")), []);
});

test("Wilder RSI handles flat, rising and falling markets", () => {
  assert.equal(rsiValues(Array(30).fill(5)).at(-1), 50);
  assert.equal(rsiValues(Array.from({ length: 30 }, (_, i) => i)).at(-1), 100);
  assert.equal(rsiValues(Array.from({ length: 30 }, (_, i) => 30 - i)).at(-1), 0);
  const closes = [44.34,44.09,44.15,43.61,44.33,44.83,45.1,45.42,45.84,46.08,45.89,46.03,45.61,46.28,46.28];
  assert.ok(Math.abs(rsiValues(closes)[14]! - 70.4641) < .001);
});

test("MACD waits for both EMA and signal warmup without inventing leading zeros", () => {
  const values = macdValues(Array(60).fill(100));
  assert.equal(values.macd[24], null);
  assert.equal(values.signal[32], null);
  assert.equal(values.histogram[32], null);
  assert.equal(values.macd[25], 0);
  assert.equal(values.signal[33], 0);
  assert.equal(values.histogram.at(-1), 0);
});
