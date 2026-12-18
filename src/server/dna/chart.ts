import type { Chart, Candle } from "@/lib/dna";
const round = (n: number) => Math.round(n * 100) / 100;
export function chart(spec: string, seed: number): Chart {
  let state = seed;
  const rand = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const bars: Candle[] = [],
    lines: Chart["lines"] = [];
  const explicit = [...spec.matchAll(/([ABC])\(([^)]+)\)/g)];
  if (explicit.length) {
    const level = spec.match(/خط([\d.]+)/);
    if (level) lines.push({ label: "", value: +level[1] });
    const start = Number(explicit[0][2].split(",")[0]);
    let o = start - 1.5;
    for (let i = 0; i < 10; i++) {
      const c =
        i === 9 ? start : round(start - 1.5 + i * 0.14 + rand() * 1.15 - 0.6);
      bars.push({
        o,
        c,
        h: round(Math.max(o, c) + 0.12 + rand() * 0.55),
        l: round(Math.min(o, c) - 0.12 - rand() * 0.55),
      });
      o = c;
    }
    for (const [, label, prices] of explicit) {
      const [o, h, l, c] = prices.split(",").map(Number);
      bars.push({ o, h, l, c, label });
    }
  } else {
    const [swings, refs] = spec.split("خطوط");
    for (const [, label, v] of (refs || "").matchAll(/([ABC])([\d.]+)/g))
      lines.push({ label, value: +v });
    const pts = [...swings.matchAll(/([HL])([ABC]?)([\d.]+)/g)].map(
      ([, mark, label, v]) => ({ mark: mark as "H" | "L", label, v: +v }),
    );
    for (const [j, p] of pts.entries()) {
      const sign = p.mark === "H" ? -1 : 1;
      const span = Math.min(
        Math.abs(p.v - (pts[j - 1] ?? pts[1]).v),
        Math.abs(p.v - (pts[j + 1] ?? pts[j - 1]).v),
      );
      const base = round(p.v + sign * span * 0.12);
      const prev = bars.at(-1)?.c ?? round(p.v + sign * span * 0.62);
      const n = j ? 7 : 4;
      for (let i = 1; i <= n; i++) {
        const o = bars.at(-1)?.c ?? prev;
        const c =
          i === n
            ? base
            : round(
                prev + ((base - prev) * i) / n + (rand() - 0.5) * span * 0.19,
              );
        const bar: Candle = {
          o,
          c,
          h: round(Math.max(o, c) + span * (0.015 + rand() * 0.06)),
          l: round(Math.min(o, c) - span * (0.015 + rand() * 0.06)),
        };
        if (i === n) {
          if (sign < 0) bar.h = p.v;
          else bar.l = p.v;
          bar.label = p.label;
          bar.mark = p.mark;
        }
        bars.push(bar);
      }
    }
  }
  return { bars, lines };
}
