"use client";
import { templateOrigin } from "@/lib/checklists/choices";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, SlidersHorizontal, ChevronRight } from "lucide-react";
import { PlaybookPreview, StatusBadge } from "@/components/journal/PlaybookShared";
import { StrategyPerformanceSummary } from "@/components/journal/StrategyPerformanceSummary";
import { SimulationHistory } from "@/components/journal/SimulationHistory";
import { initialForm } from "@/lib/playbooks/editor";
import type { PlaybookStrategyDto } from "@/types/playbooks";
import { components, type Analysis, type Filters, type Policy } from "@/lib/discipline/analytics";
import type { Report } from "@/server/discipline/service";
import { fmt, pct, money, request, type ShowTrades } from "./shared";
import { Charts, Comparison, Rules } from "./Performance";
import { Backtests, Coaching, Weekly } from "./Reports";
import "./discipline.css";

const labels = {
  accountId: "Trading Account",
  book: "Playbook",
  version: "Strategy Version",
  symbol: "Symbol",
  session: "Session",
  direction: "Direction",
  timeframe: "Timeframe",
};
const names = {
  strategy: "Strategy rules",
  risk: "Risk management",
  preTrade: "Pre-trade checklist",
  psychology: "Psychology checklist",
};
function Scoring({ policy, refresh }: { policy: Policy; refresh: () => void }) {
  const [draft, set] = useState(policy),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const total = Object.values(draft.weights).reduce((a, b) => a + b, 0);
  return (
    <details className="panel space-y-3">
      <summary>How It’s Calculated · Scoring policy v{policy.version}</summary>
      <p>
        Rule compliance = passed ÷ (passed + failed). N/A and unanswered items have no vote. Each original
        condition counts once per trade, using the linked decision first. Risk and psychology sections take
        priority, followed by strategy rules and pre-trade confirmations. Other execution reviews fall under
        strategy rules. Free text never determines a score.
      </p>
      <p>
        Discipline Score = Σ (available component pass % × weight) ÷ Σ available weights. Coverage = Σ (weight
        × fraction of trades with an evaluated item in that component). Below the minimum, or with no positive
        available weight, the score is N/A. Any recorded critical failure applies the optional ceiling to that
        selection. Retrospective answers count as recorded execution.
      </p>
      <p>
        Pre-trade completion = complete checks saved by entry ÷ linked checks with known timing. N/A can
        complete an item. Unknown timing is excluded. R = closed net P&L ÷ positive recorded risk. Expectancy
        = mean net per measured close, including flats. Profit factor = total positive net ÷ absolute total
        negative net. Drawdown tracks the largest fall from a cumulative realized peak, starting at zero and
        grouping simultaneous closes.
      </p>
      <p className="muted">
        Weights apply across your account and recalculate history. Saved weekly reports retain their original
        policy.
      </p>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail("");
          const { version, ...settings } = draft;
          try {
            await request("", { action: "policy", version, settings });
            refresh();
          } catch (e) {
            fail((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <div className="sd-fields">
          {components.map((key) => (
            <label key={key} className="field">
              {names[key]} (%)
              <input
                type="number"
                min={0}
                max={100}
                required
                value={draft.weights[key]}
                onChange={(e) =>
                  set({ ...draft, weights: { ...draft.weights, [key]: Number(e.target.value) } })
                }
              />
            </label>
          ))}
          <label className="field">
            Minimum coverage (%)
            <input
              type="number"
              required
              min={0}
              max={100}
              value={draft.minimum}
              onChange={(e) => set({ ...draft, minimum: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            Critical score ceiling
            <input
              type="number"
              min={0}
              max={100}
              placeholder="No ceiling"
              value={draft.criticalCap ?? ""}
              onChange={(e) =>
                set({ ...draft, criticalCap: e.target.value === "" ? null : Number(e.target.value) })
              }
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={busy || total !== 100} className="btn primary">
            Save policy v{policy.version + 1}
          </button>
          <span className={total === 100 ? "muted" : "negative"}>Weights · {total} / 100</span>
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
function Overview({ data: d }: { data: Analysis }) {
  const o = d.overview;
  const metrics = {
    "Total Trades": fmt(o.total),
    "Win Rate": pct(o.winRate),
    "Net P&L": money(o.net, o.currency),
    "Profit Factor": fmt(o.profitFactor),
    "Average R": fmt(o.averageR, " R"),
    Expectancy: money(o.expectancy, o.currency),
    "Maximum Drawdown": money(o.drawdown, o.currency),
    "Rule Compliance": pct(o.compliance),
    "Critical Violations": fmt(o.critical),
    "Pre-Trade Completion": pct(o.preTrade),
  };
  return (
    <section className="panel space-y-5">
      <div className="sd-hero">
        <div className="flex items-center gap-4">
          <div
            className="sd-ring"
            style={{ background: "conic-gradient(var(--good) " + (o.score ?? 0) + "%, var(--line) 0)" }}
          >
            <b>{fmt(o.score)}</b>
          </div>
          <div>
            <h2>Discipline Score</h2>
            <div className="muted">
              {pct(o.coverage)} coverage · {o.reviewed} reviewed
            </div>
            <small>Recorded adherence only. No profitability forecast.</small>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-5 gap-y-3">
          {o.componentsData.map((c) => (
            <div key={c.key}>
              <div className="flex flex-wrap justify-between gap-x-2">
                <small>{names[c.key]}</small>
                <b>{pct(c.rate)}</b>
              </div>
              <div className="sd-track">
                <div style={{ width: (c.rate ?? 0) + "%" }} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <dl className="sd-kpis">
        {Object.entries(metrics).map(([name, value]) => (
          <div className="inset" key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <small className="block">
        P&L measured on {o.count} closes · {o.rCount} realized R values · {o.eligible} timed checks.{" "}
        {o.total && !o.currency ? "Mixed or missing currencies. Filter by account for monetary totals." : ""}
      </small>
      {!o.reviewed && (
        <p className="inset">
          Start with a{" "}
          <Link className="sd-link" href="/journal/checklists">
            pre-trade check
          </Link>
          , link it to a journal entry and review its rules.
        </p>
      )}
    </section>
  );
}
function Trades({ rows }: { rows: Analysis["trades"] }) {
  const [limit, more] = useState(50);
  return (
    <section className="panel space-y-3">
      <h2>Trades · {rows.length}</h2>
      <div className="sd-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Entry UTC",
                "Symbol",
                "Playbook",
                "Session",
                "Review",
                "Compliance",
                "Net P&L",
                "R",
                "Psychology review",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((t) => (
              <tr key={t.id}>
                <td>
                  <Link className="sd-link" href={"/journal/" + t.id}>
                    {t.opened?.slice(0, 16).replace("T", " ") || "Open trade"}
                  </Link>
                </td>
                <td>
                  {t.symbol} · {t.direction} · {t.timeframe}
                </td>
                <td>
                  {t.name} · v{t.version}
                </td>
                <td>{t.session}</td>
                <td>{t.group}</td>
                <td>{pct(t.compliance)}</td>
                <td>{money(t.net, t.currency)}</td>
                <td>{fmt(t.r)}</td>
                <td>{t.psychologyReviewed ? "Completed" : "Unconfirmed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {limit < rows.length && (
        <button className="btn" onClick={() => more(limit + 50)}>
          Show more
        </button>
      )}
    </section>
  );
}

export function Workspace({ book, account = "" }: { book?: PlaybookStrategyDto; account?: string }) {
  const [tab, open] = useState("Overview");
  const [filters, change] = useState<Filters>({
    ...(book && { book: book.id }),
    ...(account && { accountId: account }),
  });
  const [revision, reload] = useState(0),
    [result, set] = useState<Report & {advanced:boolean}>(),
    [error, fail] = useState("");
  const [selection, select] = useState<{ ids: Set<string>; label: string }>();
  const show: ShowTrades = (ids, label) => {
    select({ ids: new Set(ids), label });
    open("Trades");
    document.getElementById("sd-tabs")?.scrollIntoView();
  };
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  useEffect(() => {
    const followHash = () => {
      const hash = window.location.hash;
      if (hash === "#performance") open("Performance");
      if (hash === "#simulations") open("Versions");
    };
    followHash();
    window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, []);
  useEffect(() => {
    const c = new AbortController();
    set(undefined);
    fail("");
    select(undefined);
    request<Report & {advanced:boolean}>("?" + query, undefined, c.signal)
      .then((r) => {
        if (!c.signal.aborted) set(r);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [query, revision]);
  const tabs = [
    "Overview",
    ...(book ? ["Strategy Rules", "Linked Checklists"] : []),
    "Trades",
    "Performance",
    "Discipline",
    ...(book && result?.advanced ? ["Backtests"] : []),
    "AI Coach",
    ...(book ? ["Versions"] : []),
    ...(result?.advanced ? ["Weekly Report"] : []),
  ];
  const d = result?.analysis;
  return (
    <div className="sd-work space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <div className="flex gap-2 items-center text-xs font-semibold tracking-wide text-blue-500">
            <Activity size={16} />
            Strategy Discipline Analytics
          </div>
          <h1 className="mt-1">
            {book ? (
              <>
                <bdi>{book.name}</bdi> <small>v{book.version}</small>
              </>
            ) : (
              "Trading Discipline"
            )}
          </h1>
        </div>
        {book ? (
          <div className="flex flex-wrap gap-2">
            <StatusBadge book={book} />
            <Link className="btn" href="/journal/analytics/discipline">
              All playbooks <ChevronRight />
            </Link>
          </div>
        ) : (
          <Link className="btn" href="/journal/playbooks">
            Playbooks <ChevronRight />
          </Link>
        )}
      </div>
      <nav id="sd-tabs" className="scroll-mt-24 flex flex-wrap gap-1" aria-label="Discipline views">
        {tabs.map((t) => (
          <button
            className="chip"
            aria-pressed={t === tab}
            key={t}
            onClick={() => {
              open(t);
              select(undefined);
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {book && tab === "Strategy Rules" ? (
        <section className="panel">
          <PlaybookPreview form={initialForm(book)} checks={book.checklists} />
        </section>
      ) : book && tab === "Linked Checklists" ? (
        <section className="panel space-y-3">
          <h2>Linked Checklists</h2>
          {book.checklists.map((c) => (
            <details key={c.id} className="inset">
              <summary>
                {c.title} · {templateOrigin(c)} · v{c.version ?? "?"} ·{" "}
                {c.stage?.replaceAll("_", " ").toLowerCase()} · {c.itemCount} items
              </summary>
              {c.items?.map((i, n) => (
                <p className="mt-2" key={n}>
                  {i.title} {i.isRequired ? " · Required" : ""}
                </p>
              ))}
            </details>
          ))}
          {!book.checklists.length && <p>No linked checklists.</p>}
          <Link className="btn" href="/journal/checklists">
            Open checklists
          </Link>
        </section>
      ) : (
        <>
          <details className="panel" key="filters">
            <summary className="flex gap-2 items-center">
              <SlidersHorizontal size={16} />
              Filters · UTC entry date · {Object.values(filters).filter(Boolean).length} applied
            </summary>
            <div className="sd-fields my-3">
              {(["from", "to"] as const).map((k) => (
                <label className="field" key={k}>
                  {k === "from" ? "From" : "Through"}
                  <input
                    type="date"
                    value={filters[k] || ""}
                    onChange={(e) => change({ ...filters, [k]: e.target.value })}
                  />
                </label>
              ))}
              {result?.options.map(({ key, values }) =>
                book && key === "book" ? null : (
                  <label className="field" key={key}>
                    {labels[key]}
                    <select
                      value={filters[key] || ""}
                      onChange={(e) => change({ ...filters, [key]: e.target.value })}
                    >
                      <option value="">All</option>
                      {filters[key] && !values.some((v) => v.value === filters[key]) && (
                        <option value={filters[key]}>No matching trades</option>
                      )}
                      {values.map((v) => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ),
              )}
            </div>
            <button className="btn" onClick={() => change(book ? { book: book.id } : {})}>
              Clear filters
            </button>
          </details>
          {error ? (
            <section className="panel space-y-3">
              <p role="alert">{error}</p>
              <button className="btn" onClick={() => reload((v) => v + 1)}>
                Retry
              </button>
              {book && <StrategyPerformanceSummary analytics={book.analytics} />}
            </section>
          ) : !result || !d ? (
            <p className="panel" role="status">
              Loading journal data…
            </p>
          ) : (
            <>
              {(tab === "Overview" || tab === "Discipline") && (
                <>
                  <Overview data={d} />
                  {result.advanced ? <Scoring
                    key={result.policy.version}
                    policy={result.policy}
                    refresh={() => reload((v) => v + 1)}
                  /> : <small>Basic scoring. Custom weights and saved weekly reports require Full Path.</small>}
                </>
              )}
              {tab === "Overview" && <Comparison data={d} show={show} />}
              {tab === "Discipline" && <Rules data={d} show={show} />}
              {tab === "Performance" && (
                <div id="performance" className="space-y-4">
                  <Charts data={d} />
                  <Comparison data={d} show={show} />
                </div>
              )}
              {tab === "Trades" && (
                <>
                  {selection && (
                    <div className="inset flex items-center justify-between gap-3">
                      <b>{selection.label}</b>
                      <button className="btn" onClick={() => select(undefined)}>
                        All filtered trades
                      </button>
                    </div>
                  )}
                  <Trades rows={d.trades.filter((t) => !selection || selection.ids.has(t.id))} />
                </>
              )}
              {tab === "AI Coach" && (
                <Coaching filters={Object.fromEntries(new URLSearchParams(query))} show={show} />
              )}
              {result.advanced && tab === "Weekly Report" && <Weekly filters={Object.fromEntries(new URLSearchParams(query))} />}
              {result.advanced && tab === "Backtests" && book && <Backtests report={result} book={book.id} />}
              {tab === "Versions" && book && (
                <>
                  <section className="panel space-y-3">
                    <h2>Live results by strategy version</h2>
                    {d.versions.map((v) => (
                      <div className="inset" key={v.key}>
                        {v.key} · {v.total} trades · {pct(v.compliance)} compliance · {pct(v.winRate)} wins ·{" "}
                        {fmt(v.averageR, " R")} average · {money(v.net, v.currency)}
                      </div>
                    ))}
                    {!d.versions.length && <p>No matching trades.</p>}
                  </section>
                </>
              )}
            </>
          )}
          {tab === "Versions" && book && <SimulationHistory bookId={book.id} />}
        </>
      )}
    </div>
  );
}
