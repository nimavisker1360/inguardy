import { useState } from "react";
import {
  BarChart,
  Bar,
  Cell,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import type { Result } from "./BacktestResult";
import styles from "./Performance.module.css";
import { metricTone, paint, signed, tone } from "./Performance";
import { button, muted, panel, type Translate } from "./ui";

export function Analytics({ result, tx, money }: { result: Result; tx: Translate; money: Intl.NumberFormat }) {
  const [chart, setChart] = useState("Monthly");
  const m = result.metrics;
  const number = (v: number | null | undefined) =>
    v == null ? "N/A" : Number(v.toFixed(4)).toLocaleString("en", { maximumFractionDigits: 4 });
  const tests = result.validation;
  const rows = result.charts?.[chart] ?? [];
  const series = chart.includes("bins") || chart === "Outcome" ? "count" : "net";
  return (
    <section className={panel}>
      <details>
        <summary className="cursor-pointer font-semibold">{tx("شاخص‌ها و هزینه‌ها", "Performance and costs")}</summary>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4" dir="ltr">
          {Object.entries(m).map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs capitalize text-slate-500">
                {key.replace(/[A-Z]/g, (x) => " " + x.toLowerCase())}
              </dt>
              <dd className={"font-semibold " + (key === "final" ? tone(m.final - m.initial) : metricTone(key, value))}>
                {number(value)}
              </dd>
            </div>
          ))}
        </dl>
        <p className={muted}>
          {tx(
            "شارپ و سورتینو روزانه و بدون سالانه‌سازی هستند. زمان خروج درون کندل تقریبی است.",
            "Daily Sharpe and Sortino are unannualized. Intrabar holding times are approximate.",
          )}
        </p>
      </details>
      {!!result.charts && (
        <div className="mt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {series === "net"
                ? tx("سود و زیان خالص", "Net P&L") + " · " + money.resolvedOptions().currency
                : tx("تعداد معاملات", "Trade count")}
            </h3>
            <select
              className={button + " max-w-full"}
              dir="ltr"
              aria-label="Performance breakdown"
              value={chart}
              onChange={(e) => setChart(e.target.value)}
            >
              {Object.keys(result.charts).map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </div>
          <div className={styles.plot} dir="ltr">
            <ResponsiveContainer width="100%" height={228} minWidth={1}>
            <BarChart data={rows} margin={{ top: 12, right: 24, left: 0, bottom: 6 }}>
                <CartesianGrid strokeDasharray="3 5" stroke="var(--edge)" vertical={false} />
                <XAxis dataKey="label" minTickGap={20} axisLine={false} tickLine={false} tickMargin={9} />
                <YAxis axisLine={false} tickLine={false} width={64} allowDecimals={series !== "count"} />
                <ReferenceLine y={0} stroke="var(--flat)" />
                <Tooltip
                  cursor={{ fill: "var(--flat)", fillOpacity: 0.08 }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                    return active && row ? (
                      <div className={styles.tip}>
                        {row.label}
                        <strong className={tone(row.net)}>{signed(row.net, money)}</strong>
                        {number(row.count)} {tx("معامله", "trades")}
                      </div>
                    ) : null;
                  }}
                />
                <Bar dataKey={series} maxBarSize={84} isAnimationActive={false}>
                  {rows.map((row) => (
                    <Cell key={row.label} fill={paint(row.net)} radius={5} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <h3 className="mt-3 font-semibold">{tx("پایداری استراتژی", "Strategy reliability")}</h3>
      <p className={muted}>
        {m.count} {tx("معامله", "trades")} · {result.testBars} {tx("کندل بررسی‌شده", "validated bars")} ·{" "}
        {result.ambiguous} Stop first · {m.resolved ?? 0} M1
      </p>
      {m.count < 30 && (
        <p className="text-sm text-amber-600">
          {tx(
            "کمتر از ۳۰ معامله؛ نمونه برای نتیجه‌گیری قوی کوچک است.",
            "Under 30 trades. The sample is small for drawing conclusions.",
          )}
        </p>
      )}
      <p className={muted}>
        Out-of-sample net ·{" "}
        <bdi className={tone(result.evaluationMetrics?.net)}>{number(result.evaluationMetrics?.net)}</bdi> ·{" "}
        {tx(
          "انتخاب پارامترها بعد از مشاهدهٔ نتایج خطر بیش‌برازش دارد.",
          "Choosing parameters after seeing results raises overfitting risk.",
        )}
      </p>
      {tests && (
        <div className="mt-3 space-y-2 text-sm" dir="ltr">
          <h4 className="font-semibold">Sensitivity & execution stress · net / trades / drawdown</h4>
          {tests.stress.map((item) => (
            <p key={item.test}>
              {item.test} · <span className={tone(item.net)}>{number(item.net)}</span> / {item.count} /{" "}
              <span className={tone(-item.drawdown)}>{number(item.drawdown)}</span>
            </p>
          ))}
          <h4 className="font-semibold">Walk-forward · next window net (UTC, end exclusive)</h4>
          {tests.walk.length === 0
            ? "N/A"
            : tests.walk.map((item) => (
                <p key={item.start}>
                  {item.start.slice(0, 10)} → {item.end.slice(0, 10)} · Stop ×{item.factor} ·{" "}
                  <span className={tone(item.net)}>{number(item.net)}</span> ({item.count} trades)
                </p>
              ))}
          <div className="rounded-lg border border-violet-300 p-3">
            <strong>Monte Carlo · simulated net P5 / median / P95</strong>
            <p>
              {tests.monteCarlo
                ? Object.values(tests.monteCarlo).map((v, i) => (
                    <span key={i}>
                      {i ? " / " : ""}
                      <strong className={tone(v)}>{number(v)}</strong>
                    </span>
                  ))
                : "N/A"}
            </p>
            250 resamples of historical trade P&amp;L. These are simulated paths.
          </div>
        </div>
      )}
    </section>
  );
}
