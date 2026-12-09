import { frameMinutes, type Candle, type Frame } from "./types";

export const sampleInstruments = ["Atlas", "Beacon", "Cedar", "Delta"] as const;
export const sampleConditions = ["Mixed", "Quiet", "Active", "Turbulent"] as const;
export type SampleCondition = (typeof sampleConditions)[number];

export function sampleCandles(instrument: number, frame: Frame, condition: SampleCondition, count = 310, session = 0): Candle[] {
  const base = 75 + instrument * 28;
  const epoch = Date.UTC(2025, 0, 6, session * 6) / 1000;
  // Every view uses the same fictional baseline, with a controllable change in the latest bars.
  const multiplier = condition === "Mixed" ? [0.46, 1, 1.44, 2.1][instrument % 4] : { Quiet: 0.46, Active: 1.4, Turbulent: 2.1 }[condition];
  let seed = 1703 + 31 * instrument + 101 * session + frameMinutes[frame];
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let close = base;
  return Array.from({ length: count }, (_, index) => {
    const open = close;
    const amplitude = base * 0.004 * (index >= count - 14 ? multiplier : 1);
    const target = base + Math.sin(index / (19 + 3 * session)) * base * 0.02;
    close = open + (target - open) * 0.09 + (random() - 0.5) * amplitude;
    return {
      time: epoch + index * frameMinutes[frame] * 60,
      open, close,
      high: Math.max(open, close) + amplitude * (0.12 + random() * 0.45),
      low: Math.min(open, close) - amplitude * (0.12 + random() * 0.45),
    };
  });
}
