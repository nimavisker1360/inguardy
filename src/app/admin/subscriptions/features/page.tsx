"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { History, ShieldCheck, ChevronLeft, Undo2, Search } from "lucide-react";
import {
  definitions,
  keys,
  enabled,
  optionsFor,
  scopes,
  diff,
  type Key,
  type Rule,
  type Scope,
  type Matrix,
  type Version,
  type Delta,
} from "@/lib/entitlements";
import { periods } from "@/lib/billing";
type Data = Version & { history: Omit<Version, "policy">[] };
type Preview = {
  ticket: string;
  changes: Delta[];
  decisions: Delta[];
  affected: { now: number; protectedTerms: number; orders: number | null };
};
const url = "/api/admin/subscriptions/features";
const button =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 hover:border-blue-500 dark:border-slate-600";
const field =
  "rounded-lg border border-slate-300 bg-white text-slate-900 px-2 py-2 text-sm dark:bg-slate-900 dark:text-white dark:border-slate-600";
const panel =
  "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900";
const primary =
  "rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50";
function label(r: Rule) {
  return r.mode === "quota"
    ? String(r.limit)
    : r.mode === "shared"
      ? "Shared AI credits"
      : r.mode;
}
export default function FeatureMatrix() {
  const [data, set] = useState<Data>(),
    [draft, change] = useState<Matrix>(),
    [env, select] = useState<Scope>("sandbox"),
    [days, term] = useState<number>(180),
    [filter, search] = useState(""),
    [reason, why] = useState(""),
    [preview, show] = useState<Preview>(),
    [restore, undo] = useState<number>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [ack, confirm] = useState(false),
    [note, notify] = useState("");
  function reset() {
    show(undefined);
    confirm(false);
    fail("");
    notify("");
  }
  useEffect(() => {
    const abort = new AbortController();
    set(undefined);
    change(undefined);
    reset();
    undo(undefined);
    why("");
    fetch(url + "?scope=" + env, { cache: "no-store", signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const row: Data = await r.json();
        if (!abort.signal.aborted) {
          set(row);
          change(row.policy);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) fail("Cannot load the feature policy.");
      });
    return () => abort.abort();
  }, [env]);
  const cols = ["FREE", "COACH_" + days + "D", "FULL_PATH_" + days + "D"];
  const edits = data && draft ? diff(data.policy, draft) : [];
  async function rollback(revision: number) {
    if (!data) return;
    wait(true);
    reset();
    try {
      const r = await fetch(url + "?scope=" + env + "&revision=" + revision, {
        cache: "no-store",
      });
      if (!r.ok) throw Error();
      const item = await r.json();
      change(item.policy);
      undo(revision);
      why("Restore version " + revision);
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch {
      fail("Could not read that revision.");
    } finally {
      wait(false);
    }
  }
  async function submit(action: "preview" | "publish") {
    if (!data || !draft || busy) return;
    wait(true);
    fail("");
    notify("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          base: data.revision,
          scope: env,
          reason,
          ...(restore ? { restore } : { policy: draft }),
          ...(action === "publish"
            ? { ticket: preview?.ticket, confirmation: ack ? env : undefined }
            : {}),
        }),
      });
      const body = await r.json();
      if (!r.ok) {
        show(undefined);
        fail(body.error ?? "Unable to save this policy.");
        return;
      }
      if (action === "preview") {
        show(body);
        confirm(false);
        return;
      }
      const current = await fetch(url + "?scope=" + env, { cache: "no-store" });
      if (!current.ok) {
        fail("Published. Reload to see the current version.");
        return;
      }
      const row: Data = await current.json();
      set(row);
      change(row.policy);
      undo(undefined);
      why("");
      reset();
      notify("Published version " + body.revision + " in " + env + ".");
    } catch {
      fail("Could not confirm the result. Reload before retrying.");
    } finally {
      wait(false);
    }
  }
  return (
    <main
      className="mx-auto max-w-7xl space-y-5 px-3 py-6 text-slate-900 dark:text-slate-100 sm:px-6"
      dir="ltr"
    >
      <Link
        className="inline-flex items-center text-sm font-medium text-blue-600 dark:text-blue-300"
        href="/admin/subscriptions"
      >
        <ChevronLeft size={16} /> Subscription Management
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Feature Matrix</h1>
          <p className="mt-1 text-sm opacity-80">
            Set access for new orders. Existing paid periods keep their original
            terms.
          </p>
        </div>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {scopes.map((s) => (
            <button
              disabled={busy}
              aria-pressed={env === s}
              className={
                "rounded-lg px-4 py-2 text-sm font-semibold capitalize " +
                (env === s
                  ? s === "sandbox"
                    ? "bg-teal-700 text-white"
                    : "bg-amber-700 text-white"
                  : "")
              }
              key={s}
              onClick={() => select(s)}
            >
              {s}
            </button>
          ))}
        </div>
      </header>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-900">
          {error}
        </p>
      )}
      {note && (
        <p role="status" className="rounded-xl bg-teal-50 p-3 text-teal-900">
          {note}
        </p>
      )}
      {data && draft && data.scope === env ? (
        <>
          <section className={panel + " space-y-3 p-4"}>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <ShieldCheck className="text-teal-600" />
              <b className="capitalize">
                {env} · v{data.revision}
              </b>
              <span>
                {restore
                  ? "Restoring v" + restore
                  : edits.length + " changes across all durations"}
              </span>
              <button
                className={button + " ms-auto"}
                onClick={() => {
                  reset();
                  undo(undefined);
                  why("");
                  change(data.policy);
                }}
                disabled={busy}
              >
                Discard edits
              </button>
            </div>
            <div className="flex flex-wrap gap-3">
              <input
                aria-label="Change reason"
                className={field + " min-w-0 flex-auto"}
                maxLength={240}
                placeholder="Reason for the audit log"
                disabled={busy}
                value={reason}
                onChange={(e) => {
                  why(e.target.value);
                  reset();
                }}
              />
              <button
                className={primary}
                disabled={!edits.length || busy || reason.trim().length < 4}
                onClick={() => submit("preview")}
              >
                Preview changes
              </button>
            </div>
            {preview && (
              <div className="space-y-3 border-t pt-3 text-sm">
                <h2 className="text-lg font-bold">
                  Preview · {preview.decisions.length} effective changes
                </h2>
                <p>
                  {preview.affected.now} free accounts affected immediately ·{" "}
                  {preview.affected.protectedTerms} current accounts protected
                  {preview.affected.orders !== null
                    ? " · " +
                      preview.affected.orders +
                      " pending orders protected"
                    : ""}
                </p>
                <div className="max-h-60 overflow-auto">
                  {preview.changes.map((d) => (
                    <p key={d.column + d.key} className="py-1">
                      <b>{d.column}</b> · {definitions[d.key].name} ·{" "}
                      {label(d.before)} → {label(d.after)}
                    </p>
                  ))}
                  {preview.decisions
                    .filter(
                      (d) =>
                        !preview.changes.some(
                          (x) => x.key === d.key && x.column === d.column,
                        ),
                    )
                    .map((d) => (
                      <p key={d.column + d.key}>
                        Dependency · {d.column} · {definitions[d.key].name} →{" "}
                        {label(d.after)}
                      </p>
                    ))}
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(e) => confirm(e.target.checked)}
                  />{" "}
                  I confirm the changes in {env}.
                </label>
                <button
                  className={primary}
                  disabled={!ack || busy}
                  onClick={() => submit("publish")}
                >
                  {restore ? "Publish rollback" : "Publish revision"}
                </button>
              </div>
            )}
          </section>
          <section className={panel + " overflow-hidden"}>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex flex-wrap gap-1">
                {periods.map((d) => (
                  <button
                    key={d}
                    aria-pressed={days === d}
                    className={
                      button + (days === d ? " bg-blue-700 text-white" : "")
                    }
                    onClick={() => term(d)}
                  >
                    {d} days
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2">
                <Search size={16} />
                <input
                  className={field}
                  placeholder="Find a feature"
                  aria-label="Find a feature"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
            </div>
            <p className="px-4 pb-3 text-xs leading-5 opacity-80">
              Free applies to all durations. Paid access expires with the term
              and falls back to Free. Daily credits follow the configured reset
              window. Planned features stay locked.
            </p>
            <div className="max-h-[65vh] overflow-auto">
              <table className="w-full min-w-[790px] text-start text-sm">
                <thead className="sticky top-0 z-10 bg-slate-100 text-left dark:bg-slate-800">
                  <tr>
                    {["Feature & limit", "Free", "Coach", "Full Path"].map(
                      (s) => (
                        <th key={s} className="p-4">
                          {s}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {keys
                    .filter((k) =>
                      (definitions[k].group + " " + definitions[k].name)
                        .toLowerCase()
                        .includes(filter.toLowerCase()),
                    )
                    .map((k) => {
                      const d = definitions[k];
                      return (
                        <tr
                          className="border-t border-slate-200 align-top dark:border-slate-700"
                          key={k}
                        >
                          <th className="w-[36%] p-4 text-start">
                            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                              {d.group} · {d.unit}
                            </div>
                            <div className="my-1 font-semibold">{d.name}</div>
                            <p className="text-xs font-normal leading-5 opacity-80">
                              {d.action}
                            </p>
                          </th>
                          {cols.map((c) => {
                            const r = draft[c][k],
                              opts = optionsFor(c, k);
                            const update = (item: Rule) => {
                              reset();
                              change({
                                ...draft,
                                [c]: { ...draft[c], [k]: item },
                              });
                            };
                            const blocked =
                              r.mode !== "disabled" && !enabled(draft[c], k);
                            return (
                              <td key={c} className="p-3">
                                <select
                                  aria-label={c + " " + d.name}
                                  disabled={
                                    busy || !!restore || opts.length === 1
                                  }
                                  className={
                                    field +
                                    " w-full capitalize disabled:opacity-60"
                                  }
                                  value={r.mode}
                                  onChange={(e) =>
                                    update(
                                      e.target.value === "quota"
                                        ? { mode: "quota", limit: r.limit ?? 1 }
                                        : {
                                            mode: e.target
                                              .value as Rule["mode"],
                                          },
                                    )
                                  }
                                >
                                  {opts.map((o) => (
                                    <option key={o} value={o}>
                                      {o === "shared"
                                        ? "Shared AI credits"
                                        : o === "quota"
                                          ? "Numeric quota"
                                          : o === "limited" && k === "radar"
                                            ? "Demo"
                                            : o}
                                    </option>
                                  ))}
                                </select>
                                {r.mode === "quota" && (
                                  <input
                                    type="number"
                                    className={field + " mt-2 w-full"}
                                    min={1}
                                    max={1000000}
                                    aria-label={c + " " + d.name + " quota"}
                                    disabled={busy || !!restore}
                                    value={r.limit || ""}
                                    onChange={(e) =>
                                      update({
                                        mode: "quota",
                                        limit: Number(e.target.value),
                                      })
                                    }
                                  />
                                )}
                                {blocked && (
                                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                                    Disabled until{" "}
                                    {d.requires
                                      .map((x) => definitions[x as Key].name)
                                      .join(" and ")}{" "}
                                    is available
                                  </p>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>
          <section className={panel + " p-5"}>
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <History size={20} /> Version history & audit log
            </h2>
            {data.history.map((h) => (
              <div
                key={h.revision}
                className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-sm"
              >
                <div className="min-w-0 break-words">
                  <b>
                    v{h.revision} · {h.reason}
                  </b>
                  <p className="text-xs opacity-75">
                    {new Date(h.createdAt).toLocaleString()} · {h.actor}
                    {h.restoredFrom
                      ? " · rollback from v" + h.restoredFrom
                      : ""}
                  </p>
                </div>
                {h.revision !== data.revision && h.revision > 0 && (
                  <button
                    className={button + " flex items-center gap-2"}
                    disabled={busy}
                    onClick={() => rollback(h.revision)}
                  >
                    <Undo2 size={16} /> Rollback to v{h.revision}
                  </button>
                )}
              </div>
            ))}
          </section>
        </>
      ) : (
        !error && <p>Loading versions…</p>
      )}
    </main>
  );
}
