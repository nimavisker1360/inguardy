"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Line,
  LineChart,
  Scatter,
  ScatterChart,
} from "recharts";
import type { Analysis } from "@/lib/discipline/analytics";
import { fmt, money, pct, type ShowTrades } from "./shared";

type Point = { key: string; value: number | null };
function Plot({
  title,
  points,
  line = false,
  unit = "",
  color = "#3b82f6",
}: {
  title: string;
  points: Point[];
  line?: boolean;
  unit?: string;
  color?: string;
}) {
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
      <XAxis
        dataKey="key"
        minTickGap={16}
        tickFormatter={(v) => (String(v).length > 15 ? String(v).slice(0, 13) + "…" : String(v))}
        tickLine={false}
        axisLine={false}
      />
      <YAxis
        width={56}
        domain={unit === "%" ? [0, 100] : undefined}
        tickFormatter={(v) => Number(v).toLocaleString("en", { notation: "compact" })}
        tickLine={false}
        axisLine={false}
      />
      <Tooltip
        cursor={{ fill: "var(--tint)" }}
        contentStyle={{ background: "var(--panel)", borderColor: "var(--line)", borderRadius: 10 }}
        formatter={(v) => fmt(Number(v), unit)}
      />
    </>
  );
  return (
    <section className="panel space-y-3">
      <h3>
        {title} <small>{unit}</small>
      </h3>
      {points.some((p) => p.value != null) ? (
        <div className="sd-chart">
          <ResponsiveContainer width="100%" height="100%">
            {line ? (
              <LineChart data={points}>
                {axes}
                <Line
                  dataKey="value"
                  name={title}
                  stroke={color}
                  strokeWidth={2.5}
                  dot={points.length < 35}
                  isAnimationActive={false}
                />
              </LineChart>
            ) : (
              <BarChart data={points}>
                {axes}
                <Bar
                  dataKey="value"
                  name={title}
                  fill={color}
                  radius={[5, 5, 0, 0]}
                  maxBarSize={54}
                  isAnimationActive={false}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="sd-empty">N/A · No measured values in this selection.</div>
      )}
    </section>
  );
}
export function Charts({ data: d }: { data: Analysis }) {
  const series = (
    rows: Analysis["days"],
    field: "compliance" | "score" | "preTrade" | "critical" | "net" | "averageR",
  ) => rows.map((r) => ({ key: r.key, value: r[field] }));
  const scatter = d.overview.currency ? d.trades.filter((t) => t.compliance != null && t.net != null) : [];
  const performance = d.overview.currency ? "net" : "averageR";
  const unit = d.overview.currency || "R";
  return (
    <div className="sd-grid">
      <Plot title="Discipline Score Over Time" line points={series(d.days, "score")} />
      <section className="panel space-y-3">
        <h3>
          Compliance vs Net P&L <small>{d.overview.currency}</small>
        </h3>
        {scatter.length ? (
          <div className="sd-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" />
                <XAxis type="number" domain={[0, 100]} name="Compliance" dataKey="compliance" unit="%" />
                <YAxis type="number" name="Net P&L" dataKey="net" />
                <Tooltip
                  formatter={(v) => fmt(Number(v))}
                  contentStyle={{ background: "var(--panel)", borderColor: "var(--line)" }}
                />
                <Scatter data={scatter} fill="#14b8a6" isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="sd-empty">N/A · Requires compliance and closed results in one currency.</div>
        )}
      </section>
      <Plot
        title="Rule Violation Frequency · top 10"
        points={d.rules
          .filter((r) => r.evaluated)
          .slice(0, 10)
          .map((r) => ({ key: r.title + " · " + r.source, value: r.failed }))}
        color="#f97316"
      />
      <Plot title="Performance by Playbook" points={series(d.books, performance)} unit={unit} />
      <Plot title="Monthly Compliance" unit="%" points={series(d.months, "compliance")} color="#14b8a6" />
      <Plot title="Critical Violations Trend" line points={series(d.days, "critical")} color="#f97316" />
      <Plot title="Pre-Trade Completion Trend" line points={series(d.days, "preTrade")} unit="%" />
      <Plot title="Performance by Trading Session" points={series(d.sessions, performance)} unit={unit} />
      <Plot title="Performance by Weekday" points={series(d.weekdays, performance)} unit={unit} />
    </div>
  );
}
export function Comparison({ data: d, show }: { data: Analysis; show: ShowTrades }) {
  const [full, partial, critical] = d.comparison;
  const thin = d.comparison.some((g) => g.count < 10 && g.total > 0);
  const different =
    new Set(
      d.comparison
        .filter((g) => g.total)
        .map((g) => JSON.stringify([g.symbols.slice().sort(), g.sessions.slice().sort()])),
    ).size > 1;
  return (
    <>
      <section className="panel space-y-4">
        <h2>Execution and outcomes</h2>
        <div className="sd-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Group",
                  "Trades",
                  "Closed P&L",
                  "Win rate",
                  "Net P&L",
                  "Avg. net",
                  "Avg. R",
                  "Expectancy",
                  "Max. drawdown",
                  "Profit factor",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.comparison.map((g) => (
                <tr key={g.label}>
                  <td>
                    <button onClick={() => show(g.ids, g.label)} disabled={!g.total}>
                      {g.label}
                    </button>
                  </td>
                  <td>{g.total}</td>
                  <td>{g.count}</td>
                  <td>{pct(g.winRate)}</td>
                  <td>{money(g.net, g.currency)}</td>
                  <td>{money(g.average, g.currency)}</td>
                  <td>{fmt(g.averageR)}</td>
                  <td>{money(g.expectancy, g.currency)}</td>
                  <td>{money(g.drawdown, g.currency)}</td>
                  <td>{fmt(g.profitFactor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          {thin
            ? "Some groups have fewer than 10 measured closes. Their averages are sensitive to individual trades. "
            : ""}
          {different
            ? "Groups cover different symbols or sessions. Narrow the filters before comparing. "
            : "Market regimes and execution costs can differ even in the same session. "}
          These associations cannot establish the cause of a gain or loss.
        </p>
        {full.averageR != null && (partial.averageR != null || critical.averageR != null) && (
          <p className="inset">
            Realized R per measured trade · Fully compliant {fmt(full.averageR)} (n={full.rCount}) · Partial{" "}
            {fmt(partial.averageR)} (n={partial.rCount}) · Critical {fmt(critical.averageR)} (n=
            {critical.rCount})
          </p>
        )}
        <details>
          <summary>Group definitions</summary>
          <div className="space-y-2 pt-3 muted">
            <p>
              <b>Not Reviewed</b> · No pass or fail, including only N/A answers. Missing answers are never
              violations.
            </p>
            <p>
              <b>Retrospective Review</b> · A late linked decision or all evaluable answers recorded after
              entry. Critical failures still appear in rule totals.
            </p>
            <p>
              <b>Critical Rule Violated</b> · Any explicit critical failure among remaining trades.
            </p>
            <p>
              <b>Fully Compliant</b> · All applicable rules passed, no unanswered rules.
            </p>
            <p>
              <b>Partially Compliant</b> · Other reviewed trades with a failure or incomplete evidence.
              Unknown timing never counts as a timely check.
            </p>
          </div>
        </details>
      </section>
      <Plot
        title="Average realized R by review group"
        unit="R"
        points={d.comparison.map((g) => ({ key: g.label, value: g.averageR }))}
      />
    </>
  );
}
export function Rules({ data: d, show }: { data: Analysis; show: ShowTrades }) {
  return (
    <section className="panel space-y-3">
      <h2>Most Frequently Violated Rules</h2>
      <p className="muted">
        Select a rule or a trade count to inspect the journal. Net difference is the total followed minus
        violated in a common currency.
      </p>
      {!d.rules.length ? (
        <div className="sd-empty">N/A · No rule snapshots.</div>
      ) : (
        <div className="sd-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Rule / source",
                  "Evaluated",
                  "Passed",
                  "Failed",
                  "Unanswered",
                  "N/A",
                  "Pass rate",
                  "Followed trades",
                  "Violated trades",
                  "R followed",
                  "R violated",
                  "Net difference",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rules.map((r, i) => (
                <tr key={i}>
                  <td>
                    <button onClick={() => show(r.all, r.title)}>{r.title}</button>
                    <small className="block">
                      {r.source} · {r.component} {r.critical ? " · Critical" : ""} · strategy v
                      {r.versions.join(", ")}
                    </small>
                  </td>
                  <td>{r.evaluated}</td>
                  <td>{r.passed}</td>
                  <td className={r.failed ? "negative" : ""}>{r.failed}</td>
                  <td>{r.unanswered}</td>
                  <td>{r.na}</td>
                  <td>{pct(r.rate)}</td>
                  <td>
                    <button
                      disabled={!r.followed.length}
                      onClick={() => show(r.followed, r.title + " · Followed")}
                    >
                      {r.followed.length}
                    </button>
                  </td>
                  <td>
                    <button
                      disabled={!r.violated.length}
                      onClick={() => show(r.violated, r.title + " · Violated")}
                    >
                      {r.violated.length}
                    </button>
                  </td>
                  <td>{fmt(r.passR)}</td>
                  <td>{fmt(r.failR)}</td>
                  <td>{money(r.delta, r.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
