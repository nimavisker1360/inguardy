"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  Wallet,
  Clock3,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { AIUsageManagement } from "@/components/admin/AIUsageManagement";
import { AIRoutingSimulator } from "@/components/admin/AIRoutingSimulator";
import {RouterMatrix} from "@/components/admin/RouterMatrix";
import { modelRegistry } from "@/lib/ai-models";
import {
  actionKeys,
  actions,
  planned,
  type CostConfig,
  type CostPolicy,
} from "@/lib/ai-cost";
import { LocalTime } from "@/components/LocalTime";
type Row = Record<string, string | number | null>;
type Center = {
  routing: {
    flags: ReturnType<typeof import("@/server/ai/router").flags>;
    models: string[];
    policyVersion: string;
    pricingVersion: string;
  };
  zone: string;
  book: CostPolicy;
  t: {
    today: number;
    month: number;
    heldDay: number;
    heldMonth: number;
    failed: number;
    unknown: number;
    requests: number;
  };
  day: number | null;
  month: number | null;
  projected: number;
  margin: number | null;
  revenue: number;
  models: Row[];
  plans:Row[];
  shadow:Row[];
  decisions:{report:Row}[];
  recent: Row[];
  top: Row[];
  alerts: string[];
  audit: {
    revision: number;
    config:CostConfig;
    reason: string;
    createdAt: string;
    actor: string;
  }[];
};
const endpoint = "/api/admin/ai-usage/costs";
const panel =
  "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900";
const field =
  "rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-600";
const money = (n: number | null) =>
  n === null
    ? "No cap"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 6,
      });
function Table({
  title,
  rows,
  labels,
}: {
  title: string;
  rows: Row[];
  labels: Record<string, string>;
}) {
  return (
    <section className={panel}>
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length ? (
        <div className="max-h-96 overflow-auto">
          <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
            <thead>
              <tr>
                {Object.values(labels).map((l) => (
                  <th className="pe-5 pb-3 text-xs opacity-70" key={l}>
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={i}
                  className="border-t border-slate-200 dark:border-slate-700"
                >
                  {Object.keys(labels).map((k) => (
                    <td className="py-3 pe-5" key={k}>
                      {r[k] == null ? (
                        "—"
                      ) : ["cost","estimate","savings","actualLegacyCostUsd","estimatedRouterCostUsd","estimatedSavingsUsd"].includes(k) ? (
                        money(Number(r[k]))
                      ) : k === "createdAt" ? (
                        <LocalTime value={String(r[k])} />
                      ) : (
                        r[k]
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="py-4 text-sm opacity-70">
          No records in this period.
        </div>
      )}
    </section>
  );
}
export default function CostCenter() {
  const [data, set] = useState<Center>(),
    [draft, edit] = useState<CostConfig>(),
    [reason, why] = useState(""),
    [ack, confirm] = useState(false),
    [busy, wait] = useState(false),
    [msg, show] = useState(""),
    [seq, refresh] = useState(0);
  useEffect(() => {
    const signal = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: signal.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d: Center = await r.json();
        if (!signal.signal.aborted) {
          set(d);
          edit(d.book.config);
          why("");
          confirm(false);
        }
      })
      .catch(() => {
        if (!signal.signal.aborted) show("Could not load cost data.");
      });
    return () => signal.abort();
  }, [seq]);
  function patch(v: Partial<CostConfig>) {
    if (draft) edit({ ...draft, ...v });
    confirm(false);
    show("");
  }
  async function save() {
    if (!ack || !data || !draft || busy) return;
    wait(true);
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          base: data.book.revision,
          config: draft,
          reason,
          confirm: ack,
        }),
      });
      const body = await r.json();
      if (!r.ok) {
        show(body.error || "Review the settings.");
        return;
      }
      show(
        "Saved cost policy v" +
          body.revision +
          ". Daily allowances remain unchanged.",
      );
      refresh(seq + 1);
    } catch {
      show("Could not save changes. Reload to verify.");
    } finally {
      wait(false);
    }
  }
  return (
    <main
      className="mx-auto min-w-0 max-w-7xl space-y-5 text-slate-900 dark:text-slate-100"
      dir="ltr"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            AI Control Center
          </h1>
          <p className="mt-1 text-sm opacity-75">
            OpenAI · USD · {data?.zone} · Actual tokens at estimated Standard
            rates
          </p>
        </div>
        <button
          className={field + " inline-flex items-center gap-2"}
          onClick={() => {
            show("");
            refresh(seq + 1);
          }}
          disabled={busy}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </header>
      {msg && (
        <div role="status" className={panel}>
          {msg}
        </div>
      )}
      {data && draft ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [
                "Today’s cost",
                money(data.t.today),
                money(data.t.heldDay) + " held",
              ],
              [
                "Monthly cost",
                money(data.t.month),
                data.t.requests + " requests",
              ],
              [
                "Estimated monthly expense",
                money(data.projected),
                "Month to date run rate",
              ],
              [
                "Projected gross margin",
                data.margin === null ? "N/A" : data.margin.toFixed(2) + "%",
                money(data.revenue) + " projected sales",
              ],
              ["Daily budget remaining", money(data.day), "After holds"],
              [
                "Monthly budget remaining",
                money(data.month),
                money(data.t.heldMonth) + " held",
              ],
              ["Failed requests", data.t.failed, "This month"],
              [
                "Unpriced requests",
                data.t.unknown,
                "Usage missing or unknown rate",
              ],
            ].map(([l, n, h], i) => (
              <div
                key={l}
                className={
                  i === 0 ? "rounded-2xl bg-slate-950 p-5 text-white" : panel
                }
              >
                <p className="flex items-center gap-2 text-xs font-semibold opacity-80">
                  {i < 2 ? (
                    <Wallet size={16} />
                  ) : i < 6 ? (
                    <Clock3 size={16} />
                  ) : (
                    <Activity size={16} />
                  )}
                  {l}
                </p>
                <div className="my-2 break-all text-2xl font-semibold tabular-nums">
                  {n}
                </div>
                <p className="text-xs opacity-75">{h}</p>
              </div>
            ))}
          </section>
          <p className="text-xs opacity-80">
            Projection uses elapsed calendar days and active, fulfilled USD
            orders prorated by duration. Margin excludes payment fees, tax and
            other operating costs. Missing revenue or unpriced calls suppress
            the margin. Sandbox is excluded.
          </p>
          <section className={panel}>
            <h2 className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={17} />
              Budget alerts
            </h2>
            <p className="mt-2 text-sm">
              {data.alerts.join(" · ") ||
                "No active budget alerts."}
            </p>
          </section>
          <section className={panel + " space-y-2"}>
            <h2 className="font-semibold">Routing status</h2>
            <p>{data.routing.flags.shadow ? "Shadow · legacy execution" :
              data.routing.flags.enabled ? "Smart routing" : "Legacy execution"}</p>
            <p className="text-sm">Enabled text models · {data.routing.models.join(", ")}</p>
            <p className="text-sm">Vision preview · {data.routing.flags.vision ? "On" : "Off"}</p>
            <p className="text-xs opacity-75">{data.routing.policyVersion} · {data.routing.pricingVersion}</p>
            <p className="text-xs opacity-75">Estimated fallback counts link a successful attempt to a failed
              attempt on a different model with the same operation key within ten minutes.</p>
          </section>
          <Table title="Cost by subscription plan · this month" rows={data.plans} labels={{plan:"Plan",n:"Attempts",cost:"Metered cost",unknown:"Unpriced"}} />
          <Table title="Shadow savings · successful requests this month" rows={data.shadow} labels={{feature:"Feature",n:"Samples",comparable:"Comparable",cost:"Legacy · metered",estimate:"Router · estimated",savings:"Est. savings",percent:"Est. savings %"}} />
          <p className="text-sm">Only comparable samples enter totals. Legacy cost uses reported tokens and the recorded tariff. Router estimates assume the same token counts. Savings are hypothetical.</p>
          <Table title="Shadow decisions" rows={data.decisions.map(d=>d.report)} labels={{decisionTimestamp:"UTC",feature:"Feature",task:"Task",score:"Complexity",selectionReason:"Reason",legacyModel:"Legacy",hypotheticalModel:"Hypothetical",executableModel:"Executable",actualLegacyCostUsd:"Metered cost",estimatedRouterCostUsd:"Est. cost",estimatedSavingsUsd:"Est. savings",estimatedSavingsPercentage:"Est. savings %",actualResponseLatencyMs:"Latency ms",estimatedCredits:"Est. credits",actualCredits:"Charged",fallbackStatus:"Fallback",status:"Status",policyVersion:"Policy",creditPolicyRevision:"Credit revision"}} />
          <Table
            title="Model usage · month"
            rows={data.models}
            labels={{
              provider: "Provider",
              model: "Model",
              credits: "Settled credits",
              failed: "Failed attempts",
              fallbacks: "Est. fallback successes",
              n: "Requests",
              input: "Input",
              cached: "Cached",
              writes: "Cache writes",
              output: "Output",
              cost: "Est. cost",
            }}
          />
          <Table
            title="Top consumers · month"
            rows={data.top}
            labels={{
              userId: "User ID",
              n: "Requests",
              credits: "Credits",
              cost: "Est. cost",
            }}
          />
          <Table
            title="Latest requests · 60"
            rows={data.recent}
            labels={{
              createdAt: "Timestamp",
              userId: "User ID",
              plan: "Plan",
              feature: "Feature",
              status: "Action",
              credits: "Credits",
              provider: "Provider",
              model: "Model",
              providerStatus: "Provider status",
              httpStatus: "HTTP",
              input: "Input",
              cached: "Cached",
              write30: "30m writes",
              write12: "12h writes",
              output: "Output",
              reasoningTokens: "Reasoning",
              cost: "Est. cost",
            }}
          />
          <section className={panel + " space-y-4"}>
            <h2 className="text-lg font-semibold">
              Cost per user, plan &amp; feature
            </h2>
            <AIUsageManagement key={seq} />
          </section>
          <AIRoutingSimulator key={data.book.revision} />
          <section className={panel + " space-y-4"}>
            <h2 className="font-semibold">Proposed daily credits · inactive</h2>
            <p className="text-sm">
              Awaiting cost and margin approval. These values never enter live
              allowance calculations.
            </p>
            <div className="overflow-auto">
              <table className="w-full text-start text-sm">
                <thead>
                  <tr>
                    {["Plan", "30 days", "90 days", "180 days", "365 days"].map(
                      (k) => (
                        <th className="p-2 text-left" key={k}>
                          {k}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {["COACH", "FULL_PATH"].map((k) => (
                    <tr className="border-t" key={k}>
                      <th className="p-2 text-left">{k.replace("_", " ")}</th>
                      {[30, 90, 180, 365].map((n) => (
                        <td key={n} className="p-2">
                          {data.book.proposal[k + "_" + n + "D"]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className={panel + " space-y-5"}>
            <h2 className="text-lg font-semibold">
              Weighted credits &amp; safeguards · v{data.book.revision}
            </h2>
            <p className="text-sm">
              Live budgets and the shared high-cost action limit apply
              immediately. Blank means no cap. Zero blocks further requests.
              Weights apply to new purchases only. Existing terms keep their
              weights. A planned action stays locked even when assigned a
              weight. Set an absolute credit price for each model or leave it
              blank to use the base price. Failed attempts release their credits.
            </p>
            <RouterMatrix draft={draft} patch={patch}/>
            <label className="flex gap-2 font-semibold text-red-600"><input type="checkbox" checked={draft.paused ?? false} onChange={e=>patch({paused:e.target.checked})}/>Emergency stop for all new paid AI requests</label>
            <fieldset className="flex flex-wrap gap-4"><legend>Dashboard alert thresholds (includes holds)</legend>
              {([50,75,90,100] as const).map(p=>{
                const values=draft.thresholds ?? [50,75,90,100];
                return <label key={p}><input type="checkbox" checked={values.includes(p)}
                  onChange={e=>patch({thresholds:e.target.checked?[...values,p]:values.filter(n=>n!==p)})}/> {p}%</label>
              })}
            </fieldset>
            <div className="grid gap-4 md:grid-cols-3">
              {(
                [
                  ["dayUsd", "Daily budget · USD"],
                  ["monthUsd", "Monthly budget · USD"],
                  ["userDayUsd", "Daily budget per user · USD"],
                  ["userMonthUsd", "Monthly budget per user · USD"],
                  ["maxInput", "Max input tokens (conservative estimate)"],
                  ["maxOutput", "Max requested output tokens"],
                  ["maxImages", "Max images per request"],
                  ["concurrent", "Concurrent requests worldwide"],
                  ["perUserConcurrent", "Concurrent requests per user"],
                  ["expensiveDaily", "High-cost actions / user / day"],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="grid gap-2 text-sm">
                  {l}
                  <input
                    className={field + " w-full"}
                    type="number"
                    min={0}
                    step={k.endsWith("Usd") ? 0.01 : 1}
                    value={draft[k] ?? ""}
                    placeholder="No cap"
                    onChange={(e) =>
                      patch({
                        [k]:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Base credits</th>
                    {modelRegistry.map(m => <th key={m.id}>{m.displayName}</th>)}
                    <th>High cost</th><th>Daily USD</th><th>Monthly USD</th>
                  </tr>
                </thead>
                <tbody>
                  {actionKeys
                    .filter((k) => k !== "Other")
                    .map((k) => (
                      <tr
                        key={k}
                        className="border-t border-slate-200 dark:border-slate-700"
                      >
                        <td className="py-3 pe-2">
                          {actions[k]}
                          {planned.includes(k) && (
                            <span className="ms-2 text-xs text-amber-700 dark:text-amber-300">
                              Planned
                            </span>
                          )}
                        </td>
                        <td>
                          <input
                            className={field + " w-24"}
                            type="number"
                            min={1}
                            max={1000}
                            aria-label={actions[k] + " credits"}
                            value={draft.weights[k] || ""}
                            onChange={(e) =>
                              patch({
                                weights: {
                                  ...draft.weights,
                                  [k]: Number(e.target.value),
                                },
                              })
                            }
                          />
                        </td>
                        {modelRegistry.map(({id, displayName}) => (
                          <td key={id}>
                            <input className={field + " w-24"} type="number" min={1} max={1000}
                              aria-label={actions[k] + " " + displayName + " credits"}
                              placeholder={String(draft.weights[k])}
                              value={draft.modelWeights?.[k]?.[id] ?? ""}
                              onChange={e => {
                                const modelWeights = { ...draft.modelWeights };
                                const row = { ...modelWeights[k] };
                                if (e.target.value === "") delete row[id];
                                else row[id] = Number(e.target.value);
                                if (Object.keys(row).length) modelWeights[k] = row;
                                else delete modelWeights[k];
                                patch({ modelWeights });
                              }}
                            />
                          </td>
                        ))}
                        <td>
                          <input
                            aria-label={actions[k] + " high cost"}
                            type="checkbox"
                            checked={draft.expensive.includes(k)}
                            onChange={(e) =>
                              patch({
                                expensive: e.target.checked
                                  ? [...draft.expensive, k]
                                  : draft.expensive.filter((n) => n !== k),
                              })
                            }
                          />
                        </td>
                        {(["dayUsd","monthUsd"] as const).map(period=><td key={period}>
                          <input className={field+" w-28"} type="number" min={0} step={0.01} placeholder="No cap"
                            aria-label={k+" "+period} value={draft.featureBudgets?.[k]?.[period] ?? ""}
                            onChange={e=>patch({featureBudgets:{...draft.featureBudgets,[k]:{
                              ...(draft.featureBudgets?.[k] ?? {dayUsd:null,monthUsd:null}),
                              [period]: e.target.value===""? null:Number(e.target.value)
                            }}})} />
                        </td>)}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <input
              className={field + " w-full"}
              aria-label="Reason"
              placeholder="Reason for change"
              maxLength={240}
              value={reason}
              onChange={(e) => {
                why(e.target.value);
                confirm(false);
              }}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => confirm(e.target.checked)}
              />
              I confirm the cost controls. Proposed daily credits stay inactive.
            </label>
            <button
              className="rounded-lg bg-blue-700 px-5 py-2 text-sm font-semibold text-white disabled:opacity-40"
              disabled={!ack || reason.trim().length < 4 || busy}
              onClick={save}
            >
              Save cost controls
            </button>
            {msg && <p>{msg}</p>}
            <details>
              <summary className="cursor-pointer font-semibold">
                Change history
              </summary>
              {data.audit.map((v) => (
                <div className="mt-2 break-words text-sm" key={v.revision}>
                  v{v.revision} · {v.reason} · {v.actor} ·{" "}
                  <LocalTime value={v.createdAt} />
                  {v.revision!==data.book.revision&&<button type="button" className="ms-3 font-medium underline" onClick={()=>{
                    edit(v.config);why("Restore policy v"+v.revision);confirm(false);show("Review the restored draft and confirm before saving.");
                  }}>Restore as draft</button>}
                </div>
              ))}
            </details>
          </section>
        </>
      ) : (
        !msg && <p>Loading cost data…</p>
      )}
    </main>
  );
}
