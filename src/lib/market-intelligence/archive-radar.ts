import type { Candle } from "@/server/market/market-data-service";
// No volume, spread or book is inferred. Compare the latest closed bar with prior bars only.
export function rangeStudy(bars: Candle[], advanced: boolean) {
  const last = bars.at(-1);
  if (!last || bars.length < 13) return [];
  return (advanced ? [12, 48, 144] : [12])
    .filter((n) => n < bars.length)
    .map((n) => {
      const prior = bars.slice(-n - 1, -1);
      const high = Math.max(...prior.map((b) => b.high)),
        low = Math.min(...prior.map((b) => b.low));
      const basic = { n, high, low, close: last.close };
      if (!advanced) return basic;
      const mean = prior.reduce((s, b) => s + b.high - b.low, 0) / n;
      return {
        ...basic,
        upper: last.high > high && last.close < high,
        lower: last.low < low && last.close > low,
        rangeRatio: mean > 0 ? (last.high - last.low) / mean : null,
      };
    });
}
