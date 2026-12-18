"use client";
import { useState, useEffect } from "react";
import { LocalTime } from "../LocalTime";
import { refreshCredits } from "../AIUsageIndicator";
import type { Usage } from "@/lib/display-time";
import zones from "@/lib/time-zones.json";
const labels = { fixed: "Fixed Global Reset", rolling: "Rolling 24 Hours", monthly: "Monthly Reset" };
type Mode = keyof typeof labels;
type Policy = { revision: number; mode: Mode; zone: string; actorId: string; createdAt: string };
type Row = {
  id: string | null;
  label: string;
  today: number;
  month: number;
  success: number;
  pending: number;
  failed: number;
  tokens: string | null;
  cost: string | null;
  unknown: number;
};
type Results = {
  feature: Row[];
  users: Row[];
  plan: Row[];
  current: Policy;
  reset: string | null;
  audit: Policy[];
  first?: string;
};
type Preview = { approval: string; accounts: number; requests: number; reset: string | null; days: number };
const endpoint = "/api/admin/ai-usage";
const button = "rounded-lg border border-slate-500 px-3 py-2 text-xs font-medium disabled:opacity-40";
const field = "min-w-0 max-w-full rounded-lg bg-slate-100 p-2 dark:bg-slate-800";
function Account({ row }: { row: Row }) {
  const [data, set] = useState<Usage>(),
    [error, fail] = useState(false);
  return (
    <>
      <button
        className="underline"
        onClick={async () => {
          try {
            const r = await fetch(endpoint + "?id=" + encodeURIComponent(row.id!), { cache: "no-store" });
            if (!r.ok) throw Error();
            set(await r.json());
            fail(false);
          } catch {
            fail(true);
          }
        }}
      >
        {row.label}
      </button>
      {error && " · Retry"}
      {data && (
        <div>
          {data.planName} ·{" "}
          {data.isUnlimited ? "Unlimited" : data.remaining + " / " + data.limit + " remaining"} · Daily{" "}
          {data.dailyLimit ?? "—"} · Month used {data.usedThisMonth}{" "}
          {data.resetAt && <LocalTime value={data.resetAt} />}
        </div>
      )}
    </>
  );
}
function Table({ name, rows }: { name: string; rows: Row[] }) {
  return (
    <div className="max-w-full overflow-auto">
      <table className="w-full whitespace-nowrap text-start text-xs tabular-nums">
        <thead>
          <tr>
            {[
              name,
              "Today",
              "Month",
              "Successful",
              "Failed",
              "Pending",
              "Tokens",
              "Est. USD",
              "Unpriced",
            ].map((x) => (
              <th key={x} className="px-2 py-2 text-start">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 25).map((r) => (
            <tr key={r.id ?? r.label} className="border-t border-slate-500/30">
              <td className="p-2">{r.id ? <Account row={r} /> : r.label}</td>
              {[r.today, r.month, r.success, r.failed, r.pending, r.tokens, r.cost, r.unknown].map((n, i) => (
                <td className="p-2" key={i}>
                  {n ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-2 text-xs">No requests in this period.</p>}
    </div>
  );
}
export function AIUsageManagement() {
  const [data, set] = useState<Results>(),
    [mode, choose] = useState<Mode>("fixed"),
    [zone, select] = useState(""),
    [preview, show] = useState<Preview>();
  const [error, fail] = useState(false),
    [busy, wait] = useState(false),
    [offset, page] = useState(0),
    [q, search] = useState(""),
    [version, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    set(undefined);
    show(undefined);
    fail(false);
    fetch(endpoint + "?offset=" + offset + "&q=" + encodeURIComponent(q), { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v: Results = await r.json();
        if (active) {
          set(v);
          choose(v.current.mode);
          select(v.current.zone);
        }
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [q, offset, version]);
  async function change(approval?: string) {
    wait(true);
    fail(false);
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, zone, revision: data?.current.revision, approval }),
      });
      if (!r.ok) throw Error();
      if (approval) {
        refreshCredits();
        refresh((v) => v + 1);
      } else show(await r.json());
    } catch {
      fail(true);
      show(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <section dir="ltr" className="min-w-0 space-y-4 rounded-xl border border-slate-500/30 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">AI Usage Management</h2>
        <button className={button} disabled={busy} onClick={() => refresh((v) => v + 1)}>
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert">Could not process this request. Check the zone and refresh before retrying.</p>
      )}
      {!data && !error && <p>Loading usage…</p>}
      {data && (
        <>
          <p>
            {labels[data.current.mode]} · {data.current.zone} ·{" "}
            {data.reset ? (
              <>
                Next reset <LocalTime value={data.reset} />
              </>
            ) : (
              "Each credit returns 24 hours after use"
            )}
          </p>
          <p className="text-xs">
            Current calendar month in the policy zone. Counts include failed and pending provider requests.
            Token and cost totals include known values only.{" "}
            {data.first && (
              <>
                Tracking since <LocalTime value={data.first} />.
              </>
            )}{" "}
            Older Playbook totals appear separately above.
          </p>
          <Table name="Feature" rows={data.feature} />
          <Table name="Subscription plan" rows={data.plan} />
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              page(0);
              search(String(new FormData(e.currentTarget).get("q") ?? ""));
            }}
          >
            <input
              type="search"
              className={field}
              name="q"
              aria-label="Search usage by email"
              placeholder="Email"
              defaultValue={q}
            />
            <button className={button}>Search users</button>
          </form>
          <Table name="User · select for remaining credits" rows={data.users} />
          <div className="flex gap-2">
            <button className={button} disabled={!offset} onClick={() => page(offset - 25)}>
              Previous
            </button>
            <button className={button} disabled={data.users.length <= 25} onClick={() => page(offset + 25)}>
              Next
            </button>
          </div>
          <details className="space-y-3">
            <summary className="cursor-pointer font-semibold">Reset schedule & audit log</summary>
            <fieldset disabled={busy} className="flex flex-wrap gap-2">
              <select
                aria-label="Reset policy"
                className={field}
                value={mode}
                onChange={(e) => {
                  choose(e.target.value as Mode);
                  show(undefined);
                }}
              >
                {Object.entries(labels).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <input
                aria-label="Reset timezone"
                className={field}
                value={zone}
                list="policy-zones"
                onChange={(e) => {
                  select(e.target.value);
                  show(undefined);
                }}
              />
              <datalist id="policy-zones">
                {["UTC", ...Object.keys(zones)].map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </datalist>
              <button
                className={button}
                disabled={data.current.zone === zone && data.current.mode === mode}
                onClick={() => change()}
              >
                Preview change
              </button>
            </fieldset>
            {preview && (
              <div className="space-y-2 rounded-lg border border-amber-500 p-3">
                <strong>
                  {labels[mode]} · {zone}
                </strong>
                <p>
                  Applies immediately to all metered paid users and metered admins. Trial and unlimited access
                  stay unchanged. Existing usage is recounted in the new window. {preview.accounts} accounts
                  have {preview.requests} tracked requests in this window. Untracked legacy requests may be
                  excluded. Remaining credits can increase or decrease.
                </p>
                <p>
                  {mode === "monthly"
                    ? "One monthly pool equal to the daily allowance × days in the month (" +
                      preview.days +
                      " this month). The whole balance is available immediately."
                    : mode === "rolling"
                      ? "Each request expires separately after 24 hours. The first tracked expiry is shown."
                      : "All accounts reset at midnight in the selected zone."}
                </p>
                <p>
                  Next reset ·{" "}
                  {preview.reset ? (
                    <>
                      <LocalTime value={preview.reset} /> · {preview.reset}
                    </>
                  ) : (
                    "24 hours after first use"
                  )}
                </p>
                <button className={button} disabled={busy} onClick={() => change(preview.approval)}>
                  Confirm policy change
                </button>
              </div>
            )}
            {data.audit.map((r) => (
              <p key={r.revision} className="break-words text-xs">
                #{r.revision} · <LocalTime value={r.createdAt} /> · {labels[r.mode]} · {r.zone} · Admin{" "}
                {r.actorId}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
