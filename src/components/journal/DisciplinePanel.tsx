"use client";
import {LocalTime} from "@/components/LocalTime";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, AlertCircle, MinusCircle, ArrowRight, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useChecks, request } from "./ChecklistShared";
import { failed, percentage, type Rule, type Run, type Summary } from "@/lib/checklists/run";
import type { CandidateTrade, Plan, FrozenTemplate } from "@/lib/checklists/discipline";
import "@/app/journal/playbooks/playbooks.css";
import "@/app/journal/checklists/checklists.css";

function date(value?: string | Date | null) {
  return value ? <LocalTime value={value}/> : "—";
}
function description(r: Summary) {
  return [r.playbookName || r.templateName, r.symbol, r.direction, r.timeframe].join(
    " · ",
  );
}
async function attach(trade: string, r: Summary, reason?: string) {
  const response = await fetch("/api/journal/trades/" + trade + "/discipline", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ checkId: r.id, revision: r.revision, confirm: true, reason }),
  });
  if (!response.ok) throw Error((await response.json()).message);
  const path = "/journal/" + encodeURIComponent(trade);
  // A fragment-only navigation leaves the old trade, report link and checklists mounted.
  if (window.location.pathname === path) {
    window.location.reload();
  } else {
    window.location.assign(path + "#discipline");
  }
}
type Match = CandidateTrade & { source: string; account: { name: string }; reviewType: string };
export function MatchTrades({ run }: { run: Run }) {
  const { c } = useChecks();
  const [items, list] = useState<Match[]>([]),
    [id, select] = useState(""),
    [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(run.reason || "");
  useEffect(() => {
    request<{ trades: Match[] }>("/runs?suggest=" + run.id)
      .then((data) => list(data.trades))
      .catch(() => toast.error("Could not load matching trades"));
  }, [run.id]);
  if (!items.length) return null;
  return (
    <div className="panel space-y-3">
      <h2>{c("matches")}</h2>
      <p className="muted">{c("explainMatch")}</p>
      <label className="field">
        {c("selectTrade")}
        <select value={id} onChange={(e) => select(e.target.value)}>
          <option value="">—</option>
          {items.map((t) => (
            <option key={t.id} value={t.id}>
              {t.account.name} · {t.source} · {t.symbol} · {t.direction} · {t.timeframe || "—"} ·{" "}
              {date(t.openedAt)} · {c(t.reviewType)} · #{t.id.slice(-6)}
            </option>
          ))}
        </select>
      </label>
      {id && (
        <>
          <p className="muted">{c("disclaimerTiming")}</p>
          <label className="field">
            {c("reason")}
            <textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              if (!confirm(c("commitLink"))) return;
              setBusy(true);
              try {
                await attach(id, run, reason);
              } catch (e) {
                toast.error((e as Error).message);
                setBusy(false);
              }
            }}
          >
            {c("confirmLink")}
          </button>
        </>
      )}
    </div>
  );
}
type LegacyReview = {
  strategyId: string | null;
  strategyNameSnapshot: string | null;
  strategyVersion: number | null;
  strategySnapshot: Plan | null;
  ruleReviews: { ruleTitleSnapshot: string; status: string; note: string | null }[];
};
type Detail = {
  run: Run | null;
  candidates: Summary[];
  review: LegacyReview | null;
  risk: number | null;
  realized: number | null;
  net: number | null;
  currency: string;
  openedAt: string | null;
  checklists: {
    titleSnapshot: string;
    templateVersion: number | null;
    stage: string | null;
    answers: {
      titleSnapshot: string;
      checked: boolean;
      answeredAt: string | null;
      note: string | null;
      isCriticalSnapshot: boolean;
    }[];
  }[];
};
type Props = { tradeId: string; symbol: string; accountId: string; direction: string; stamp?: string };
function legacyRules(data: Detail) {
  const rows: Rule[] = [];
  const push = (
    title: string,
    source: string,
    answer: Rule["answer"],
    note: string | null,
    critical = false,
  ) =>
    rows.push({
      title,
      sources: [source],
      note: note || "",
      isCritical: critical,
      isRequired: critical,
      answer,
      expectedAnswer: "YES",
      allowNA: false,
    });
  const review = data.review;
  if (review)
    for (const r of review.ruleReviews)
      push(
        r.ruleTitleSnapshot,
        review.strategyNameSnapshot || "Playbook",
        r.status === "FOLLOWED"
          ? "YES"
          : r.status === "VIOLATED"
            ? "NO"
            : r.status === "NOT_APPLICABLE"
              ? "NA"
              : null,
        r.note,
      );
  for (const t of data.checklists)
    for (const r of t.answers)
      push(
        r.titleSnapshot,
        t.titleSnapshot + (t.templateVersion ? " · v" + t.templateVersion : ""),
        r.checked ? "YES" : r.answeredAt ? "NO" : null,
        r.note,
        r.isCriticalSnapshot,
      );
  return rows;
}
export function DisciplinePanel({ tradeId, symbol, accountId, direction, stamp }: Props) {
  const { c } = useChecks();
  const [data, load] = useState<Detail>(),
    [id, select] = useState(""),
    [reason, explain] = useState(""),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/journal/trades/" + tradeId + "/discipline", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = await r.json();
        if (alive) load(d);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [tradeId, stamp]);
  if (!data) return <p>{c(error ? "error" : "loading")}</p>;
  const { run, review, candidates } = data;
  const selected = candidates.find((r) => r.id === id);
  const plan = (run?.strategySnapshot as Plan | null) ?? review?.strategySnapshot;
  const strategy = run?.playbookId || review?.strategyId;
  const rows = run?.rules || legacyRules(data);
  const yes = rows.filter((r) => r.answer && r.answer !== "NA" && !failed(r)).length;
  const no = rows.filter(failed).length;
  const critical = rows.filter((r) => r.isCritical);
  const money = (n: number | null) =>
    n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " " + data.currency;
  const checks = (run?.checklistSnapshot || []) as FrozenTemplate[];
  const metrics = [
    ["checkStatus", run ? c(run.status) : "—"],
    ["planVersion", run?.strategyVersion || review?.strategyVersion || "—"],
    ["completion", run ? percentage(run.completion) : "—"],
    ["compliance", percentage(run ? run.compliance : yes + no ? (100 * yes) / (yes + no) : null)],
    ["followed", yes],
    ["violated", no],
    ["unchecked", rows.filter((r) => !r.answer).length],
    [
      "criticalStatus",
      critical.length
        ? critical.filter(failed).length + " / " + critical.length + " · " + c("violated")
        : "—",
    ],
    ["plannedRisk", plan?.riskPerTrade == null ? "—" : plan.riskPerTrade + "%"],
    ["actualRisk", money(data.risk)],
    ["plannedRR", plan?.minRiskReward == null ? "—" : "1 : " + plan.minRiskReward],
    ["realized", data.realized === null ? "—" : data.realized.toFixed(2) + "R"],
  ] as const;
  return (
    <section id="discipline" className="pb-ui check-ui scroll-mt-20">
      <div className="panel space-y-4">
        <div className="row">
          <h2 className="toolbar">
            <ShieldCheck size={19} />
            {c("discipline")}
          </h2>
          <div className="toolbar">
            <strong>{run?.playbookName || review?.strategyNameSnapshot || c("none")}</strong>
            {run && (
              <span className={"badge " + (run.criticalFailures ? "failed" : "")}>
                {c(run.reviewType || "UNKNOWN")}
              </span>
            )}
          </div>
        </div>
        {(run || rows.length > 0) && (
          <>
            <div className="row">
              <small>
                {c("checkedAt")} · {date(run?.checkedAt)}　{c("entryAt")} · {date(data.openedAt)}
              </small>
              <span className="inset">
                {c("pnl")} · <strong>{money(data.net)}</strong>
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {metrics.map(([k, v]) => (
                <div key={k}>
                  <dt>{c(k)}</dt>
                  <dd
                    className={k === "followed" ? "positive" : k === "violated" && no ? "text-red-500" : ""}
                  >
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="toolbar">
              {checks.map((t) => (
                <span className="badge" key={t.id}>
                  {t.title} · v{t.version} · {c(t.stage)}
                </span>
              ))}
            </div>
            {run?.reason && (
              <p className="inset">
                {c("reason")} · {run.reason}
              </p>
            )}
            <details className="divider" open={rows.length > 0 && rows.length <= 12}>
              <summary className="font-semibold">
                {c("items")} · {rows.length}
              </summary>
              {rows.map((r, i) => {
                const bad = failed(r),
                  neutral = !r.answer || r.answer === "NA";
                const Icon = neutral ? MinusCircle : bad ? AlertCircle : CheckCircle2;
                return (
                  <div key={i} className="row my-3">
                    <div className="min-w-0 flex-1 basis-52">
                      <p>
                        {r.title} {r.isCritical && <b className="negative">{c("critical")}</b>}
                      </p>
                      <small>
                        {r.sources.join(" · ")} {r.note && " · " + r.note}
                      </small>
                    </div>
                    <span className={"badge " + (neutral ? "muted" : bad ? "failed" : "positive")}>
                      <Icon size={15} />
                      {c(!r.answer ? "unchecked" : r.answer === "NA" ? "NA" : bad ? "violated" : "followed")}
                    </span>
                  </div>
                );
              })}
            </details>
            <small className="block">{c("disclaimerTiming")}</small>
          </>
        )}
        {!run && (
          <div className="space-y-2">
            <p className="muted">{c(candidates.length ? "explainMatch" : "noMatch")}</p>
            {!!candidates.length && (
              <label className="field">
                {c("match")}
                <select
                  value={id}
                  onChange={(e) => {
                    select(e.target.value);
                    explain(candidates.find((r) => r.id === e.target.value)?.reason || "");
                  }}
                >
                  <option value="">—</option>
                  {candidates.map((r) => (
                    <option value={r.id} key={r.id}>
                      {description(r)} · {date(r.checkedAt)} · {c(r.reviewType || "UNKNOWN")}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selected && (
              <>
                <div className={selected.failures.length ? "warning" : "inset"}>
                  {c(selected.reviewType || "UNKNOWN")} · {c(selected.status)} ·{" "}
                  {percentage(selected.compliance)} {selected.failures.join(" · ")}
                </div>
                <label className="field">
                  {c("reason")}
                  <textarea value={reason} onChange={(e) => explain(e.target.value)} maxLength={2000} />
                </label>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={async () => {
                    if (!confirm(c("commitLink"))) return;
                    setBusy(true);
                    try {
                      await attach(tradeId, selected, reason);
                    } catch (e) {
                      toast.error((e as Error).message);
                      setBusy(false);
                    }
                  }}
                >
                  {c("confirmLink")}
                </button>
              </>
            )}
          </div>
        )}
        <div className="toolbar">
          <Link
            className="btn"
            href={
              "/journal/checklists/run?" +
              (run
                ? "id=" + run.id
                : new URLSearchParams({
                    account: accountId,
                    symbol,
                    direction,
                    ...(strategy ? { playbook: strategy } : {}),
                  }).toString())
            }
          >
            {c(run ? (run.completed ? "reviewCheck" : "resume") : "reviewTrade")}
          </Link>
          <Link
            className="btn"
            href={strategy ? "/journal/playbooks/" + strategy + "#performance" : "/journal/analytics"}
          >
            {c("performance")}
            <ArrowRight />
          </Link>
        </div>
      </div>
    </section>
  );
}
