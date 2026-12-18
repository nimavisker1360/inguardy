"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, CheckCircle2, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import type { Assessment, ManagedCourse, ManagedLesson } from "@/lib/academy/learner";
import type { LearningText } from "@/lib/academy/types";
import { localText } from "./AcademyQuiz";
import { ManagedPlayer } from "./ManagedPlayer";
import type { Overview } from "@/lib/academy/overview";
import type { PlacementView } from "@/lib/academy/placement";
import { LearningPath } from "./LearningPath";
import { academyRequest } from "./managed-client";

const root = "/api/dashboard/academy/managed";
const panel =
  "min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#0f172a]";

function AssessmentForm({
  versionId,
  assessment,
  endpoint,
  title,
  onResult,
}: {
  versionId?: string;
  assessment: Assessment;
  endpoint: string;
  title: string;
  onResult: () => Promise<void>;
}) {
  const { language, t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [score, setScore] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!assessment.expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [assessment.expiresAt]);
  const remaining = assessment.expiresAt
    ? Math.max(0, Math.ceil((Date.parse(assessment.expiresAt) - now) / 1000))
    : undefined;
  const requestId = useRef<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || Object.keys(answers).length !== assessment.questions.length) return;
        setBusy(true);
        setError("");
        try {
          const result = await academyRequest<{ score?: number; passed?: boolean }>(endpoint, "POST", {
            versionId,
            revision: assessment.revision,
            answers: assessment.questions.map((_, index) => answers[index]),
            requestId: (requestId.current ??= crypto.randomUUID()),
          });
          setScore(result.score ?? null);
          if (result.passed === false) {
            setAnswers({});
            requestId.current = null;
          }
          await onResult();
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : "requestFailed");
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      <progress
        className="w-full h-1.5"
        aria-label={title}
        value={Object.keys(answers).length}
        max={assessment.questions.length}
      />
      {remaining !== undefined && <p>{remaining ? remaining + "s remaining" : copy("errors.timeExpired")}</p>}
      {assessment.questions.map(({ prompt, options }, index) => (
        <fieldset
          key={index}
          className="space-y-1 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
        >
          <legend className="px-1 font-medium">
            {index + 1}. {localText(prompt, language)}
          </legend>
          {options.map((option, choice) => (
            <label
              key={choice}
              className="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <input
                type="radio"
                name={"question-" + index}
                checked={answers[index] === choice}
                onChange={() => {
                  requestId.current = null;
                  setAnswers({ ...answers, [index]: choice });
                }}
              />
              {localText(option, language)}
            </label>
          ))}
        </fieldset>
      ))}
      {score !== null && (
        <p role="status">
          {copy("score")} {score}%
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {copy("errors." + error)}
        </p>
      )}
      <Button
        type="submit"
        disabled={remaining === 0 || busy || Object.keys(answers).length !== assessment.questions.length}
      >
        {copy("submit")}
      </Button>
    </form>
  );
}

export function ManagedLearningPath({
  initial,
  courses,
  legacy,
  overview,
  filter,
  open,
  test,
}: {
  overview?: Overview;
  filter?: string;
  open?: boolean;
  test?: boolean;
  initial: ManagedCourse;
  courses: { id: string; title: LearningText }[];
  legacy: boolean;
}) {
  const { language, t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [showResult, setShowResult] = useState(false);
  const [retry, setRetry] = useState(false);
  const [audio, setAudio] = useState<string>();
  const [catalog, setCatalog] = useState(overview?.catalog ?? [initial]);
  const [entry, setEntry] = useState(overview?.entry);
  const [active, setActive] = useState(initial.id);
  const course = catalog.find((c) => c.id === active)!;
  function setCourse(update: ManagedCourse | ((c: ManagedCourse) => ManagedCourse)) {
    setCatalog((items) =>
      items.map((c) => (c.id === active ? (typeof update === "function" ? update(c) : update) : c)),
    );
  }
  const [lesson, setLesson] = useState<ManagedLesson | null>(null);
  const [placementStarted, startPlacement] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const selection = useRef<string | null>(null);
  const courseEndpoint = root + "/course/" + course.id;

  async function refresh() {
    const state = await academyRequest<ManagedCourse>(courseEndpoint);
    setCourse(state);
    if (overview && state.pathComplete) {
      setEntry(
        await academyRequest<PlacementView>(root + "/placement", "POST", {
          action: "read",
          locale: language,
        }),
      );
    }
    return state;
  }

  async function load(id: string, locale = audio) {
    selection.current = id;
    setLoading(true);
    setError("");
    try {
      const fresh = await academyRequest<ManagedLesson>(
        root + "/lesson/" + id + (locale ? "?language=" + locale : ""),
      );
      if (selection.current === id) {
        const owner = catalog.find((c) => c.lessons.some((l) => l.id === id));
        if (owner) setActive(owner.id);
        setRetry(false);
        setLesson(fresh);
        if (fresh.id !== lesson?.id)
          requestAnimationFrame(() => document.getElementById("managed-lesson")?.focus());
      }
    } catch (failure) {
      if (selection.current === id) setError(failure instanceof Error ? failure.message : "requestFailed");
    } finally {
      if (selection.current === id) setLoading(false);
    }
  }

  function updateProgress(watched: number, viewed: boolean) {
    const id = lesson?.id;
    if (!id) return;
    setLesson((current) => (current?.id === id ? { ...current, watched } : current));
    setCourse((current) => ({
      ...current,
      lessons: current.lessons.map((item) => (item.id === id ? { ...item, watched } : item)),
    }));
    if (viewed && selection.current === id) {
      void load(id);
      void refresh().catch(() => setError("requestFailed"));
    }
  }

  const next = course.lessons.find(({ id }) => id === course.continueId);
  const current = course.lessons.find((l) => l.id === lesson?.id);
  const autoOpen = useRef(open);
  useEffect(() => {
    if (autoOpen.current && next?.ready && (!filter || filter === course.id) && !selection.current) {
      autoOpen.current = false;
      void load(next.id);
    }
  });
  const required = course.lessons.filter((l) => l.access !== "EXEMPT");
  const overall = Math.round(
    (100 * required.filter((l) => l.completed).length) / Math.max(1, required.length),
  );
  const modules = [...new Set(course.lessons.map((l) => l.moduleNumber))];
  const player = (
    <section
      className={panel + (overview ? " mx-auto max-w-4xl" : " lg:col-start-2 lg:row-start-1")}
      aria-busy={loading}
    >
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {copy("errors." + error)}
        </p>
      )}
      {loading && (
        <p role="status" className="text-sm">
          {t("academy.loading")}
        </p>
      )}
      {lesson && (
        <div className="space-y-5">
          <p className="text-sm font-medium text-slate-500">
            {[course.level, current?.moduleTitle].filter(Boolean).join(" · ")}
          </p>
          <h2 id="managed-lesson" tabIndex={-1} className="text-xl font-semibold">
            {lesson.sourceId} · {localText(lesson.title, language)}
          </h2>
          {(lesson.languages?.length ?? 0) > 1 && (
            <label>
              {copy("audio")}{" "}
              <select
                className="rounded border bg-transparent p-1"
                value={audio ?? lesson.languages?.[0]}
                onChange={(e) => {
                  setAudio(e.target.value);
                  void load(lesson.id, e.target.value);
                }}
              >
                {lesson.languages?.map((code) => (
                  <option key={code}>{code}</option>
                ))}
              </select>
            </label>
          )}
          {lesson.versionId ? (
            <ManagedPlayer
              tracks={lesson.tracks}
              review={lesson.review}
              durationMs={lesson.durationMs}
              key={lesson.versionId}
              lessonId={lesson.id}
              versionId={lesson.versionId}
              cover={lesson.cover}
              captions={lesson.captions}
              watched={lesson.watched}
              onProgress={updateProgress}
              onRefresh={() => {
                void load(lesson.id);
              }}
            />
          ) : (
            <p role="status">{copy("preparing")}</p>
          )}
          {lesson.description && <p dir="auto">{localText(lesson.description, language)}</p>}
          {lesson.objectives && <p className="whitespace-pre-line">{lesson.objectives}</p>}
          {lesson.transcript && (
            <details>
              <summary className="cursor-pointer">{copy("transcript")}</summary>
              <p dir="auto" className="mt-2 whitespace-pre-wrap">
                {lesson.transcript}
              </p>
            </details>
          )}
          {lesson.resources && <p className="whitespace-pre-line break-words">{lesson.resources}</p>}
          {lesson.needsQuiz && lesson.watched < 100 && !lesson.completed && (
            <div className="flex items-center gap-2 rounded-lg bg-slate-100 p-4 text-sm dark:bg-slate-800">
              <LockKeyhole className="size-4" />
              {copy("lockedQuiz")}
            </div>
          )}
          {lesson.lastScore !== null && (
            <div role="status" className="space-y-2">
              <p className="font-semibold">
                {lesson.completed ? copy("passed") : current?.failed ? copy("failed") : copy("score")} ·{" "}
                {lesson.fraction ?? lesson.lastScore + "%"}
              </p>
              {lesson.explanation?.map(
                (e, i) =>
                  localText(e, language) && (
                    <p key={i}>
                      {i + 1}. {localText(e, language)}
                    </p>
                  ),
              )}
              {current?.failed && !retry && (
                <div className="flex flex-wrap gap-2">
                  {lesson.quiz && <Button onClick={() => setRetry(true)}>{copy("retryQuiz")}</Button>}
                  <Button
                    variant="outline"
                    onClick={() => document.getElementById("managed-lesson")?.focus()}
                  >
                    {copy("reviewLesson")}
                  </Button>
                </div>
              )}
            </div>
          )}
          {lesson.limitReached && <p>{copy("limit")}</p>}
          {lesson.quiz && (!current?.failed || retry) && (
            <AssessmentForm
              versionId={lesson.versionId ?? undefined}
              key={lesson.id + "-" + lesson.quiz.revision}
              assessment={lesson.quiz}
              title={lesson.quiz.kind === "module" ? copy("moduleExam") : t("academy.quiz")}
              endpoint={root + "/lesson/" + lesson.id + "/quiz"}
              onResult={async () => {
                await load(lesson.id);
                await refresh();
              }}
            />
          )}
          {lesson.completed && (
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
              {copy("lessonComplete")}
            </p>
          )}
          {lesson.next &&
            (lesson.next.ready ? (
              <Button
                onClick={() => {
                  void load(lesson.next!.id);
                }}
              >
                {copy("next")}
              </Button>
            ) : (
              <p role="status">{copy("nextPreparing")}</p>
            ))}
        </div>
      )}
      {!lesson && !loading && !error && <p>{next?.ready ? copy("selectLesson") : copy("preparing")}</p>}
    </section>
  );
  const finalPanel = course.pathComplete && (!lesson || lesson.id === course.continueId) && (
    <section className={panel}>
      {course.finalResult && (
        <p role="status" className="mb-3">
          {copy(course.finalResult.passed ? "finalPassed" : "finalFailed")} · {course.finalResult.score}%
        </p>
      )}
      {course.final ? (
        <AssessmentForm
          key={course.final.revision}
          assessment={course.final}
          title={copy("final")}
          endpoint={courseEndpoint + "/final"}
          onResult={async () => {
            await refresh();
          }}
        />
      ) : (
        !course.finalResult && <p>{copy("courseComplete")}</p>
      )}
    </section>
  );
  if (overview && entry)
    return (
      <LearningPath
        data={{ catalog, entry }}
        onEntry={setEntry}
        filter={filter}
        test={test}
        legacy={legacy}
        others={courses}
        selected={lesson?.id}
        onOpen={(id) => void load(id)}
        onClose={() => {
          selection.current = null;
          setLesson(null);
          void refresh().catch(() => setError("requestFailed"));
          setLoading(false);
          setError("");
        }}
        player={lesson || loading || error ? player : null}
        finalPanel={finalPanel}
      />
    );
  return (
    <main className="mx-auto max-w-7xl space-y-5 pb-8">
      <header className={panel}>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <BookOpenCheck className="size-6" aria-hidden />
          {localText(course.title, language)}
        </h1>
        {(courses.length > 1 || legacy) && (
          <nav className="mt-3 flex flex-wrap gap-4 text-sm">
            {courses.length > 1 &&
              courses.map((item) => (
                <Link
                  key={item.id}
                  aria-current={item.id === course.id ? "page" : undefined}
                  className="underline"
                  href={"/dashboard/academy?course=" + item.id}
                >
                  {localText(item.title, language)}
                </Link>
              ))}
            {legacy && (
              <Link className="underline" href="/dashboard/academy?course=legacy">
                {copy("legacy")}
              </Link>
            )}
          </nav>
        )}
      </header>
      {course.canStart && !placementStarted && (
        <section className={panel}>
          <Button
            onClick={async () => {
              try {
                setCourse(await academyRequest<ManagedCourse>(courseEndpoint + "/start", "POST", {}));
              } catch {
                setError("preparing");
              }
            }}
          >
            Start Learning
          </Button>
          <span className="ms-3 text-sm">Begin with the first available lesson.</span>
          {error && <p role="alert">{copy("errors." + error)}</p>}
        </section>
      )}
      {!course.shared && course.phase === "CONFIGURING" && !course.canStart && (
        <p className={panel} role="status">
          {courses.length ? copy("placementUnavailable") : "No published courses are available yet."}
        </p>
      )}
      {course.phase === "PLACEMENT" && (
        <section className={panel}>
          <h2 className="mb-3 text-xl font-semibold">Discover Your Trading Level</h2>
          {!placementStarted ? (
            <Button
              onClick={async () => {
                try {
                  setCourse(await academyRequest<ManagedCourse>(courseEndpoint + "/begin", "POST", {}));
                  startPlacement(true);
                } catch {
                  setError("timeExpired");
                }
              }}
            >
              {copy("startPlacement")}
            </Button>
          ) : (
            course.placement && (
              <AssessmentForm
                key={course.placement.revision}
                assessment={course.placement}
                title={copy("placement")}
                endpoint={courseEndpoint + "/placement"}
                onResult={async () => {
                  await refresh();
                  setShowResult(true);
                }}
              />
            )
          )}
          {error && <p role="alert">{copy("errors." + error)}</p>}
        </section>
      )}
      {course.phase === "LEARNING" && (
        <>
          {showResult && (
            <section className={panel + " space-y-4"}>
              <h2 className="text-xl font-bold">{copy("yourLevel")}</h2>
              <p>
                {course.level} · {course.placementScore}%
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {[true, false].map((strong) => (
                  <div key={String(strong)}>
                    <h3 className="font-semibold">{copy(strong ? "strengths" : "improve")}</h3>
                    {course.categories
                      ?.filter((c) => c.score >= (course.placementScore ?? 0) === strong)
                      .map((c) => (
                        <p key={c.name}>
                          {c.name} · {c.score}%
                        </p>
                      ))}
                  </div>
                ))}
              </div>
              {next && (
                <>
                  <p>
                    {copy("recommended")} · {next.sourceId} · {localText(next.title, language)}
                  </p>
                  <Button
                    onClick={() => {
                      setShowResult(false);
                      if (next.ready) void load(next.id);
                    }}
                  >
                    {copy("startLearning")}
                  </Button>
                </>
              )}
            </section>
          )}
          {!lesson && !showResult && next && (
            <section className={panel}>
              <div className="flex flex-wrap items-center gap-4">
                {next.cover && (
                  <div
                    className="aspect-video w-36 rounded-lg bg-cover bg-center"
                    style={{ backgroundImage: "url(" + next.cover + ")" }}
                  />
                )}
                <div className="grow space-y-1">
                  <h2 className="font-semibold">
                    {course.shared || required.some((l) => l.completed || l.watched)
                      ? "Continue Learning"
                      : "Start Learning"}
                  </h2>
                  <p className="text-sm">
                    Current lesson · {next.sourceId} · {overall}% ·{" "}
                    {required.filter((l) => l.completed).length} completed lessons
                  </p>
                  <p>{localText(next.title, language)}</p>
                  <p className="text-sm text-slate-500">
                    {next.ready ? next.watched + "%" : copy("preparing")}
                  </p>
                </div>
                {next.ready && (
                  <Button
                    onClick={() => {
                      void load(next.id);
                    }}
                    disabled={loading}
                  >
                    {copy("openPlayer")}
                  </Button>
                )}
              </div>
            </section>
          )}
          <div className="grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
            {player}
            <aside className={panel + " lg:col-start-1 lg:row-start-1"}>
              <h2 className="font-semibold">
                {localText(course.title, language)} · {overall}%
              </h2>
              <progress
                max={100}
                value={overall}
                aria-label={t("academy.progress")}
                className="mb-4 h-1.5 w-full"
              />
              {modules.map((n) => {
                const items = course.lessons.filter((l) => l.moduleNumber === n);
                return (
                  <details
                    className="border-t py-2 dark:border-slate-800"
                    key={n}
                    open={n === (current ?? next)?.moduleNumber}
                  >
                    <summary className="cursor-pointer py-2 font-medium">
                      {n} · {items[0].moduleTitle ?? copy("module")}
                    </summary>
                    {items.map((l) => (
                      <button
                        key={l.id}
                        className={
                          "flex w-full items-start gap-2 rounded-lg p-2 text-start text-sm hover:bg-slate-100 dark:hover:bg-slate-800 " +
                          (l.id === (lesson?.id ?? next?.id)
                            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-200"
                            : "")
                        }
                        aria-current={l.id === lesson?.id ? "step" : undefined}
                        onClick={() => {
                          if (l.access === "OPEN") void load(l.id);
                          else setError(l.access === "EXEMPT" ? "exempt" : "locked");
                        }}
                      >
                        {l.completed ? (
                          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                        ) : l.access !== "OPEN" ? (
                          <LockKeyhole className="size-4 shrink-0" />
                        ) : null}
                        <span>
                          {l.sourceId} · {localText(l.title, language)}
                          <small
                            className={
                              "block " +
                              (l.failed || (!l.completed && l.watched === 100)
                                ? "text-amber-600"
                                : "text-slate-500")
                            }
                          >
                            {copy(
                              l.access === "EXEMPT"
                                ? "exempt"
                                : l.access === "LOCKED"
                                  ? "locked"
                                  : l.completed
                                    ? "lessonComplete"
                                    : l.failed
                                      ? "retryQuiz"
                                      : l.watched === 100
                                        ? "pending"
                                        : l.ready
                                          ? "available"
                                          : "preparing",
                            )}
                          </small>
                        </span>
                      </button>
                    ))}
                  </details>
                );
              })}
            </aside>
          </div>
          {finalPanel}
        </>
      )}
    </main>
  );
}
