"use client";
import { useCallback, useEffect, useState } from "react";
import { useClock } from "@/components/LocalTime";
import type { runTest } from "@/server/payments/whop-sandbox/testing";
import { ReceiptDetails } from "@/components/subscription/ReceiptDetails";
import {
  type Comparison,
  chains,
  unavailable,
  targeted,
  scenarios,
  suite,
  adjustments,
} from "@/lib/sandbox-scenarios";
import type { SandboxStore } from "@/server/payments/whop-sandbox/store";
import Link from "next/link";
import {
  AdminCard,
  inputClass,
  tableClass,
  TableWrap,
  tdClass,
  thClass,
} from "@/components/admin/AdminUI";
type Plan = { tier: string; days: number; price: number; slug: string };
type Report = {
  ready: boolean;
  testers: { id: string; email: string }[];
  selected?: string;
  access: string[];
  center: ReturnType<SandboxStore["center"]> | null;
  plans: Plan[];
  diagnostics: { name: string; detail: string; updated: number }[];
  launches: (Plan & { created: number })[];
  receipts: (Plan & {
    payment: string;
    status: string;
    started: number | null;
    expires: number | null;
    refund: number;
    total: number | null;
    tax: number | null;
    updated: number;
  })[];
  events: {
    kind: string;
    state: string;
    received: number;
    error: string | null;
    payment: string;
  }[];
};
const api = "/api/admin/payments/whop-sandbox";
const button =
  "rounded-lg bg-blue-600 px-4 py-2 font-semibold text-sm text-white hover:bg-blue-500 disabled:opacity-50";
const name = (tier: string) =>
  tier === "COACH" ? "Inguardy Coach" : "Inguardy Full Path";
type TestReport = ReturnType<typeof runTest>;
function History({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}) {
  return (
    <section className="grid min-w-0 gap-3">
      <h3 className="font-semibold">{title}</h3>
      {rows.length ? (
        <TableWrap>
          <table className={tableClass}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c} className={thClass}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((v, j) => (
                    <td key={j} className={tdClass}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : (
        <AdminCard className="text-sm text-slate-400">No entries yet</AdminCard>
      )}
    </section>
  );
}
export default function Sandbox() {
  const { format, pref } = useClock();
  const date = (n: number | null) => (n ? format(n) : "—");
  const [reports, setReports] = useState<TestReport[]>([]);
  const [testName, setTestName] = useState<string>(suite[0]);
  const [payment, setPayment] = useState("");
  const [data, setData] = useState<Report>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [tier, choose] = useState("COACH"),
    [days, select] = useState(30);
  const [link, setLink] = useState<{ url: string }>();
  const [tester, setTester] = useState("");
  const [scenario, setScenario] = useState<string>(scenarios[0]);
  const [comparison, showComparison] = useState<Comparison>();
  const [estimate, setEstimate] = useState<Comparison>();
  const [estimateError, setEstimateError] = useState("");
  const [result, setResult] = useState("");
  const refresh = useCallback(async () => {
    const target =
      tester || new URLSearchParams(location.search).get("tester") || "";
    const res = await fetch(api + "?tester=" + encodeURIComponent(target), {
      cache: "no-store",
    });
    if (!res.ok) throw Error("Cannot read Sandbox history");
    setData(await res.json());
  }, [tester]);
  useEffect(() => {
    const load = () =>
      refresh().catch(() => fail("Cannot read Sandbox history"));
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [refresh]);
  const plan = data?.plans?.find((p) => p.tier === tier && p.days === days);
  async function run(action: "test" | "checkout" | "refresh") {
    wait(true);
    fail("");
    if (action === "checkout") setLink(undefined);
    try {
      if (action !== "refresh") {
        const r = await fetch(api, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            action === "test" ? { action } : { action, slug: plan?.slug },
          ),
        });
        const result = await r.json();
        if (!r.ok) fail(result.error || "Sandbox request failed");
        else if (action === "checkout") setLink(result);
      }
      await refresh();
    } catch {
      fail("Sandbox unavailable. Refresh to retry.");
    } finally {
      wait(false);
    }
  }
  async function command(body: Record<string, unknown>) {
    if (!data?.selected || busy) return;
    wait(true);
    fail("");
    setResult("");
    showComparison(undefined);
    setLink(undefined);
    try {
      const res = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, userId: data.selected }),
      });
      const payload = await res.json();
      if (!res.ok) throw Error(payload.error || "Action unavailable");
      if (payload.comparison) showComparison(payload.comparison);
      if (payload.reports) setReports(payload.reports);
      if (payload.url) setLink(payload);
      setResult(
        payload.result ??
          (payload.url
            ? "Checkout ready · open the Whop Sandbox link below"
            : "Updated"),
      );
      await refresh();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Sandbox unavailable");
    } finally {
      wait(false);
    }
  }
  const c = data?.center;
  const target = c?.payments.find((p) => (p.payment ?? p.launch) === payment);
  const needsTarget = targeted(scenario);
  const reason = (x: string) =>
    target && !targeted(x)
      ? "Clear the payment selection to simulate a new order."
      : x === "Plan Upgrade" && c?.term?.tier === "FULL_PATH"
        ? "An active Full Path plan cannot be upgraded."
        : unavailable(x, target);
  const blocked = reason(scenario);
  const slug = target ? target.tier + "_" + target.days + "D" : undefined;
  const selected = data?.selected;
  useEffect(() => {
    const controller = new AbortController();
    if (!needsTarget || blocked || !slug || !selected) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(api, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "simulate",
            userId: selected,
            scenario,
            slug,
            payment,
            estimate: true,
          }),
        });
        const payload = await res.json();
        if (!res.ok)
          throw Error(payload.error || "Cannot estimate the access change.");
        if (!controller.signal.aborted) {
          setEstimate(payload.comparison);
          setEstimateError("");
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setEstimate(undefined);
          setEstimateError(
            e instanceof Error ? e.message : "Estimate unavailable",
          );
        }
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    needsTarget,
    blocked,
    slug,
    selected,
    scenario,
    payment,
    target?.status,
    target?.refund,
    c?.summary.end,
  ]);
  const ready =
    estimate &&
    estimate.payment === payment &&
    estimate.scenario === scenario &&
    estimate.before.status === target?.status &&
    estimate.before.refunded === target.refund &&
    estimate.before.end === c?.summary.end
      ? estimate
      : null;
  function change() {
    setEstimate(undefined);
    setEstimateError("");
    showComparison(undefined);
    setResult("");
  }
  function compare(x: Comparison, prior: boolean) {
    return (
      <section
        data-testid={prior ? "estimate" : "comparison"}
        className="min-w-0 rounded-xl border border-slate-400/30 p-3 text-sm [overflow-wrap:anywhere]"
      >
        <h4 className="font-bold">
          {prior ? "Estimated access change" : "Before / After"} · {x.scenario}
        </h4>
        <p>Selected payment · {x.payment}</p>
        <p>
          Current status · {x.before.status} · Refund amount $
          {((x.after.refunded - x.before.refunded) / 100).toFixed(2)}
        </p>
        <p>
          {x.preview
            ? "Preview only · Changes will not be saved"
            : x.scenario === "Duplicate Webhook"
              ? "Replay · Only audit records are saved"
              : "Internal simulation · Changes saved to tester only"}
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {[x.before, x.after].map((s, i) => (
            <div key={i} className="rounded-lg bg-slate-400/10 p-3">
              <strong>
                {i ? "After" : "Before"} · {s.status} {s.resolution}
              </strong>
              <p>
                Refunded ${(s.refunded / 100).toFixed(2)} · Credit $
                {(s.credit / 100).toFixed(2)}
              </p>
              <p>
                Period · {date(s.start)} – {date(s.expires)}
              </p>
              <p>Current period end · {date(s.periodEnd)}</p>
              <p>
                Total access · {date(s.end)} · {s.remaining} days ·{" "}
                {s.scheduled} scheduled
              </p>
            </div>
          ))}
        </div>
      </section>
    );
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(reports, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "inguardy-sandbox-tests.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const last = data?.events?.[0],
    connection = data?.diagnostics?.find((d) => d.name === "API");
  return (
    <div className="grid min-w-0 gap-5" dir="ltr">
      <div className="sticky top-0 z-10 rounded-lg bg-amber-300 px-4 py-3 text-center text-sm font-extrabold tracking-wider text-slate-950">
        SANDBOX MODE {"\u2014"} NO REAL MONEY
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link className="text-sm text-blue-400" href="/admin/payments">
            ← Payments
          </Link>
          <h2 className="mt-1 text-2xl font-semibold">Whop Sandbox</h2>
        </div>
        <button
          className={button}
          disabled={busy}
          onClick={() => run("refresh")}
        >
          Refresh
        </button>
      </div>
      {error && (
        <p role="alert" className="text-red-400">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p>Loading…</p>
      ) : !data.ready ? (
        <AdminCard>Sandbox is disabled or missing server settings.</AdminCard>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <AdminCard>
              <h3 className="font-semibold">Sandbox API</h3>
              <p className="my-3 text-sm" aria-live="polite">
                {connection?.detail ?? "Configured · not tested"}{" "}
                {connection &&
                  " · " +
                    date(connection.updated) +
                    (pref.ready ? " " + pref.timeZone : "")}
              </p>
              <button
                className={button}
                disabled={busy}
                onClick={() => run("test")}
              >
                Test connection
              </button>
            </AdminCard>
            <AdminCard>
              <h3 className="font-semibold">Webhook</h3>
              <p className="my-3 text-sm">
                {last
                  ? last.kind +
                    " · " +
                    last.state +
                    " · " +
                    date(last.received) +
                    (pref.ready ? " " + pref.timeZone : "")
                  : "Signing secret configured · awaiting a signed delivery"}
              </p>
              <code className="break-all text-xs text-slate-400">
                POST https://inguardy.com/api/webhooks/whop/sandbox
              </code>
            </AdminCard>
          </div>
          <AdminCard className="grid min-w-0 gap-4">
            <h3 className="text-lg font-semibold">Sandbox Testing Center</h3>
            <label className="grid min-w-0 gap-2 text-sm">
              Sandbox Tester
              <select
                className={inputClass + " min-w-0 w-full"}
                value={data.selected ?? ""}
                disabled={busy || !data.testers.length}
                onChange={(e) => {
                  change();
                  setTester(e.target.value);
                  setPayment("");
                  setReports([]);
                  setResult("");
                  showComparison(undefined);
                  setLink(undefined);
                  setData(undefined);
                }}
              >
                {data.testers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email}
                  </option>
                ))}
              </select>
            </label>
            {!c && (
              <Link className="text-blue-400" href="/admin/users">
                Enable a tester in Users
              </Link>
            )}
            {c && (
              <>
                <div className="grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    Active subscription
                    <p className="mt-1 font-bold text-emerald-400">
                      {c.term
                        ? name(c.term.tier) +
                          " · " +
                          c.summary.remainingDays +
                          " days left"
                        : "None"}
                    </p>
                  </div>
                  <div>
                    Current period starts<p>{date(c.term?.started ?? null)}</p>
                  </div>
                  <div>
                    Current period ends<p>{date(c.summary.periodEnd)}</p>
                  </div>
                  <div>
                    Expires on · Total access
                    <p className="font-semibold">{date(c.summary.end)}</p>
                  </div>
                  <div>
                    Scheduled renewals<p>{c.summary.renewals.length}</p>
                  </div>
                  <div>
                    Next plan
                    <p>
                      {c.summary.next
                        ? name(c.summary.next.tier) +
                          " · " +
                          date(c.summary.next.started)
                        : "—"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {data.access.map((x) => (
                    <span
                      key={x}
                      className="rounded-lg bg-emerald-500/10 px-2 py-1 text-xs text-emerald-400"
                    >
                      {x}
                    </span>
                  ))}
                </div>
                <div className="text-sm">
                  Sandbox Time Simulation · {date(c.now)} ·{" "}
                  {pref.ready ? pref.timeZone : "…"}
                </div>
                <div className="flex flex-wrap gap-2">
                  {[1, 7, 30, "expire", "reset"].map((days) => (
                    <button
                      key={days}
                      disabled={busy}
                      className={button + " !bg-slate-700"}
                      onClick={() => command({ action: "clock", days })}
                    >
                      {days === "expire"
                        ? "Expire Subscription"
                        : days === "reset"
                          ? "Reset Simulation Clock"
                          : "Advance " + days + (days === 1 ? " Day" : " Days")}
                    </button>
                  ))}
                  <button
                    disabled={busy}
                    className={button + " !bg-red-800"}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Reset the Sandbox ledger and mock credits for " +
                            data.testers.find((u) => u.id === data.selected)
                              ?.email +
                            "? Test history stays in the audit log.",
                        )
                      )
                        void command({ action: "reset", confirm: true });
                    }}
                  >
                    Reset Sandbox State
                  </button>
                </div>
                <section className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-slate-400/30 p-4">
                  <h3 className="font-bold">Automated Test</h3>
                  <p className="text-sm">
                    Each test runs in a fresh in-memory ledger. Chains use
                    30-day plans. Tester data stays unchanged.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="Automated test"
                      className={inputClass + " max-w-full sm:max-w-xs"}
                      value={testName}
                      onChange={(e) => setTestName(e.target.value)}
                    >
                      {suite.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                    <button
                      disabled={busy}
                      className={button}
                      onClick={() =>
                        command({ action: "automation", name: testName })
                      }
                    >
                      Run Selected Test
                    </button>
                    <button
                      disabled={busy}
                      className={button}
                      onClick={() => command({ action: "automation" })}
                    >
                      Run All Tests
                    </button>
                    <button
                      disabled={busy || !reports.length}
                      className={button + " !bg-slate-700"}
                      onClick={download}
                    >
                      Export Test Report
                    </button>
                  </div>
                  {!!reports.length && (
                    <div className="grid min-w-0 gap-2 text-sm">
                      <strong role="status">
                        {reports.filter((t) => t.status === "PASS").length} /{" "}
                        {reports.length} passed
                      </strong>
                      {reports.map((t) => (
                        <details
                          key={t.name}
                          className="min-w-0 rounded-lg border border-slate-400/30 p-3 [overflow-wrap:anywhere]"
                        >
                          <summary className="cursor-pointer">
                            <b
                              className={
                                t.status === "PASS"
                                  ? "text-emerald-600"
                                  : "text-amber-600"
                              }
                            >
                              {t.status}
                            </b>{" "}
                            · {t.name} · {t.ms} ms · View Test Details
                          </summary>
                          <p className="mt-2">Expected · {t.expected}</p>
                          <p>Actual · {t.actual}</p>
                          {(
                            [
                              ["Before", t.before],
                              ["After", t.after],
                            ] as const
                          ).map(([label, x]) => (
                            <p key={label}>
                              {label} · {x.plan} · {x.remainingDays} days ·{" "}
                              {date(x.accessEnd)} · {x.scheduled} scheduled · $
                              {(x.creditCents / 100).toFixed(2)} credit
                            </p>
                          ))}
                          <p>Payment ID · {t.paymentId ?? "—"}</p>
                          <p>Order ID · {t.orderId ?? "—"}</p>
                          <p>Executed · {date(t.at)}</p>
                        </details>
                      ))}
                    </div>
                  )}
                </section>
                <h3 className="font-bold">Internal Mock Simulation</h3>
                <p className="text-sm">
                  Choose the plan below for new orders. Adjustments change only
                  the selected mock payment. Whop Sandbox payments use a
                  temporary preview that is rolled back.
                </p>
                <label className="grid min-w-0 grid-cols-1 gap-2 text-sm">
                  Select Payment for Refund or Dispute
                  <select
                    className={
                      inputClass + " w-full min-w-0 max-w-full truncate"
                    }
                    value={target?.payment ?? target?.launch ?? ""}
                    onChange={(e) => {
                      change();
                      setPayment(e.target.value);
                      const item = c.payments.find(
                        (p) => (p.payment ?? p.launch) === e.target.value,
                      );
                      setScenario(
                        !item
                          ? "Successful Payment"
                          : item.status === "disputed"
                            ? "Dispute Won"
                            : item.status === "refunded"
                              ? "Duplicate Refund"
                              : "Full Refund",
                      );
                    }}
                  >
                    <option value="">New order · no payment selected</option>
                    {c.payments
                      .filter((p) => p.payment || p.launch)
                      .map((p) => (
                        <option
                          key={p.payment ?? p.launch}
                          value={p.payment ?? p.launch}
                        >
                          {p.tier} · {p.source} ·{" "}
                          {date(p.details.actual ?? p.created)} · {p.status} ·{" "}
                          {p.payment}
                        </option>
                      ))}
                  </select>
                </label>
                {target && (
                  <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                    <p>Payment ID · {target.payment}</p>
                    <p>Order ID · {target.launch}</p>
                    <p>
                      {target.source} · {target.status} · {target.resolution} ·
                      ${(target.refundable / 100).toFixed(2)} refundable
                    </p>
                    {target.refundEvent && (
                      <p>
                        Refund event · {target.refundEvent.id}{" "}
                        {target.refundEvent.reference &&
                          " · Refund ID · " + target.refundEvent.reference}
                      </p>
                    )}
                    <ReceiptDetails data={target.details} />
                    {[
                      "cancelled",
                      "expired",
                      "failed",
                      "declined",
                      "insufficient",
                    ].includes(target.status) && (
                      <p>
                        This checkout has ended. Retry with a new order from the
                        tester account.
                      </p>
                    )}
                    <button
                      className={button + " mt-2"}
                      title={reason("Duplicate Webhook")}
                      disabled={busy || !!reason("Duplicate Webhook")}
                      onClick={() =>
                        command({
                          action: "simulate",
                          scenario: "Duplicate Webhook",
                          slug: target.tier + "_" + target.days + "D",
                          payment: target.payment,
                        })
                      }
                    >
                      Replay Existing Webhook ×10
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid min-w-0 max-w-full grid-cols-1 gap-2 text-sm">
                    Internal simulation
                    <select
                      className={
                        inputClass + " min-w-0 w-full max-w-full truncate"
                      }
                      value={scenario}
                      onChange={(e) => {
                        change();
                        setScenario(e.target.value);
                      }}
                    >
                      {[
                        ...new Set([...scenarios, ...adjustments, ...chains]),
                      ].map((x) => (
                        <option
                          key={x}
                          value={x}
                          title={reason(x) || x}
                          disabled={!!reason(x)}
                        >
                          {x === "Full Refund" && target?.status === "partial"
                            ? "Refund Remaining Amount"
                            : x}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className={button}
                    title={blocked}
                    disabled={
                      busy || !plan || !!blocked || (needsTarget && !ready)
                    }
                    onClick={() =>
                      command({
                        action: "simulate",
                        payment: needsTarget ? target?.payment : undefined,
                        scenario,
                        slug: plan?.slug,
                      })
                    }
                  >
                    {needsTarget &&
                    (ready?.preview ||
                      (target?.source === "Whop Sandbox" &&
                        scenario !== "Duplicate Webhook"))
                      ? "Preview only"
                      : "Run simulation"}
                  </button>
                  <button
                    className={button + " !bg-teal-700"}
                    disabled={busy || !plan}
                    onClick={() =>
                      command({ action: "hosted", slug: plan?.slug })
                    }
                  >
                    Whop Sandbox Payment · tester checkout
                  </button>
                </div>
                {blocked && <p role="status">{blocked}</p>}
                <details className="min-w-0 text-xs">
                  <summary className="cursor-pointer">
                    Unavailable actions · reasons
                  </summary>
                  {[...new Set([...scenarios, ...adjustments]), ...chains]
                    .filter(reason)
                    .map((x) => (
                      <p className="my-1" key={x} title={reason(x)}>
                        {x} · {reason(x)}
                      </p>
                    ))}
                </details>
                {needsTarget &&
                  !blocked &&
                  !comparison &&
                  (ready ? (
                    compare(ready, true)
                  ) : (
                    <p>{estimateError || "Estimating changes…"}</p>
                  ))}
                {comparison && compare(comparison, false)}
                {result && (
                  <p role="status" className="text-sm text-teal-400">
                    {result}
                  </p>
                )}
                <History
                  title="Tester payments"
                  columns={[
                    "Source",
                    "Plan",
                    "Original USD",
                    "Discount",
                    "Subtotal",
                    "Tax USD",
                    "Paid USD",
                    "Actual payment",
                    "Simulated purchase",
                    "Used credit",
                    "Refunded",
                    "Refundable",
                    "Status",
                    "Start",
                    "End",
                    "Payment ID",
                    "Order ID",
                    "Credit sources",
                  ]}
                  rows={c.payments.map((p) => [
                    p.source,
                    p.tier + " · " + p.days,
                    (p.original / 100).toFixed(2),
                    p.details.discount.toFixed(2),
                    p.details.subtotal.toFixed(2),
                    p.details.tax?.toFixed(2) ?? "—",
                    p.details.total?.toFixed(2) ?? "—",
                    date(p.details.actual),
                    date(p.details.simulated ?? null),
                    p.started ? (p.credit / 100).toFixed(2) : "—",
                    (p.refund / 100).toFixed(2),
                    (p.refundable / 100).toFixed(2),
                    [p.status, p.resolution, p.converted ? "converted" : ""]
                      .filter(Boolean)
                      .join(" · "),
                    date(p.started),
                    date(p.expires),
                    p.payment ?? "—",
                    p.launch,
                    (p.spends as { original: string; cents: number }[])
                      .map(
                        (x) =>
                          x.original +
                          (x.cents < 0
                            ? " (legacy)"
                            : " · " + (x.cents / 100).toFixed(2)),
                      )
                      .join(", ") || "—",
                  ])}
                />
                <History
                  title="Duplicate deliveries"
                  columns={[
                    "State",
                    "Source",
                    "Event ID",
                    "Payment ID",
                    "Count",
                    "Last received",
                  ]}
                  rows={c.duplicates.map((d) => [
                    "Ignored",
                    d.source,
                    d.event,
                    d.payment,
                    d.attempts,
                    date(d.received),
                  ])}
                />
                <History
                  title="Tester webhook log"
                  columns={[
                    "Source",
                    "Received",
                    "Event",
                    "Event ID",
                    "Payment",
                    "State",
                    "Error",
                  ]}
                  rows={(
                    c.events as {
                      source: string;
                      received: number;
                      id: string;
                      kind: string;
                      payment: string;
                      state: string;
                      error: string;
                    }[]
                  ).map((e) => [
                    e.source,
                    date(e.received),
                    e.kind,
                    e.id,
                    e.payment,
                    e.state,
                    e.error ?? "—",
                  ])}
                />
                <History
                  title="AI usage · Mock"
                  columns={["Feature", "Requests", "Last request"]}
                  rows={(
                    c.usage as {
                      feature: string;
                      requests: number;
                      updated: number;
                    }[]
                  ).map((u) => [u.feature, u.requests, date(u.updated)])}
                />
                <details>
                  <summary className="cursor-pointer text-sm">
                    Tester audit trail
                  </summary>
                  <History
                    title="Archived test payments"
                    columns={[
                      "Time",
                      "Source",
                      "Plan",
                      "Days",
                      "USD",
                      "Status",
                      "Payment",
                    ]}
                    rows={(
                      c.archive as {
                        created: number;
                        source: string;
                        tier: string;
                        days: number;
                        price: number;
                        status: string;
                        payment: string;
                      }[]
                    ).map((r) => [
                      date(r.created),
                      r.source,
                      r.tier,
                      r.days,
                      r.price,
                      r.status,
                      r.payment ?? "—",
                    ])}
                  />
                  <History
                    title="Admin actions"
                    columns={["Time", "Action", "Actor", "Ledger"]}
                    rows={(
                      c.audit as {
                        created: number;
                        action: string;
                        actor: string;
                        owner: string;
                      }[]
                    ).map((a) => [
                      date(a.created),
                      a.action,
                      a.actor,
                      a.owner.slice(0, 10),
                    ])}
                  />
                </details>
              </>
            )}
          </AdminCard>
          <AdminCard className="grid gap-4">
            <h3 className="font-semibold">
              Whop Sandbox · independent admin checkout
            </h3>
            <p className="text-xs">
              Applicable taxes may be added at checkout depending on your
              billing location.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-2 text-sm">
                Plan
                <select
                  className={inputClass}
                  disabled={busy}
                  value={tier}
                  onChange={(e) => {
                    choose(e.target.value);
                    setLink(undefined);
                  }}
                >
                  {["COACH", "FULL_PATH"].map((t) => (
                    <option value={t} key={t}>
                      {name(t)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-2 text-sm">
                Duration
                <select
                  className={inputClass}
                  disabled={busy}
                  value={days}
                  onChange={(e) => {
                    select(Number(e.target.value));
                    setLink(undefined);
                  }}
                >
                  {[30, 90, 180, 365].map((d) => (
                    <option key={d} value={d}>
                      {d} days
                    </option>
                  ))}
                </select>
              </label>
              <button
                className={button}
                disabled={busy || !plan}
                onClick={() => run("checkout")}
              >
                {plan
                  ? "Create test checkout · $" + plan.price + " USD"
                  : "Unavailable"}
              </button>
            </div>
            {link && (
              <div className="grid gap-3 text-sm">
                <a
                  className="w-fit font-semibold text-blue-400 underline"
                  target="_blank"
                  rel="noreferrer"
                  href={link.url}
                >
                  Open Whop Sandbox ↗
                </a>
              </div>
            )}
            <p className="text-sm text-slate-400">
              Use test cards only. A verified success webhook starts the
              simulation. Return links grant nothing. Repeat with the same
              Sandbox buyer and plan to test renewal. No live access, AI credits
              or revenue.
            </p>
          </AdminCard>
          <p className="text-xs text-slate-400">
            Times in {pref.timeZone} · Latest 100 receipts and events ·
            Refreshes every 15 seconds
          </p>
          <History
            title="Whop Sandbox · transactions and subscriptions"
            columns={[
              "Updated",
              "Payment",
              "Plan",
              "Days",
              "Subtotal USD",
              "Tax USD",
              "Total Paid USD",
              "Payment status",
              "Refund USD",
              "Simulation",
              "Starts",
              "Expires",
            ]}
            rows={data.receipts.map((r) => [
              date(r.updated),
              r.payment,
              name(r.tier),
              r.days,
              r.price,
              r.tax == null ? "—" : (r.tax / 100).toFixed(2),
              r.total == null ? "—" : (r.total / 100).toFixed(2),
              r.status,
              (r.refund / 100).toFixed(2),
              r.status === "refunded"
                ? "Revoked"
                : !r.started || !r.expires
                  ? "Not activated"
                  : r.expires <= Date.now()
                    ? "Expired"
                    : r.started > Date.now()
                      ? "Renewal scheduled"
                      : "Active",
              date(r.started),
              date(r.expires),
            ])}
          />
          <History
            title="Whop Sandbox · webhook deliveries"
            columns={["Received", "Event", "Payment", "Status", "Error"]}
            rows={data.events.map((e) => [
              date(e.received),
              e.kind,
              e.payment,
              e.state,
              e.error ?? "—",
            ])}
          />
          <History
            title="Connection and errors"
            columns={["Updated", "Source", "Latest result"]}
            rows={data.diagnostics.map((d) => [
              date(d.updated),
              d.name,
              d.detail,
            ])}
          />
          <History
            title="Recent test checkouts"
            columns={["Created", "Plan", "Days", "USD"]}
            rows={data.launches.map((l) => [
              date(l.created),
              name(l.tier),
              l.days,
              l.price,
            ])}
          />
        </>
      )}
    </div>
  );
}
