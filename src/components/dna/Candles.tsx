"use client";
import { useState } from "react";
import type { Chart } from "@/lib/dna";
import { ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
export function Candles({ chart, fa }: { chart: Chart; fa: boolean }) {
  const [scale, zoom] = useState(1),
    [index, select] = useState(chart.bars.length - 1);
  const { bars, lines } = chart,
    b = bars[index] ?? bars[0],
    lo = Math.min(...bars.map((x) => x.l), ...lines.map((x) => x.value)),
    hi = Math.max(...bars.map((x) => x.h), ...lines.map((x) => x.value));
  const y = (p: number) => 218 - ((p - lo) * 180) / (hi - lo),
    dx = 528 / bars.length,
    x = (i: number) => 18 + dx * (i + 0.5),
    w = Math.min(21, dx * 0.62);
  const label = fa ? "نمودار شبیه‌سازی‌شده" : "Simulated prices";
  return (
    <figure
      className="min-w-0 rounded-2xl bg-slate-950 text-slate-200 p-3"
      dir="ltr"
    >
      <figcaption className="flex items-center justify-between text-xs text-slate-300">
        <span>{label}</span>
        <div>
          {(
            [
              [-0.5, ZoomOut, fa ? "کوچک‌نمایی" : "Zoom out"],
              [0, RotateCcw, fa ? "بازنشانی" : "Reset"],
              [0.5, ZoomIn, fa ? "بزرگ‌نمایی" : "Zoom in"],
            ] as const
          ).map(([n, Icon, title]) => (
            <Button
              variant="ghost"
              size="icon"
              key={String(title)}
              aria-label={String(title)}
              onClick={() =>
                zoom(n ? Math.max(1, Math.min(3, scale + Number(n))) : 1)
              }
            >
              <Icon size={17} />
            </Button>
          ))}
        </div>
      </figcaption>
      <div
        className="overflow-auto"
        tabIndex={0}
        role="group"
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            select(
              Math.max(
                0,
                Math.min(
                  bars.length - 1,
                  index + (e.key === "ArrowLeft" ? -1 : 1),
                ),
              ),
            );
          }
        }}
      >
        <svg
          viewBox="0 0 610 256"
          style={{ width: scale * 100 + "%" }}
          role="img"
          aria-label={label}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            select(
              Math.max(
                0,
                Math.min(
                  bars.length - 1,
                  Math.floor(
                    (((e.clientX - r.left) * 610) / r.width - 18) / dx,
                  ),
                ),
              ),
            );
          }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            select(
              Math.max(
                0,
                Math.min(
                  bars.length - 1,
                  Math.floor(
                    (((e.clientX - r.left) * 610) / r.width - 18) / dx,
                  ),
                ),
              ),
            );
          }}
        >
          {Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4).map(
            (p) => (
              <g key={p}>
                <path d={"M8 " + y(p) + "H550"} stroke="#203049" />
                <text
                  x={609}
                  textAnchor="end"
                  y={y(p) + 5}
                  fill="#94a3b8"
                  className="text-[16px] sm:text-[12px]"
                >
                  {+p.toFixed(2)}
                </text>
              </g>
            ),
          )}
          <path
            d={"M" + x(index) + " 18V238"}
            stroke="#94a3b8"
            strokeDasharray="2 5"
          />
          {bars.map((bar, i) => {
            const color = bar.c >= bar.o ? "#23d5a0" : "#ff6173",
              below = bar.mark === "L";
            return (
              <g key={i} transform={"translate(" + x(i) + ",0)"}>
                <line
                  y1={y(bar.h)}
                  y2={y(bar.l)}
                  stroke={color}
                  strokeWidth={1.8}
                />
                <rect
                  x={-w / 2}
                  width={w}
                  y={Math.min(y(bar.o), y(bar.c))}
                  height={Math.max(1.6, Math.abs(y(bar.o) - y(bar.c)))}
                  rx={1.4}
                  fill={color}
                />
                {(bar.label || bar.mark) && (
                  <text
                    x={i === bars.length - 1 && bar.mark && bar.label ? -28 : 0}
                    y={below ? y(bar.l) + 24 : y(bar.h) - 10}
                    textAnchor="middle"
                    className="text-[21px] sm:text-[15px]"
                    fontWeight="bold"
                    fill="white"
                  >
                    {bar.label} {bar.mark ? (below ? bar.l : bar.h) : ""}
                  </text>
                )}
              </g>
            );
          })}
          {lines.map((l, i) => (
            <g key={i}>
              <path
                d={"M0 " + y(l.value) + "H550"}
                stroke="#facc15"
                strokeDasharray="6 4"
              />
              <rect
                x={532}
                y={y(l.value) - 10}
                width={78}
                height={20}
                fill="#facc15"
                rx={4}
              />
              <text
                x={571}
                y={y(l.value) + 5}
                textAnchor="middle"
                className="text-[18px] sm:text-[14px]"
                fontWeight="bold"
              >
                {l.label} {l.value}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div
        className="text-center text-[11px] sm:text-xs font-mono py-2"
        aria-live="polite"
      >
        {b.label || index + 1} · O {b.o} · H {b.h} · L {b.l} · C {b.c}
      </div>
      <details className="text-xs">
        <summary
          className="cursor-pointer text-blue-300 py-2"
          dir={fa ? "rtl" : "ltr"}
        >
          {fa ? "جدول قیمت‌ها" : "Price table"}
        </summary>
        {lines.map((l) => l.label + " " + l.value).join(" • ")}
        <table className="w-full text-center">
          <thead>
            <tr>
              {(fa
                ? ["#", "باز", "بالا", "پایین", "بسته"]
                : ["#", "Open", "High", "Low", "Close"]
              ).map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bars.map((c, i) => (
              <tr key={i}>
                <td>
                  {c.mark}
                  {c.label || i + 1}
                </td>
                <td>{c.o}</td>
                <td>{c.h}</td>
                <td>{c.l}</td>
                <td>{c.c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
