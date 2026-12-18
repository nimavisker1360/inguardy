import { useId, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Activity,
  ChartNoAxesColumn,
  Crosshair,
  Scale,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Result } from "./BacktestResult";
import { button, type Translate } from "./ui";
import styles from "./Performance.module.css";

export const tone = (v?: number | null) => (v && v > 0 ? styles.gain : v && v < 0 ? styles.loss : styles.neutral);
export const paint = (v: number) => (v > 0 ? "var(--up)" : v < 0 ? "var(--down)" : "var(--flat)");
export const signed = (v: number, format: Intl.NumberFormat) =>
  Number.isFinite(v) ? (v > 0 ? "+" : "") + format.format(v || 0) : "N/A";
export function metricTone(key: string, v?: number | null) {
  if (!v) return key === "profitFactor" && v === 0 ? styles.loss : styles.neutral;
  if (key === "profitFactor") return tone(v - 1);
  if (
    [
      "losses",
      "lossStreak",
      "maxDrawdown",
      "maxDrawdownPercent",
      "balanceDrawdown",
      "commission",
      "spread",
      "slippageAndRounding",
    ].includes(key)
  )
    return tone(-v);
  if (["initial", "count", "meanMinutes", "averageRewardRisk", "resolved", "breakEven"].includes(key))
    return styles.neutral;
  return tone(key === "final" ? 0 : v);
}

type Curve = "value" | "balance" | "drawdown";
export function Performance({
  result,
  capital,
  tx,
  number,
  money,
}: {
  result: Result;
  capital: number;
  tx: Translate;
  number: Intl.NumberFormat;
  money: Intl.NumberFormat;
}) {
  const [curve, setCurve] = useState<Curve>("value");
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const m = result.metrics;
  const amount = (n: number | null) => (n == null ? "N/A" : signed(n, money));
  const cards = [
    {
      label: tx("سود و زیان خالص", "Net P&L"),
      icon: Wallet,
      value: amount(m.net),
      color: tone(m.net),
      detail: m.returnPercent != null ? signed(m.returnPercent, number) + "%" : undefined,
    },
    {
      label: tx("معاملات", "Trades"),
      icon: ChartNoAxesColumn,
      value: number.format(m.count),
      color: styles.neutral,
      counts: true,
    },
    {
      label: tx("نرخ برد", "Win rate"),
      icon: Crosshair,
      value: m.winRate == null ? "N/A" : number.format(m.winRate) + "%",
      color: tone(m.winRate),
      ring: true,
    },
    {
      label: tx("ضریب سود", "Profit factor"),
      icon: Scale,
      value: m.profitFactor == null ? "N/A" : number.format(m.profitFactor),
      color: metricTone("profitFactor", m.profitFactor),
    },
    {
      label: tx("امید ریاضی هر معامله", "Expectancy per trade"),
      icon: Activity,
      value: amount(m.expectancy),
      color: tone(m.expectancy),
    },
    {
      label: tx("حداکثر افت سرمایه", "Max drawdown"),
      icon: TrendingDown,
      value: money.format(m.maxDrawdown),
      detail: number.format(m.maxDrawdownPercent) + "%",
      color: tone(-m.maxDrawdown),
    },
    {
      label: tx("میانگین برد", "Average win"),
      icon: ArrowUpRight,
      value: amount(m.averageWin),
      color: tone(m.averageWin),
    },
    {
      label: tx("میانگین باخت", "Average loss"),
      icon: ArrowDownRight,
      value: amount(m.averageLoss),
      color: tone(m.averageLoss),
    },
  ];
  const labels = {
    value: tx("سرمایه", "Equity"),
    balance: tx("موجودی", "Balance"),
    drawdown: tx("افت سرمایه", "Drawdown"),
  };
  const dd = curve === "drawdown";
  const base = dd ? 0 : capital;
  // Drawdown is stored as a positive magnitude. Plot it as a decline from the peak.
  const points = result.equity
    .map((p) => ({ time: p.time, y: dd ? -p.drawdown : p[curve] }))
    .filter((p) => Number.isFinite(p.y));
  const high = Math.max(base, ...points.map((p) => p.y)),
    low = Math.min(base, ...points.map((p) => p.y));
  // SVG gradients use the bounds of the path, independent of Recharts axis padding.
  const split = high === low ? 0 : (high - base) / (high - low);
  const last = points.at(-1)?.y;
  const stroke =
    high === low ? paint(0) : low === base ? paint(1) : high === base ? paint(-1) : "url(#stroke" + id + ")";
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {cards.map(({ label, value, icon: Icon, color, detail, counts, ring }) => (
          <div key={label} className={styles.card + " " + color}>
            <dt>
              <Icon className={color === styles.neutral ? undefined : color} size={16} aria-hidden />
              {label}
            </dt>
            <dd>
              <bdi dir="ltr">{value}</bdi>
              {detail && (
                <bdi dir="ltr" className={styles.badge}>
                  {detail}
                </bdi>
              )}
              {counts && m.wins != null && m.losses != null && (
                <span dir="ltr" className="inline-flex items-center gap-2 text-xs font-semibold">
                  <span className={tone(m.wins)}>
                    {number.format(m.wins)} {tx("برد", "W")}
                  </span>
                  <span className={tone(-m.losses)}>
                    {number.format(m.losses)} {tx("باخت", "L")}
                  </span>
                </span>
              )}
              {ring && m.winRate != null && (
                <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden fill="none" strokeWidth="4">
                  <circle cx="12" cy="12" r="9" stroke="var(--edge)" />
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    stroke="var(--up)"
                    pathLength="100"
                    strokeDasharray={m.winRate + " 100"}
                    transform="rotate(-90 12 12)"
                  />
                </svg>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <TrendingUp size={17} aria-hidden />
            {labels[curve]}
            {last != null && (
              <bdi dir="ltr" className={tone(last - base)}>
                {money.format(last || 0)}
              </bdi>
            )}
          </h3>
          <p className="mt-1 text-xs" style={{ color: "var(--subtle)" }}>
            {dd ? (
              tx("افت از بالاترین سرمایه", "Decline from peak equity")
            ) : (
              <>
                {" "}
                {tx("سرمایهٔ اولیه", "Starting capital")} <bdi dir="ltr">{money.format(base)}</bdi>
                {curve === "value" && tx(" · ارزش‌گذاری در بسته‌شدن کندل", " · Marked at candle close")}
              </>
            )}
          </p>
        </div>
        <select aria-label="Curve" value={curve} onChange={(e) => setCurve(e.target.value as Curve)} className={button}>
          {Object.entries(labels).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div dir="ltr" className={styles.plot} role="img" aria-label={labels[curve]}>
        <ResponsiveContainer width="100%" height={255} minWidth={1}>
          <AreaChart data={points} margin={{ top: 10, right: 26, left: 0, bottom: 6 }}>
            <defs>
              <linearGradient id={"stroke" + id} x1="0" y1="0" x2="0" y2="1">
                <stop offset={split} stopColor="var(--up)" />
                <stop offset={split} stopColor="var(--down)" />
              </linearGradient>
              <linearGradient id={"wash" + id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--up)" stopOpacity=".28" />
                <stop offset={split} stopColor="var(--up)" stopOpacity=".035" />
                <stop offset={split} stopColor="var(--down)" stopOpacity=".05" />
                <stop offset="1" stopColor="var(--down)" stopOpacity=".3" />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 5" stroke="var(--edge)" vertical={false} />
            <XAxis
              dataKey="time"
              tickFormatter={(stamp) => String(stamp).slice(5, 10).replace("-", "/")}
              minTickGap={32}
              tickMargin={9}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              domain={high === low ? [base - 1, base + 1] : ["auto", "auto"]}
              tickFormatter={(value) => number.format(value)}
              tickLine={false}
              axisLine={false}
              width={68}
            />
            <ReferenceLine y={base} stroke="var(--flat)" strokeDasharray="5 4" />
            <Tooltip
              cursor={{ stroke: "var(--flat)", strokeDasharray: "3 3" }}
              content={({ active, payload, label }) => {
                const y = Number(payload?.[0]?.value);
                return active && Number.isFinite(y) ? (
                  <div className={styles.tip}>
                    {String(label).slice(0, 16).replace("T", " ")} UTC
                    <strong className={tone(y - base)}>{money.format(y || 0)}</strong>
                    {!dd && <span className={tone(y - base)}>{amount(y - base)}</span>}
                  </div>
                ) : null;
              }}
            />
            <Area
              dataKey="y"
              name={labels[curve]}
              baseValue={base}
              fill={"url(#wash" + id + ")"}
              fillOpacity={1}
              stroke={stroke}
              strokeWidth={2.1}
              dot={false}
              activeDot={{ fill: "var(--flat)", r: 4 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
