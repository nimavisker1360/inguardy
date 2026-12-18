"use client";
import { AIUsageIndicator, useAiAccess, refreshCredits } from "@/components/AIUsageIndicator";
import { templateOrigin } from "@/lib/checklists/choices";
import { RuleGroups } from "./RuleGroups";
import { PlaybookForm } from "./PlaybookForm";
import { useLeaveGuard } from "./useLeaveGuard";
import { languageName, directionName } from "@/lib/playbooks/blueprint";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Trash2,
  Plus,
  ListChecks,
  ShieldCheck,
  Loader2,
  FlaskConical,
} from "lucide-react";
import {
  descriptions,
  signalText,
  sizeLabel,
  ready,
  distanceLabel,
  type Blueprint,
  type Commit,
} from "@/lib/playbooks/blueprint";
import { SimulationHistory } from "./SimulationHistory";

const endpoint = "/api/journal/playbooks/ai";
type Result = {
  id: string;
  status: string;
  attempt: number;
  error?: string;
  blueprint?: Blueprint;
};
type Book = { id: string; name: string; version: number };
type Props = {
  runId?: string;
  bookId?: string;
  initial: Commit["mode"];
  books: Book[];
  templates: { id: string; title: string; userId: string | null }[];
};
async function api(body?: object, id?: string, signal?: AbortSignal): Promise<Result> {
  const response = await fetch(endpoint + (id ? "?job=" + id : ""), {
    cache: "no-store",
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: { "Content-Type": "application/json" },
    signal,
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.message || "Request failed.");
  return value;
}
const labels = {
  new: "Save as New Playbook",
  version: "Save as New Version",
  link: "Link to Existing Playbook",
  checklist: "Generate Checklist",
};
const examples = [
  "XAUUSD M5. Buy on the next open after EMA 9 crosses above EMA 21 at close. Stop 3 price units, target 6 price units. Size 0.1 lots. One position. Entries 08:00–16:00 London.",
  "روی XAUUSD در تایم‌فریم M5 وقتی EMA 9 از پایین EMA 21 را به سمت بالا قطع کرد و کندل بسته شد، در شروع کندل بعدی خرید انجام بده. حد ضرر ۳ واحد قیمت و حد سود ۶ واحد قیمت باشد. حجم ۰.۱ لات باشد. فقط بین ساعت ۸ تا ۱۶ لندن معامله کن. هم‌زمان فقط یک معامله باز باشد.",
];
export function AiPlaybookStudio({ runId, bookId, books, templates, initial }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState(initial),
    [target, setTarget] = useState(bookId || "");
  const book = books.find((b) => b.id === target);
  const [text, setText] = useState(""),
    [task, setTask] = useState(runId || ""),
    [result, setResult] = useState<Result>(),
    [busy, setBusy] = useState(!!runId),
    [error, setError] = useState("");
  const [name, setName] = useState(""),
    [title, setTitle] = useState(""),
    [items, setItems] = useState<Blueprint["checklist"]>([]),
    [create, setCreate] = useState(initial === "checklist"),
    [selected, setSelected] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({}),
    [past, setPast] = useState<{ question: string; answer: string }[]>([]);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const allowed = useAiAccess(true, "Create with AI");
  const [manual, setManual] = useState(false);
  const b = result?.blueprint;
  const leaving = useLeaveGuard(!manual && Boolean(text.trim() || b), "Leave without saving this Playbook?");
  const changed =
    !!b &&
    (name !== b.name ||
      title !== (b.name + " · Pre-trade").slice(0, 120) ||
      JSON.stringify(items) !== JSON.stringify(b.checklist));
  const questions = b?.extraction.unresolvedQuestions || [];
  const linkOnly = mode === "link";
  const requiresBook = mode !== "new";
  const returnTo = runId
    ? "/dashboard/backtest/ai?job=" + runId
    : "/journal/playbooks" + (bookId ? "/" + bookId : "");
  useEffect(() => {
    if (!task) return;
    let timer: number;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const v = await api(undefined, task, controller.signal);
        if (controller.signal.aborted) return;
        if (["running", "queued"].includes(v.status)) {
          timer = window.setTimeout(poll, 1500);
          return;
        }
        refreshCredits();
        setBusy(false);
        setResult(v);
        if (!v.blueprint) {
          setError(v.error || "Analysis stopped.");
          return;
        }
        setName(v.blueprint.name);
        setTitle((v.blueprint.name + " · Pre-trade").slice(0, 120));
        setItems(v.blueprint.checklist);
        setAnswers({});
      } catch (e) {
        if (!controller.signal.aborted) {
          setBusy(false);
          setError((e as Error).message);
        }
      }
    };
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [task]);
  async function analyze(retry = false) {
    if (
      !allowed ||
      lock.current ||
      busy ||
      pending ||
      (changed && !confirm("Replace your edits with a new analysis?"))
    )
      return;
    lock.current = true;
    setError("");
    setBusy(true);
    const next = [
      ...past,
      ...questions.flatMap((q) =>
        answers[q.prompt]?.trim() ? [{ question: q.prompt, answer: answers[q.prompt].trim() }] : [],
      ),
    ].slice(-12);
    const old = task;
    if (!b) setTask("");
    try {
      const j = await api(
        retry
          ? { action: "retry", id: old }
          : { action: "compose", data: { text, bookId, version: book?.version, answers: next } },
      );
      if (b && old === j.id) {
        setBusy(false);
        return;
      }
      setResult(undefined);
      setPast(next);
      setTask(j.id);
    } catch (e) {
      refreshCredits();
      if (!b) setTask(old);
      setError((e as Error).message);
      setBusy(false);
    } finally {
      lock.current = false;
    }
  }
  async function save() {
    if (!b || busy || pending || lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      const data: Commit = {
        jobId: task,
        mode,
        bookId: requiresBook ? target : undefined,
        version: requiresBook ? book?.version : undefined,
        name,
        templateIds: linkOnly ? [] : selected,
        createChecklist: create && !linkOnly,
        checklistTitle: title,
        items: create && !linkOnly ? items : [],
        confirmed: true,
      };
      const saved = await api({ action: "save", data });
      leaving.current = true;
      router.push("/journal/playbooks/" + saved.id + (runId ? "#simulations" : ""));
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
      lock.current = false;
    }
  }
  function patch(index: number, row: Partial<Blueprint["checklist"][number]>) {
    setItems((old) => old.map((r, i) => (i === index ? { ...r, ...row } : r)));
  }
  const signals = b && signalText(b.extraction);
  if (manual) return <PlaybookForm initialDescription={text} />;

  return (
    <div className="mx-auto min-w-0 [overflow-wrap:anywhere] max-w-6xl space-y-5 pb-12">
      <Link className="inline-flex items-center gap-2 muted" href={returnTo}>
        <ArrowLeft size={16} />
        {runId ? "Back to simulation" : "Playbooks"}
      </Link>
      <header className="flex items-center gap-3">
        <div className="rounded-xl bg-blue-600 p-3 text-white">{runId ? <FlaskConical /> : <Sparkles />}</div>
        <div>
          <h1>{runId ? "Save to Playbook" : book ? "Edit with AI" : "Create with AI"}</h1>
          <p className="muted">
            {runId
              ? "Keep simulated results separate from live trades."
              : book
                ? book.name + " · v" + book.version
                : "Describe your strategy in your own language."}
          </p>
        </div>
      </header>
      {error && (
        <div role="alert" className="inset text-red-500">
          {error}{" "}
          {!runId && result?.status === "failed" && result.attempt < 3 && (
            <button className="btn" disabled={!allowed} onClick={() => analyze(true)}>
              Retry
            </button>
          )}
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.35fr)]">
        <aside className="min-w-0 space-y-4">
          {!runId ? (
            <section className="panel space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2>{book ? "Changes to your strategy" : "Your strategy"}</h2>
                <span className="badge">{languageName(b?.extraction.detectedLanguage)}</span>
              </div>
              <textarea
                aria-label="Strategy instructions"
                dir="auto"
                className="min-h-56 resize-y"
                maxLength={6000}
                disabled={busy || pending}
                value={text}
                onChange={(e) => {
                  if (
                    changed &&
                    !confirm("Changing the instructions will clear your edited analysis. Continue?")
                  )
                    return;
                  setText(e.target.value);
                  setResult(undefined);
                  setPast([]);
                  setTask("");
                  setAnswers({});
                }}
                placeholder={
                  book
                    ? "Describe what to change and what to keep…"
                    : "What do you trade? Describe your setup, entry signal, risk and exits…"
                }
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <small>English · فارسی · Türkçe · العربية · Español · Русский · 中文</small>
                <small>{text.length} / 6000</small>
              </div>
              {!book && !text && (
                <div className="flex flex-wrap gap-2">
                  {examples.map((v, i) => (
                    <button key={v} disabled={busy} className="chip" onClick={() => setText(v)}>
                      {i ? "مثال فارسی" : "Try an example"}
                    </button>
                  ))}
                </div>
              )}
              <p className="muted text-xs">
                Keep account details, passwords and API keys out of your strategy. Each analysis uses your AI
                allowance.
              </p>
              {questions.map((q) => (
                <div key={q.prompt} className="inset space-y-2" dir="auto">
                  <b>{q.prompt}</b>
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((v) => (
                      <button
                        className="chip"
                        key={v}
                        aria-pressed={v === answers[q.prompt]}
                        onClick={() => setAnswers({ ...answers, [q.prompt]: v })}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <input
                    dir="auto"
                    aria-label={q.prompt}
                    value={answers[q.prompt] || ""}
                    maxLength={400}
                    onChange={(e) => setAnswers({ ...answers, [q.prompt]: e.target.value })}
                  />
                </div>
              ))}
              <button
                disabled={busy || pending || !allowed || text.trim().length < 3}
                className="btn primary w-full"
                onClick={() => analyze()}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {busy
                  ? "Analyzing…"
                  : questions.length
                    ? "Apply answers"
                    : book
                      ? "Review changes"
                      : "Analyze strategy"}
              </button>
              <AIUsageIndicator feature="Create with AI"
                backtest
                manual={book ? "/journal/playbooks/" + book.id + "/edit" : () => setManual(true)}
              />
            </section>
          ) : (
            <section className="panel space-y-4">
              <h2>Simulation</h2>
              {(Object.keys(labels) as Commit["mode"][]).map((k) => (
                <button
                  key={k}
                  className={"btn w-full " + (mode === k ? "primary" : "")}
                  disabled={k !== "new" && !books.length}
                  onClick={() => {
                    setMode(k);
                    setError("");
                    setCreate(k === "checklist");
                  }}
                >
                  {labels[k]}
                </button>
              ))}
              {requiresBook && (
                <label className="field">
                  Playbook
                  <select value={target} onChange={(e) => setTarget(e.target.value)}>
                    <option value="">Select a Playbook</option>
                    {books.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} · v{v.version}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {linkOnly && (
                <p className="muted">
                  Confirm the selected version matches this test. Descriptive strategies are marked as
                  manually linked.
                </p>
              )}
              {mode === "checklist" && (
                <p className="muted">
                  Save a new checklist and attach it to a new version without replacing the strategy.
                </p>
              )}
              <SimulationHistory runId={runId} />
            </section>
          )}
          {book && <SimulationHistory bookId={book.id} />}
        </aside>
        <div className="min-w-0 space-y-4">
          {!b ? (
            <section className="panel space-y-5" aria-live="polite">
              <h2>{busy ? "Preparing the review…" : "Review before saving"}</h2>
              {["Strategy, conditions and risk", "Questions and execution limits", "Suggested checklist"].map(
                (v, i) => (
                  <div key={v} className={"inset flex items-center gap-3 " + (busy ? "animate-pulse" : "")}>
                    <span className="badge">0{i + 1}</span>
                    {v}
                  </div>
                ),
              )}
              <p className="muted">
                You can keep a descriptive strategy even when some conditions need clarification for a
                backtest.
              </p>
            </section>
          ) : (
            <>
              <section className="panel space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2>Strategy review</h2>
                  <span className="badge">{ready(b) ? "Ready for backtest review" : "Descriptive only"}</span>
                </div>
                <label className="field">
                  Strategy name
                  <input
                    disabled={linkOnly || mode === "checklist"}
                    dir="auto"
                    value={name}
                    maxLength={120}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <p dir="auto">{b.description}</p>
                <dl className="inset grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {Object.entries({
                    "Asset class": b.assetClass,
                    Symbols: b.symbols.join(", "),
                    Timeframe: b.timeframes.join(", "),
                    Direction: directionName(b.direction),
                    Style: b.tradingStyle,
                    Size: sizeLabel(b.extraction),
                    "Risk per trade": b.riskPercentage == null ? null : b.riskPercentage + "%",
                    "Risk / reward":
                      b.riskRewardRatio == null ? null : "1:" + Number(b.riskRewardRatio.toPrecision(6)),
                    "Trades / day": b.dailyTradeLimit,
                    "Max open": b.maxOpenPositions,
                    "Stop loss": distanceLabel(b.extraction.stopLoss),
                    "Take profit": distanceLabel(b.extraction.takeProfit),
                  }).map(([key, v]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>
                        <bdi>{v ?? "—"}</bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
                <RuleGroups
                  rows={(
                    [
                      ["CONTEXT", [...b.marketContext, ...b.tradingSessions, ...b.newsFilters]],
                      ["SETUP", b.setupConditions],
                      ["ENTRY", b.entryRules],
                      ["EXIT", [...b.exitRules, b.takeProfit]],
                      ["INVALIDATION", b.invalidationRules],
                      ["RISK", [b.stopLoss, sizeLabel(b.extraction)]],
                      ["MANAGEMENT", b.managementRules],
                      ["CONFIRMATION", b.confirmationRules],
                    ] as const
                  ).flatMap(([section, lines]) =>
                    lines.flatMap((line, i) =>
                      line
                        ? [
                            {
                              section,
                              content: (
                                <p key={section + i} dir="auto">
                                  {line}
                                </p>
                              ),
                            },
                          ]
                        : [],
                    ),
                  )}
                />
                {(["missingInformation", "ambiguousConditions", "unsupportedBacktestRules"] as const).map(
                  (k) =>
                    b[k].length > 0 && (
                      <div key={k}>
                        <h3>{descriptions[k]}</h3>
                        {b[k].map((v, i) => (
                          <p key={i} dir="auto">
                            {v}
                          </p>
                        ))}
                      </div>
                    ),
                )}
                {signals && (
                  <div className="inset space-y-1">
                    <h3>Execution rules</h3>
                    {[...signals.entry, ...signals.exit].map((v) => (
                      <p key={v}>{v}</p>
                    ))}
                    {b.extraction.session && (
                      <p>
                        {b.extraction.session.start} – {b.extraction.session.end} · {b.extraction.timezone}
                      </p>
                    )}
                    {b.extraction.unsupportedConcepts.map((v) => (
                      <p dir="auto" key={v}>
                        {v}
                      </p>
                    ))}
                  </div>
                )}
                {!!b.extraction.assumptions.length && (
                  <div>
                    <h3>Assumptions</h3>
                    {b.extraction.assumptions.map((v) => (
                      <p className="muted" dir="auto" key={v}>
                        {v}
                      </p>
                    ))}
                  </div>
                )}
              </section>
              {!linkOnly && (
                <section className="panel space-y-4">
                  <h2 className="flex items-center gap-2">
                    <ListChecks size={18} />
                    Suggested checklist
                  </h2>
                  {items.map((row, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1 basis-60">
                        <textarea
                          aria-label={"Checklist item " + (i + 1)}
                          rows={2}
                          maxLength={400}
                          dir="auto"
                          value={row.title}
                          onChange={(e) => patch(i, { title: e.target.value })}
                        />
                      </div>
                      <div className="w-32">
                        <select
                          aria-label={"Importance " + (i + 1)}
                          value={row.importance}
                          onChange={(e) => patch(i, { importance: e.target.value as typeof row.importance })}
                        >
                          {["optional", "required", "critical"].map((s) => (
                            <option value={s} key={s}>
                              {s[0].toUpperCase() + s.slice(1)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        className="icon-btn"
                        aria-label={"Remove item " + (i + 1)}
                        onClick={() => setItems(items.filter((_, n) => n !== i))}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  ))}
                  <button
                    className="btn"
                    disabled={items.length >= 40}
                    onClick={() => setItems([...items, { title: "", importance: "required" }])}
                  >
                    <Plus />
                    Add item
                  </button>
                  <label className="inset flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={create}
                      disabled={mode === "checklist"}
                      onChange={(e) => setCreate(e.target.checked)}
                    />
                    Create and link this checklist when I save
                  </label>
                  {create && (
                    <label className="field">
                      Checklist name
                      <input
                        dir="auto"
                        value={title}
                        maxLength={120}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </label>
                  )}
                  {templates.length > 0 && (
                    <details>
                      <summary>Link existing checklists · {selected.length}</summary>
                      <div className="mt-3 max-h-52 space-y-2 overflow-auto">
                        {templates.map((t) => (
                          <label key={t.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selected.includes(t.id)}
                              onChange={(e) =>
                                setSelected(
                                  e.target.checked
                                    ? [...selected, t.id]
                                    : selected.filter((id) => id !== t.id),
                                )
                              }
                            />
                            {t.title} · {templateOrigin(t)}
                          </label>
                        ))}
                      </div>
                    </details>
                  )}
                </section>
              )}
              <section className="panel space-y-3">
                <p className="muted flex items-center gap-2">
                  <ShieldCheck size={18} />
                  {linkOnly
                    ? "Only the result link will be saved."
                    : create
                      ? "A checklist will be created with this version."
                      : "No new checklist will be created."}
                </p>
                {!ready(b) && <p>Automatic testing stays disabled until required rules are resolved.</p>}
                {error && (
                  <p role="alert" className="text-red-500">
                    {error}
                  </p>
                )}
                <button
                  className="btn primary w-full"
                  disabled={
                    pending ||
                    busy ||
                    !name.trim() ||
                    (requiresBook && !book) ||
                    (!linkOnly &&
                      create &&
                      (!title.trim() || !items.length || items.some((i) => !i.title.trim())))
                  }
                  onClick={save}
                >
                  {pending ? "Saving…" : labels[mode]}
                  <ArrowRight />
                </button>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
