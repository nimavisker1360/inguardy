import { z } from "zod";

export const CHART_TIMEFRAMES = ["M5", "M15", "H1", "H4", "D1"] as const;
export type ChartTimeframe = (typeof CHART_TIMEFRAMES)[number];
export const DRAWINGS_PER_TIMEFRAME = 200;
export const drawingToolSchema = z.enum([
  "trend", "ray", "extended", "horizontal", "horizontalRay", "vertical", "cross", "channel",
  "fib", "fibExtension", "fibTime", "xabcd", "abcd", "headShoulders", "impulse", "correction",
  "long", "short", "priceRange", "dateRange", "ruler", "brush", "marker", "arrow",
  "rectangle", "ellipse", "triangle", "text", "callout", "priceLabel", "symbol",
]);
export type DrawingTool = z.infer<typeof drawingToolSchema>;
export const PATTERN_LABELS: Partial<Record<DrawingTool, string[]>> = {
  xabcd: ["X", "A", "B", "C", "D"], abcd: ["A", "B", "C", "D"],
  headShoulders: ["", "LS", "", "H", "", "RS", ""],
  impulse: ["0", "1", "2", "3", "4", "5"], correction: ["0", "A", "B", "C"],
};
export function drawingPointCount(type: DrawingTool) {
  if (["horizontal", "horizontalRay", "vertical", "cross", "text", "priceLabel", "symbol"].includes(type)) return 1;
  if (["channel", "fibExtension", "triangle", "long", "short"].includes(type)) return 3;
  return PATTERN_LABELS[type]?.length ?? 2;
}
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const anchor = z.object({ time: z.number().finite().min(0).max(1e11), price: z.number().finite().min(-1e12).max(1e12) });
export type ChartAnchor = z.infer<typeof anchor>;
export const chartDrawingSchema = z.object({
  id: z.string().min(1).max(100),
  type: drawingToolSchema,
  points: z.array(anchor).min(1).max(1500),
  color,
  width: z.number().int().min(1).max(4),
  style: z.enum(["solid", "dashed", "dotted"]),
  text: z.string().max(500).optional(),
}).superRefine((drawing, ctx) => {
  const required = drawingPointCount(drawing.type);
  if (drawing.points.length < required) ctx.addIssue({ code: "custom", message: "Drawing needs more anchor points", path: ["points"] });
});
export type ChartDrawing = z.infer<typeof chartDrawingSchema>;
export const chartSettingsSchema = z.object({
  emaPeriods: z.array(z.number().int().min(2).max(500)).max(6),
  rsi: z.boolean(), macd: z.boolean(), volume: z.boolean(), grid: z.boolean(),
  upColor: color, downColor: color, background: color,
  chartType: z.enum(["candles", "line"]),
});
export type ChartSettings = z.infer<typeof chartSettingsSchema>;
const drawingBucket = z.array(chartDrawingSchema).max(DRAWINGS_PER_TIMEFRAME);
export const chartAnalysisSchema = z.object({
  version: z.literal(1),
  drawings: z.object({
    M5: drawingBucket, M15: drawingBucket, H1: drawingBucket, H4: drawingBucket, D1: drawingBucket,
  }),
  settings: chartSettingsSchema,
});
export type ChartAnalysis = z.infer<typeof chartAnalysisSchema>;
export function emptyChartAnalysis(): ChartAnalysis {
  return {
    version: 1, drawings: { M5: [], M15: [], H1: [], H4: [], D1: [] },
    settings: { emaPeriods: [20, 50, 100, 200], rsi: false, macd: false, volume: false, grid: false, upColor: "#2962ff", downColor: "#161a25", background: "#fffef5", chartType: "candles" },
  };
}

export function replayDrawings(analysis: ChartAnalysis): ChartDrawing[] {
  const byId = new Map<string, ChartDrawing>();
  for (const timeframe of CHART_TIMEFRAMES) {
    for (const drawing of analysis.drawings[timeframe]) byId.set(drawing.id, drawing);
  }
  return Array.from(byId.values());
}

export function replaceReplayDrawings(analysis: ChartAnalysis, next: ChartDrawing[], timeframe: ChartTimeframe): ChartAnalysis {
  // Keep existing drawing origins so saved documents remain compatible with the chart format.
  const remaining = new Map(next.map((drawing) => [drawing.id, drawing]));
  const drawings = emptyChartAnalysis().drawings;
  for (const bucket of CHART_TIMEFRAMES) {
    for (const previous of analysis.drawings[bucket]) {
      const updated = remaining.get(previous.id);
      if (!updated) continue;
      drawings[bucket].push(updated);
      remaining.delete(previous.id);
    }
  }
  const added = Array.from(remaining.values());
  for (const bucket of [timeframe, ...CHART_TIMEFRAMES.filter((item) => item !== timeframe)]) {
    drawings[bucket].push(...added.splice(0, DRAWINGS_PER_TIMEFRAME - drawings[bucket].length));
  }
  return { ...analysis, drawings };
}

// Interpolate between actual bars, including session gaps. Extrapolate beyond the
// loaded history so drawings in the right margin have stable time anchors too.
export function logicalToTime(logical: number, times: number[], interval: number): number {
  if (!times.length) return 0;
  if (logical <= 0) return times[0] + logical * interval;
  const last = times.length - 1;
  if (logical >= last) return times[last] + (logical - last) * interval;
  const index = Math.floor(logical);
  return times[index] + (times[index + 1] - times[index]) * (logical - index);
}
export function timeToLogical(time: number, times: number[], interval: number): number {
  if (!times.length) return 0;
  if (time <= times[0]) return (time - times[0]) / interval;
  const last = times.length - 1;
  if (time >= times[last]) return last + (time - times[last]) / interval;
  let low = 0, high = last;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (times[mid] <= time) low = mid; else high = mid;
  }
  return low + (time - times[low]) / (times[high] - times[low]);
}

export function rsiValues(closes: number[], period = 14): Array<number | null> {
  const result: Array<number | null> = closes.map(() => null);
  if (closes.length <= period) return result;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    gain += Math.max(change, 0) / period; loss += Math.max(-change, 0) / period;
  }
  const value = () => loss === 0 ? gain === 0 ? 50 : 100 : 100 - 100 / (1 + gain / loss);
  result[period] = value();
  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(change, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-change, 0)) / period;
    result[i] = value();
  }
  return result;
}
export function emaValues(values: number[], period: number): Array<number | null> {
  const output: Array<number | null> = values.map(() => null);
  if (values.length < period) return output;
  let previous = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  output[period - 1] = previous;
  for (let i = period; i < values.length; i++) {
    previous += (values[i] - previous) * 2 / (period + 1);
    output[i] = previous;
  }
  return output;
}
export function macdValues(closes: number[]) {
  const fast = emaValues(closes, 12), slow = emaValues(closes, 26);
  const macd = closes.map((_, i) => fast[i] === null || slow[i] === null ? null : fast[i]! - slow[i]!);
  const start = 25;
  const signalTail = emaValues(macd.slice(start).filter((value): value is number => value !== null), 9);
  const signal = macd.map((_, i) => i < start ? null : signalTail[i - start] ?? null);
  return { macd, signal, histogram: macd.map((value, i) => value === null || signal[i] === null ? null : value - signal[i]!) };
}
