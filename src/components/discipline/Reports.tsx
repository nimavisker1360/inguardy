"use client";
import {LocalTime} from "@/components/LocalTime";
import {AIUsageIndicator,useAiAccess,refreshCredits} from "@/components/AIUsageIndicator";
import { useState, useEffect } from "react";
import Link from "next/link";
import { dateKey, monday, type Filters } from "@/lib/discipline/analytics";
import type { Report, Simulation, Week } from "@/server/discipline/service";
import type { Coach } from "@/server/discipline/coach";
import { request, fmt, money, pct, type ShowTrades } from "./shared";

const headings: Record<string, string> = {
  summary: "Summary",
  strength: "Strengths",
  weakness: "Weaknesses",
  priority: "Most Important Habit to Improve",
  plan: "Suggested Weekly Action Plan",
  checklist: "Recommended Checklist Changes",
};
export function Coaching({ filters, show }: { filters: Filters; show: ShowTrades }) {
  const allowed=useAiAccess(false, "Discipline Coach");
  const [result, set] = useState<Coach>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function run() {
    fail("");
    wait(true);
    try {
      set(await request<Coach>("", { action: "coach", filters }));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      refreshCredits();wait(false);
    }
  }
  return (
    <>
      <section className="panel space-y-3">
        <h2>AI Discipline Coach</h2><AIUsageIndicator feature="Discipline Coach"/>
        <p className="muted">
          OpenAI prioritizes measured findings and review habits using aggregated statistics. Trade notes and
          account identifiers stay private. With fewer than 10 reviewed trades, only recorded evidence is
          shown.
        </p>
        <button className="btn primary" disabled={!allowed||busy} onClick={run}>
          {busy ? "Analyzing…" : "Analyze discipline"}
        </button>
        {error && <p role="alert">{error}</p>}
        {result && (
          <>
            <p className="badge">
              {result.source === "OpenAI"
                ? "Prioritized by OpenAI"
                : result.source === "computed"
                  ? "AI unavailable · Calculated findings"
                  : "Insufficient reviewed trades"}
            </p>
            <div className="sd-grid">
              {result.sections.map((s) => (
                <article className="inset space-y-2" key={s.key}>
                  <h3>{headings[s.key]}</h3>
                  <p>{s.text}</p>
                  {s.index >= 0 && result.facts[s.index].ids.length > 0 && (
                    <button
                      className="sd-link"
                      onClick={() => show(result.facts[s.index].ids, headings[s.key])}
                    >
                      Evidence #{s.index + 1} · View Related Trades
                    </button>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </section>
      {result && (
        <section className="panel space-y-3">
          <h2>Evidence</h2>
          <p className="muted">
            After losses means at least two consecutive losses closed before entry in this account. Session
            and version differences may reflect market mix, sample size or costs. Missing limits cannot be
            assessed.
          </p>
          {result.facts.map((fact, i) => (
            <article key={i} className="inset space-y-1">
              <b>
                #{i + 1} · {fact.label}
              </b>
              <div className="flex flex-wrap gap-3">
                {Object.entries(fact.values).map(([name, value]) => (
                  <span key={name}>
                    {name} <strong>{fmt(value)}</strong>
                  </span>
                ))}
              </div>
              {!!fact.ids.length && (
                <button className="sd-link" onClick={() => show(fact.ids, fact.label)}>
                  View Related Trades ({fact.ids.length})
                </button>
              )}
            </article>
          ))}
        </section>
      )}
    </>
  );
}
type Archive = { items: { id: string; createdAt: string; snapshot: Week }[]; more: boolean };
export function Weekly({ filters }: { filters: Filters }) {
  const allowed=useAiAccess(false, "Weekly Report");
  const [date, choose] = useState(monday(Date.now())),
    [ai, toggle] = useState(true),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [archive, set] = useState<Archive>(),
    [skip, page] = useState(0),
    [revision, reload] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    request<Archive>("?archive=" + skip, undefined, c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [skip, revision]);
  async function save() {
    wait(true);
    fail("");
    try {
      await request("", { action: "week", filters, ai, date });
      page(0);
      reload((v) => v + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      refreshCredits();wait(false);
    }
  }
  return (
    <section className="panel space-y-4">
      <h2>Weekly Discipline Report</h2>{ai&&<AIUsageIndicator feature="Weekly Report"/>}
      <p className="muted">
        Choose any day in the week. Monday through Sunday UTC replaces the date range. Other filters apply.
        Saved snapshots are private to your account. The current week is provisional.
      </p>
      <div className="flex flex-wrap gap-4 items-center">
        <label className="field">
          Week of {date ? monday(Date.parse(date)) : "—"}
          <input
            type="date"
            max={dateKey(Date.now())}
            value={date}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
        <label className="flex gap-2 items-center">
          <input type="checkbox" checked={ai} onChange={(e) => toggle(e.target.checked)} />
          Include AI summary
        </label>
        <button className="btn primary" onClick={save} disabled={!date || busy||(ai&&!allowed)}>
          {busy ? "Generating…" : "Generate & save"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <h3>Saved reports · all scopes</h3>
      {archive && !archive.items.length && <p className="muted">No saved weeks yet.</p>}
      {archive?.items.map(({ id, createdAt, snapshot: w }) => (
        <details className="inset" key={id}>
          <summary>
            {w.start} · {w.scope} · {w.total} trades · {pct(w.compliance)} · policy v{w.policy.version}
          </summary>
          <div className="mt-3 space-y-2">
            <small>Generated {<LocalTime value={createdAt}/>}</small>
            <dl className="sd-kpis">
              {Object.entries({
                "Total Trades": w.total,
                "Weekly Compliance": pct(w.compliance),
                "Change from Previous Week": fmt(w.change, " pp"),
                "Most Violated Rule": w.most ? w.most.title + " × " + w.most.failed : "N/A",
                "Critical Mistakes": fmt(w.critical),
                "Best Executed Playbook": w.best
                  ? w.best.name + " · " + pct(w.best.rate) + " (n=" + w.best.count + ")"
                  : "N/A",
                "Discipline Score": fmt(w.score),
                Coverage: pct(w.coverage),
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <h3>
              {w.source === "OpenAI"
                ? "AI Summary"
                : "Calculated summary · AI " +
                  (w.source === "insufficient" ? "sample too small" : "off or unavailable")}
            </h3>
            <p>{w.summary}</p>
            <h3>One Action for Next Week</h3>
            <p>{w.action}</p>
            {!!w.related.length && (
              <details>
                <summary>View Related Trades</summary>
                {w.related.map((id, i) => (
                  <Link key={id} className="sd-link me-3" href={"/journal/" + id}>
                    Trade {i + 1}
                  </Link>
                ))}
              </details>
            )}
          </div>
        </details>
      ))}
      <div className="flex gap-3">
        {skip > 0 && (
          <button className="btn" onClick={() => page(skip - 10)}>
            Newer
          </button>
        )}
        {archive?.more && (
          <button className="btn" onClick={() => page(skip + 10)}>
            Older
          </button>
        )}
      </div>
    </section>
  );
}
export function Backtests({ report, book }: { report: Report; book: string }) {
  const { analysis: d, runs } = report;
  const [id, select] = useState(runs[0]?.id),
    [sim, set] = useState<Simulation>(),
    [error, fail] = useState("");
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    set(undefined);
    fail("");
    request<Simulation>("?" + new URLSearchParams({ book, simulation: id }), undefined, c.signal)
      .then(set)
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [id, book]);
  const live = d.overview;
  const versions = [...new Set(d.trades.map((t) => t.version))];
  const liveMarkets = [...new Set(d.trades.map((t) => t.symbol + " · " + t.timeframe))];
  return (
    <section className="panel space-y-4">
      <h2>Backtest vs Live Performance</h2>
      {!runs.length ? (
        <p className="muted">No completed AI Backtest is linked to this playbook.</p>
      ) : (
        <label className="field">
          Simulation · main period
          <select value={id} onChange={(e) => select(e.target.value)}>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                v{r.version} · {<LocalTime value={r.date}/>} · {r.kind} · {r.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {sim && (
        <>
          <div className="sd-scroll">
            <table>
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Simulation</th>
                  <th>Filtered journal</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Trades", sim.count, live.total],
                  ["Closed with P&L", sim.count, live.count],
                  ["Data source", sim.source, d.sources.join(", ") || "N/A"],
                  ["Market", sim.symbol + " · " + sim.timeframe, liveMarkets.join(", ") || "N/A"],
                  ["Strategy version", sim.version, versions.join(", ") || "N/A"],
                  ["Period", sim.from + " → " + sim.to, live.from ? live.from + " → " + live.to : "N/A"],
                  ["Win rate", pct(sim.winRate), pct(live.winRate)],
                  ["Average R", fmt(sim.averageR), fmt(live.averageR)],
                  ["Profit factor", fmt(sim.profitFactor), fmt(live.profitFactor)],
                  ["Expectancy", money(sim.expectancy, sim.currency), money(live.expectancy, live.currency)],
                  [
                    "Maximum drawdown · closed",
                    money(sim.drawdown, sim.currency),
                    money(live.drawdown, live.currency),
                  ],
                  ["Trades / calendar day", fmt(sim.frequency), fmt(live.frequency)],
                  ["Average holding time", fmt(sim.minutes, " min"), fmt(live.minutes, " min")],
                ].map(([k, a, b]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{a}</td>
                    <td>{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="inset negative space-y-1">
            {(versions.length !== 1 || versions[0] !== String(sim.version) || sim.manual) && (
              <p>Version mismatch or manually linked rules. Verify the definitions.</p>
            )}
            {(!d.trades.length ||
              d.trades.some((t) => t.symbol !== sim.symbol || t.timeframe !== sim.timeframe)) && (
              <p>Markets or timeframes differ or are unknown.</p>
            )}
            {(live.from !== sim.from || live.to !== sim.to) && (
              <p>
                Periods differ. Journal frequency uses the first through last entry. Simulation uses the full
                test period.
              </p>
            )}
            {live.currency !== sim.currency && <p>Amounts are not comparable across currencies.</p>}
            <p>
              Simulated bar fills and modeled costs can differ from journaled execution, latency and
              liquidity. A historical result cannot predict future performance.
            </p>
          </div>
          <p>
            Cost assumptions · {sim.costs.basis} prices · {sim.costs.spreadMode} spread{" "}
            {sim.costs.spreadMode === "fixed" ? sim.costs.spread + " ticks" : ""} · commission{" "}
            {sim.costs.commission} {sim.currency} per lot per side · slippage {sim.costs.slippage} ticks per
            side · swap{" "}
            {sim.costs.swap
              ? "long " +
                sim.costs.swap.long +
                " / short " +
                sim.costs.swap.short +
                " " +
                sim.currency +
                " per lot per rollover"
              : "off"}
          </p>
          <Link className="sd-link" href={"/dashboard/backtest/ai?job=" + id}>
            Open full simulation
          </Link>
        </>
      )}
    </section>
  );
}
