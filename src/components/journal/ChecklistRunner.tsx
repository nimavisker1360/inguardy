"use client";
import { templateOrigin, templateChoices } from "@/lib/checklists/choices";

import { MatchTrades } from "./DisciplinePanel";
import Link from "next/link";
import { useState, useRef, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Play, Save, ListFilter } from "lucide-react";
import { getTradingSessionLabel } from "@/lib/journal/trading-session";
import { csv } from "@/lib/playbooks/rules";
import { failed, score, percentage, type Run, type Rule } from "@/lib/checklists/run";
import { useLeaveGuard } from "./useLeaveGuard";
import { Questions, useChecks, request } from "./ChecklistShared";

type Choice = { id: string; name: string };
type Book = Choice & {
  symbols: string | null;
  timeframes: string | null;
  direction: string;
  sessionFilter: string | null;
  checklistLinks: { checklistTemplateId: string; stage: string; isDefault: boolean }[];
};
type SetupProps = {
  accounts: Choice[];
  books: Book[];
  templates: {
    id: string;
    title: string;
    userId: string | null;
    libraryKey: string | null;
    isDefault: boolean;
  }[];
  params: {
    account?: string;
    symbol?: string;
    direction?: string;
    frame?: string;
    template?: string;
    playbook?: string;
  };
};
function Back() {
  const { c } = useChecks();
  return (
    <Link
      href="/journal/checklists"

      className="muted-link inline-flex items-center gap-2"
    >
      <ArrowLeft size={16} />
      {c("back")}
    </Link>
  );
}
export function Setup({ accounts, books, templates, params }: SetupProps) {
  const { c } = useChecks();
  const [book, setBook] = useState(books.find((b) => b.id === params.playbook));
  const [template, choose] = useState(
    params.template ?? (book ? "" : templates.find((t) => t.isDefault && t.userId)?.id || ""),
  );
  const single = (s?: string | null) => (csv(s || "").length === 1 ? csv(s || "")[0] : "");
  const [symbol, setSymbol] = useState(params.symbol || single(book?.symbols)),
    [frame, setFrame] = useState(params.frame || single(book?.timeframes));
  const [busy, setBusy] = useState(false);
  const requestId = useRef("");
  const [run, start] = useState<Run>();
  const linked = (book?.checklistLinks || []).flatMap((l) => {
    const t = templates.find((t) => t.id === l.checklistTemplateId);
    return t ? [{ ...t, ...l }] : [];
  });
  if (run) return <ChecklistRunner initial={run} />;
  async function begin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const body = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const { run } = await request<{ run: Run }>("/runs", { ...body, requestId: requestId.current });
      window.history.replaceState(null, "", "/journal/checklists/run?id=" + run.id);
      start(run);
      window.scrollTo(0, 0);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function suggestions(values: string | null | undefined, select: (value: string) => void) {
    if (!values) return null;
    return (
      <div className="toolbar mt-2">
        <small>{c("suggestions")}</small>
        {csv(values).map((v) => (
          <button type="button" key={v} className="chip" onClick={() => select(v)}>
            {v}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Back />
      <h1>{c("pre")}</h1>
      <form className="panel space-y-5" onSubmit={begin}>
        <div>
          <h2>{c("context")}</h2>
          <p className="muted">{c("standalone")}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">
            {c("account")} · {c("optional")}
            <select name="accountId" defaultValue={params.account || ""}>
              <option value="">{c("none")}</option>
              {accounts.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {c("playbook")} · {c("optional")}
            <select
              name="playbookId"
              value={book?.id || ""}
              onChange={(e) => {
                const next = books.find((b) => b.id === e.target.value);
                setBook(next);
                setSymbol(params.symbol || single(next?.symbols));
                setFrame(params.frame || single(next?.timeframes));
                choose("");
              }}
            >
              <option value="">{c("none")}</option>
              {books.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <label className="field">
              {c("symbol")}
              <input
                required
                name="symbol"
                value={symbol}
                maxLength={80}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="XAUUSD"
              />
            </label>
            {suggestions(book?.symbols, setSymbol)}
          </div>
          <label className="field">
            {c("direction")}
            <select
              name="direction"
              key={book?.id || ""}
              defaultValue={params.direction || (book?.direction === "SELL_ONLY" ? "SELL" : "BUY")}
            >
              <option>BUY</option>
              <option>SELL</option>
            </select>
          </label>
          <div>
            <label className="field">
              {c("timeframe")}
              <input
                required
                name="timeframe"
                maxLength={80}
                value={frame}
                placeholder="M15"
                list="frames"
                onChange={(e) => setFrame(e.target.value)}
              />
            </label>
            <datalist id="frames">
              {["M1", "M5", "M15", "M30", "H1", "H4", "D1"].map((f) => (
                <option value={f} key={f} />
              ))}
            </datalist>
            {suggestions(book?.timeframes, setFrame)}
          </div>
          <label className="field">
            {c("session")}
            <select name="session" defaultValue={getTradingSessionLabel(new Date()) || "Other"}>
              {["Asia Session", "London Session", "New York Session", "Other"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {book?.sessionFilter && <small>{book.sessionFilter}</small>}
          </label>
        </div>
        {linked.length > 0 && (
          <div className="inset toolbar">
            <strong>{c("linked")}</strong>
            {linked.map((t) => (
              <span className="badge" key={t.id}>
                {t.title} · {templateOrigin(t)} · {c(t.stage)} {t.isDefault ? "★" : ""}
              </span>
            ))}
          </div>
        )}
        <label className="field">
          {c("template")}
          <select
            required={!book}
            name="templateId"
            value={template}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">{c(book ? "onlyBook" : "choose")}</option>
            {["personal", "library", "shared"].map((k) => (
              <optgroup key={k} label={c(k)}>
                {templateChoices(templates, [...linked.map((t) => t.id), template])
                  .filter(
                    (t) =>
                      (t.userId ? "personal" : t.libraryKey ? "library" : "shared") === k &&
                      !linked.some((l) => l.id === t.id),
                  )
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} · {templateOrigin(t)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="row divider">
          <button className="btn primary" disabled={busy}>
            <Play />
            {c("start")}
          </button>
          <small>{c("disclaimer")}</small>
        </div>
      </form>
    </div>
  );
}
export function ChecklistRunner({ initial }: { initial: Run }) {
  const { c } = useChecks();
  const router = useRouter();
  const [run, set] = useState(initial);
  const [rules, update] = useState(run.rules),
    [reason, explain] = useState(run.reason || "");
  const [busy, setBusy] = useState(false),
    [dirty, mark] = useState(false),
    [filter, show] = useState(false);
  const editable = run.outcome === "DRAFT" || (!!run.tradeId && !run.completed),
    canDecide = !run.tradeId && (editable || run.outcome === "SAVED");
  const result = score(rules);
  const critical = rules.filter((r) => r.isCritical);
  const pending = critical.filter((r) => !r.answer).length;
  const criticalText = !critical.length
    ? "—"
    : result.criticalFailures
      ? c("criticalFailed") + " · " + result.criticalFailures
      : pending
        ? c("pending") + " · " + pending
        : critical.every((r) => r.answer === "NA")
          ? "N/A"
          : c("passed");
  useLeaveGuard(dirty && !busy, c("discard"));
  function change(index: number, patch: Partial<Rule>) {
    mark(true);
    const next = rules.map((r, i) => (i === index ? { ...r, ...patch } : r));
    update(next);
    if (!score(next).failures.length) show(false);
  }
  async function save(outcome: string, journal = false) {
    if (busy) return;
    if (outcome === "SAVED" && !result.completed) {
      toast.error(c("incomplete"));
      show(false);
      return;
    }
    setBusy(true);
    try {
      let next = run;
      if (editable || outcome === "SKIPPED") {
        const response = await request<{ run: Run }>(
          "/runs",
          {
            id: run.id,
            revision: run.revision,
            outcome,
            reason,
            answers: rules.map(({ answer, note }) => ({ answer, note })),
          },
          "PATCH",
        );
        next = response.run;
        set(next);
        update(next.rules);
        mark(false);
      }
      if (journal) {
        router.push(
          "/journal?check=" + next.id + (next.accountId ? "&accountId=" + next.accountId : "") + "#new-trade",
        );
      } else {
        toast.success(c("SAVED"));
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const answered = rules.filter((r) => r.answer).length;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="row">
        <Back />
        <span className="badge">{c(run.outcome)}</span>
      </div>
      {run.reviewType && <strong className="badge">{c(run.reviewType)}</strong>}
      <header className="space-y-1">
        <h1>
          {run.symbol} · {run.direction} · {run.timeframe}
        </h1>
        <p>
          {c("playbook")} · {run.playbookName || c("none")} · {run.session}
        </p>
        <p className="muted">{run.templateName}</p>
      </header>
      <div className="panel meter space-y-3" aria-live="polite">
        <div className="row">
          <strong
            className={
              "badge " + (result.criticalFailures ? "failed" : result.failures.length ? "negative" : "")
            }
          >
            {c(result.status)}
          </strong>
          <span className="muted">
            {answered} / {rules.length}
          </span>
        </div>
        <progress value={answered} max={rules.length || 1} />
        <div className="row">
          <div>
            {c("completion")} <strong>{percentage(result.completion)}</strong>
          </div>
          <div>
            {c("compliance")} <strong>{percentage(result.compliance)}</strong>
          </div>
          <div className={result.criticalFailures ? "badge failed" : ""}>
            {c("criticalStatus")} · {criticalText}
          </div>
        </div>
      </div>
      <div className="row">
        <small>{c("disclaimer")}</small>
        {editable && (
          <button className="btn" disabled={busy} onClick={() => save("DRAFT")}>
            <Save />
            {c("draft")}
          </button>
        )}
      </div>
      <div
        role="status"
        className={
          result.criticalFailures
            ? "warning space-y-1"
            : result.failures.length
              ? "rounded-xl p-3 bg-amber-500/10 text-amber-800 dark:text-amber-300"
              : "inset space-y-1"
        }
      >
        {result.failures.length > 0 ? (
          <>
            <strong>{c(result.criticalFailures ? "criticalAdvice" : "reviewAdvice")}</strong>
            <ul className="list-disc ps-5">
              {rules
                .filter(failed)
                .sort((a, b) => Number(b.isCritical) - Number(a.isCritical))
                .map((r, i) => (
                  <li key={i}>
                    <bdi>{r.title}</bdi>{" "}
                    {r.isCritical && <span className="badge failed">{c("criticalCount")}</span>}
                  </li>
                ))}
            </ul>
          </>
        ) : !answered ? (
          <p>{c("startAdvice")}</p>
        ) : answered === rules.length ? (
          <p>{c("completeAdvice")}</p>
        ) : null}
        {answered > 0 && answered < rules.length && (
          <p>
            {c("progressAdvice")
              .replace("%a", String(answered))
              .replace("%n", String(rules.length))
              .replace("%r", String(rules.length - answered))}
          </p>
        )}
        {result.completed &&
          !result.failures.length &&
          rules.some((r) => r.isRequired) &&
          rules.every((r) => !r.isRequired || r.answer === r.expectedAnswer) && <p>{c("allMet")}</p>}
      </div>
      {!!result.failures.length && (
        <button className="btn" aria-pressed={filter} onClick={() => show(!filter)}>
          <ListFilter />
          {c(filter ? "all" : "reviewFailed")} · {result.failures.length}
        </button>
      )}
      <Questions rules={rules} onlyFailed={filter} onChange={editable && !busy ? change : undefined} />
      <section className="panel space-y-4">
        {editable ? (
          <label className="field">
            {c("reason")}
            <textarea
              dir="auto"
              value={reason}
              maxLength={2000}
              disabled={busy}
              onChange={(e) => {
                explain(e.target.value);
                mark(true);
              }}
            />
          </label>
        ) : (
          reason && (
            <p>
              {c("reason")} · {reason}
            </p>
          )
        )}
        <div className="toolbar">
          {editable && (
            <>
              <button className="btn primary" disabled={busy} onClick={() => save("SAVED")}>
                <Save />
                {c("saveCheck")}
              </button>
              <button className="btn" disabled={busy} onClick={() => save("DRAFT")}>
                {c("draft")}
              </button>
            </>
          )}
          {canDecide && (
            <>
              <button className="btn" disabled={busy} onClick={() => save("SKIPPED")}>
                {c("skip")}
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => save(result.completed ? "SAVED" : "DRAFT", true)}
              >
                {c("continue")}
                <ArrowRight />
              </button>
            </>
          )}
          {run.tradeId && (
            <Link className="btn primary" href={"/journal/" + run.tradeId}>
              {c("reviewTrade")}
            </Link>
          )}
        </div>
      </section>
      {run.outcome === "SAVED" && !run.tradeId && <MatchTrades run={run} />}
    </div>
  );
}
