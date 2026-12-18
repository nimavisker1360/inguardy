"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  Pause,
  Play,
  Sprout,
  CalendarDays,
  Award,
  Bell,
  Compass,
} from "lucide-react";
import {
  badges,
  changes,
  names,
  phase,
  priorities,
  tracks,
  week,
  weeks,
  type Focus,
  type Metrics,
} from "@/lib/growth";
import type { dashboard } from "@/server/growth";
type Data = Awaited<ReturnType<typeof dashboard>>;
const base = "/dashboard/growth-plan";
const card =
  "rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 dark:bg-slate-900 dark:border-slate-700";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-[#ffffff] hover:bg-teal-800 disabled:opacity-50";
const secondary =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800";
const field =
  "w-full rounded-xl border border-slate-300 bg-transparent p-3 text-sm dark:border-slate-600 dark:bg-slate-900";
const muted = "text-sm text-slate-600 dark:text-slate-300";
const pct = (n: number | null) =>
  n == null ? "—" : Number(n.toFixed(1)) + "%";
function facts(m: Metrics) {
  return [
    ["Discipline score", pct(m.score)],
    ["Rule compliance", pct(m.compliance)],
    ["Checklist average", pct(m.checklist)],
    ["Psychology reviews", m.trades ? m.psych + " / " + m.trades : "—"],
    ["Risk alerts", m.risk],
    ["Lessons completed", m.lessons],
    ["Quizzes passed", m.quizzes],
  ];
}
export default function Plan({ data }: { data: Data }) {
  const { plan: p, current: m, lesson, today, archived, history } = data;
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const ref = p ? { id: p.id, version: p.version } : null;
  const s = p ? phase(p, today) : null;
  const day = s?.day ?? 1,
    count = s?.count ?? 0;
  const [selected, select] = useState(archived ? Math.max(1, count) : day);
  const [focus, pick] = useState<Focus>(p?.focus ?? priorities(m)[0].focus);
  const w = week(day),
    finished = s?.done || archived;
  const task = p?.schedule[selected - 1],
    entry = p?.entries[selected - 1];
  const needs = priorities(m, p ?? undefined);
  const improvements = p ? changes(p.baseline, m) : [];
  const score = facts(m);
  const original = facts(p?.baseline ?? m);
  const [form, setForm] = useState({ note: "", next: "" });
  const send = (body: Record<string, unknown>) =>
    transition(async () => {
      setError("");
      try {
        const r = await fetch("/api/dashboard/growth-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const result = await r.json();
        if (!r.ok || !result.ok) {
          setError(result.error || "Refresh to check your subscription.");
          return;
        }
        router.refresh();
      } catch {
        setError("Could not confirm your change. Reload to check your plan.");
      }
    });
  const activity = (action: string, more: Record<string, unknown> = {}) =>
    send({ action, ...ref, ...more });
  const picker = (
    <label className="block space-y-2 text-sm font-medium">
      <span>Practice focus</span>
      <select
        className={field}
        value={focus}
        onChange={(e) => pick(e.target.value as Focus)}
      >
        {tracks.map((k) => (
          <option key={k} value={k}>
            {names[k]}
          </option>
        ))}
      </select>
    </label>
  );
  const nextPlan = (
    <div className="space-y-3">
      <h3 className="font-semibold">
        {p ? "Next 30-day plan" : "Choose your starting focus"}
      </h3>
      <p className={muted}>
        Suggested · {names[needs[0].focus]}. {needs[0].text}
      </p>
      {p && !confirm ? (
        <button
          type="button"
          className={secondary}
          onClick={() => {
            pick(needs[0].focus);
            setConfirm(true);
          }}
        >
          Preview next plan <ArrowRight size={16} />
        </button>
      ) : (
        <>
          {picker}
          <p className={muted}>
            Four weekly reviews and two final check-ins.{" "}
            {p
              ? "Starting a new plan will archive this one and keep your entries available in History."
              : "Start with one practice a day. You can pause anytime."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className={primary}
              onClick={() =>
                send({ action: "start", previous: ref, confirm: true, focus })
              }
            >
              {p ? "Archive & start new plan" : "Start my growth plan"}{" "}
              <ArrowRight size={16} />
            </button>
            {p && (
              <button
                className={secondary}
                onClick={() => {
                  setConfirm(false);
                  pick(p.focus);
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
  const progress = (
    <div className="space-y-4">
      {weeks.map(([title, goal], i) => {
        const n = Math.min(i === 4 ? 2 : 7, Math.max(0, count - 7 * i)),
          limit = i === 4 ? 2 : 7;
        return (
          <div key={title}>
            <div className="flex items-baseline gap-3">
              <span className="text-xs font-bold text-teal-700 dark:text-teal-300">
                {i === 4 ? "29–30" : "0" + (i + 1)}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold">{title}</h3>
                <p className={muted}>{goal}</p>
              </div>
              {!!p && (
                <span className="text-xs tabular-nums">
                  {n} / {limit}
                </span>
              )}
            </div>
            {!!p && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                <div
                  className="h-full bg-teal-600"
                  style={{ width: (n * 100) / limit + "%" }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
  return (
    <fieldset
      aria-label="30-day growth plan"
      disabled={pending}
      aria-busy={pending}
      className="mx-auto min-w-0 max-w-6xl space-y-5 pb-12 text-slate-900 [overflow-wrap:anywhere] dark:text-slate-100"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-teal-700 dark:text-teal-300">
            <Sprout size={17} /> Full Path ·{" "}
            {archived ? "Archived plan" : "30 practice days"}
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            My Growth Plan
          </h1>
        </div>
        {archived ? (
          <Link className={secondary} href={base}>
            Current plan <ChevronRight size={16} />
          </Link>
        ) : p && !s?.done ? (
          <button
            className={secondary}
            onClick={() => activity("pause", { paused: !p.paused })}
          >
            {p.paused ? <Play size={15} /> : <Pause size={15} />}
            {p.paused ? "Resume" : "Pause"}
          </button>
        ) : null}
      </header>
      {error && (
        <div
          role="alert"
          className="sticky top-20 z-20 rounded-xl bg-rose-100 p-3 text-sm text-rose-950"
        >
          {error}
        </div>
      )}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-teal-900 p-5 text-[#ffffff] sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0 flex-1 basis-64">
            <div className="mb-3 text-sm font-semibold text-teal-200">
              {p
                ? finished
                  ? (archived ? "Archived" : "Plan complete") +
                    " · " +
                    p.startedAt.slice(0, 10)
                  : "Day " +
                    day +
                    " of 30 · " +
                    (p.paused
                      ? "Paused"
                      : s?.waiting
                        ? "Recorded today"
                        : w < 4
                          ? "Week " + (w + 1)
                          : "Final review")
                : "Practice at your own pace"}
            </div>
            <h2 className="text-xl font-semibold sm:text-2xl">
              {p
                ? finished
                  ? "Your progress report"
                  : weeks[w][0]
                : "Build a more consistent routine"}
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#e2e8f0]">
              {p ? "Focus · " + names[p.focus] + ". " : ""}Practice on paper or
              use past decisions. No live trades or AI credits required.
            </p>
          </div>
          {p && (
            <div className="flex flex-wrap items-center gap-5">
              <div
                className="grid size-24 shrink-0 place-items-center rounded-full"
                style={{
                  background:
                    "conic-gradient(#5eead4 " +
                    count * 12 +
                    "deg, #ffffff23 0)",
                }}
              >
                <span className="grid size-20 place-items-center rounded-full bg-[#112238] text-xl font-bold">
                  {Math.floor((count * 100) / 30)}%
                </span>
              </div>
              <div className="space-y-1 text-sm">
                <p>
                  <b>{count}</b> completed
                </p>
                <p>
                  <b>{30 - count}</b> remaining
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {!p ? (
            <section className={card}>{nextPlan}</section>
          ) : (
            <>
              <section className={card + " space-y-4"} id="practice">
                {!finished && (
                  <button
                    onClick={() => select(day)}
                    className="text-start text-sm font-semibold text-teal-700 dark:text-teal-300"
                  >
                    Next action ·{" "}
                    {p.paused
                      ? "Resume your plan"
                      : s?.waiting
                        ? "Return after 00:00 UTC"
                        : "Day " + day + " — " + p.schedule[day - 1].title}
                  </button>
                )}
                {task && (
                  <>
                    <h2 className="text-lg font-semibold">
                      Day {selected} · {task.title}
                    </h2>
                    <p className="text-sm leading-relaxed">{task.prompt}</p>
                    {entry ? (
                      <div className="space-y-2 rounded-xl bg-teal-500/10 p-4 text-sm">
                        <strong className="flex gap-2">
                          <Check size={18} />
                          {entry.source} · {entry.date}
                        </strong>
                        {entry.note && (
                          <p className="whitespace-pre-wrap">{entry.note}</p>
                        )}
                        {entry.action && (
                          <p className="whitespace-pre-wrap">
                            <b>Next step · </b>
                            {entry.action}
                          </p>
                        )}
                        {task.kind === "review" && (
                          <p>
                            Discipline {pct(entry.metrics.score)} · Compliance{" "}
                            {pct(entry.metrics.compliance)} ·{" "}
                            {entry.metrics.lessons} lessons completed
                          </p>
                        )}
                      </div>
                    ) : selected === day && s?.available && !archived ? (
                      <div className="space-y-4">
                        {task.href && (
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              className={secondary}
                              href={
                                task.kind === "learning" && lesson
                                  ? lesson.href
                                  : task.href
                              }
                              target="_blank"
                            >
                              {names[task.focus]}
                              <ArrowUpRight size={16} />
                            </Link>
                            {[
                              "learning",
                              "checklist",
                              "psychology",
                              "journal",
                              "replay",
                            ].includes(task.kind) && (
                              <button
                                className={secondary}
                                onClick={() => activity("verify")}
                              >
                                Verify today’s activity
                              </button>
                            )}
                          </div>
                        )}
                        {task.kind === "review" &&
                          p.entries
                            .filter((_, index) =>
                              selected >= 28
                                ? (index + 1) % 7 === 0 || index === 28
                                : index >= selected - 7,
                            )
                            .map((e, i) =>
                              e.action ? (
                                <p key={i} className={muted}>
                                  {e.date} · {e.action}
                                </p>
                              ) : null,
                            )}
                        <form
                          className="space-y-3"
                          onSubmit={(e) => {
                            e.preventDefault();
                            activity("reflect", form);
                          }}
                        >
                          <h3 className="text-sm font-semibold">
                            {task.kind === "review"
                              ? "Save your review"
                              : "Written practice"}
                          </h3>
                          <p className={muted}>
                            Save a personal observation and a next step, 15–700
                            characters each. This records a written exercise
                            only. Academy unlocks still require course
                            completion and quizzes.
                          </p>
                          {(["note", "next"] as const).map((key) => (
                            <label
                              key={key}
                              className="block text-sm font-medium"
                            >
                              {key === "note"
                                ? "What did you notice?"
                                : "What will you do next?"}
                              <textarea
                                rows={2}
                                required
                                minLength={15}
                                maxLength={700}
                                className={field + " mt-1"}
                                value={form[key]}
                                aria-description="15–700 characters"
                                onChange={(e) =>
                                  setForm({ ...form, [key]: e.target.value })
                                }
                              />
                            </label>
                          ))}
                          <button className={primary}>
                            Save{" "}
                            {task.kind === "review" ? "review" : "exercise"}{" "}
                            <Check size={16} />
                          </button>
                        </form>
                      </div>
                    ) : (
                      <p className={muted}>
                        {archived
                          ? "Not completed"
                          : p.paused
                            ? "Resume to continue."
                            : "Preview · Finish the earlier days first."}
                      </p>
                    )}
                  </>
                )}
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  One task per UTC day. Missed days never skip a task.
                </p>
              </section>
              <section className={card}>
                <h2 className="mb-4 flex items-center gap-2 font-semibold">
                  <CalendarDays size={18} /> Progress calendar
                </h2>
                <div className="grid grid-cols-7 gap-1 sm:gap-2">
                  {p.schedule.map((t, i) => (
                    <button
                      title={t.title}
                      aria-label={
                        "Day " +
                        (i + 1) +
                        " " +
                        t.title +
                        (p.entries[i] ? " completed" : "")
                      }
                      aria-pressed={selected === i + 1}
                      key={i}
                      onClick={() => select(i + 1)}
                      className={
                        "flex min-h-9 items-center justify-center rounded-lg text-xs font-medium sm:min-h-11 sm:text-sm " +
                        (selected === i + 1
                          ? "ring-2 ring-inset ring-sky-500 "
                          : "") +
                        (p.entries[i]
                          ? "bg-teal-700 text-[#ffffff]"
                          : i + 1 === day && !finished
                            ? "bg-sky-100 text-sky-950"
                            : "bg-slate-100 dark:bg-slate-800")
                      }
                    >
                      {i + 1}
                      {p.entries[i] && (
                        <Check className="hidden sm:block" size={13} />
                      )}
                    </button>
                  ))}
                </div>
                <p className={muted + " mt-3"}>
                  Teal marks saved days. Select a day to see its task or
                  evidence above.
                </p>
              </section>
            </>
          )}
          <section className={card + " space-y-4"}>
            <h2 className="font-semibold">
              {p ? "Monthly progress report" : "Your starting point"}
            </h2>
            <p className={muted}>
              Trading measures cover the preceding 30 days at each check-in.{" "}
              {m.reviewed} of {m.trades} recent trades have evaluated rules. A
              dash means there is not enough evidence.
            </p>
            <table className="w-full text-start text-sm tabular-nums">
              <thead>
                <tr className="text-xs text-slate-600 dark:text-slate-400">
                  <th className="text-start">Measure</th>
                  {p && <th>Start</th>}
                  <th>{finished ? "Last entry" : "Now"}</th>
                </tr>
              </thead>
              <tbody>
                {score.map(([label, v], i) => (
                  <tr
                    key={label}
                    className="border-t border-slate-200 dark:border-slate-700"
                  >
                    <th className="py-3 text-start font-medium">{label}</th>
                    {p && <td className="text-center">{original[i][1]}</td>}
                    <td className="text-center font-semibold">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {p && (
              <>
                <h3 className="text-sm font-semibold">
                  Improvements since starting
                </h3>
                <p className={muted}>
                  {improvements.join(" · ") ||
                    "No measured increase yet. Your practice history is saved separately."}
                </p>
              </>
            )}
            <p className={muted}>
              Learning totals count published lessons and passed quizzes.
              Practice badges reflect participation only.
            </p>
          </section>
          {p && !archived && <section className={card}>{nextPlan}</section>}
        </div>
        <div className="min-w-0 space-y-5">
          <section className={card + " space-y-4"}>
            <h2 className="flex items-center gap-2 font-semibold">
              <Compass size={18} /> Areas needing attention
            </h2>
            {needs.slice(0, 5).map((n) => (
              <div key={n.focus}>
                <h3 className="text-sm font-semibold">{names[n.focus]}</h3>
                <p className={muted}>{n.text}</p>
              </div>
            ))}
            <details className={muted}>
              <summary className="cursor-pointer font-medium">
                Personalization inputs
              </summary>
              <p className="mt-2">
                Experience ·{" "}
                {(
                  {
                    never: "New",
                    under6m: "Under six months",
                    sixTo12m: "Six to twelve months",
                    over1y: "Over a year",
                  } as Record<string, string>
                )[m.experience ?? ""] ?? "Unknown"}
              </p>
              <p>Placement · {pct(m.placement)}</p>
              <p>AI Coach commitment · {m.coach ?? "None recorded"}</p>
              <Link className="mt-2 inline-block underline" href="/assessment">
                Trader DNA
              </Link>
            </details>
          </section>
          {!archived && (
            <section className={card + " space-y-3"}>
              <h2 className="flex items-center gap-2 font-semibold">
                <BookOpen size={18} />
                {lesson?.quiz ? "Recommended quiz" : "Recommended learning"}
              </h2>
              <p className={muted}>
                {lesson?.title ??
                  "Open your learning path for placement, prerequisites or available review material."}
              </p>
              <Link
                className={secondary}
                href={lesson?.href ?? "/dashboard/academy"}
              >
                {lesson?.quiz
                  ? "Open quiz"
                  : lesson
                    ? "Continue lesson"
                    : "Learning Path"}{" "}
                <ArrowRight size={15} />
              </Link>
            </section>
          )}
          <section className={card}>
            <h2 className="mb-5 font-semibold">Weekly goals & progress</h2>
            {progress}
          </section>
          {p && (
            <section className={card + " space-y-3"}>
              <h2 className="flex items-center gap-2 font-semibold">
                <Award size={18} /> Achievements
              </h2>
              {count ? (
                <div className="flex flex-wrap gap-2">
                  {badges(p).map((b) => (
                    <span
                      key={b}
                      className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              ) : (
                <p className={muted}>
                  Save your first exercise to earn a badge.
                </p>
              )}
            </section>
          )}
          {p && !finished && (
            <section className={card + " space-y-3"}>
              <h2 className="flex items-center gap-2 font-semibold">
                <Bell size={18} /> Preferences
              </h2>
              <label className="block text-sm">
                Dashboard reminders
                <select
                  className={field + " mt-2"}
                  value={p.reminder}
                  onChange={(e) =>
                    activity("reminder", { reminder: e.target.value })
                  }
                >
                  <option value="off">Off</option>
                  <option value="daily">On practice days</option>
                  <option value="weekly">On weekly review days</option>
                </select>
              </label>
              {!confirm && (
                <>
                  {picker}
                  <button
                    className={secondary}
                    onClick={() => activity("focus", { focus })}
                  >
                    Update remaining days
                  </button>
                  <p className={muted}>
                    Refresh upcoming exercises using recent evidence. Saved
                    entries stay intact.
                  </p>
                </>
              )}
            </section>
          )}
          {history.length > 0 && (
            <section className={card + " space-y-3"}>
              <h2 className="font-semibold">History</h2>
              {history.map((h) => (
                <Link
                  className="block text-sm underline"
                  key={h.id}
                  href={base + "?history=" + h.id}
                >
                  {h.startedAt} · {names[h.focus]} · {h.n}/30
                </Link>
              ))}
            </section>
          )}
        </div>
      </div>
    </fieldset>
  );
}
