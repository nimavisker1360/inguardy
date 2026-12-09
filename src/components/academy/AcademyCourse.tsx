"use client";

import { useRef, useState } from "react";
import { BookOpen, CheckCircle2, Circle, CircleHelp, Clock3, LockKeyhole, PlayCircle, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { cn } from "@/lib/utils";
import type { CourseView, LessonDetail, LessonStatus, QuizResult } from "@/lib/academy/types";
import { AcademyPlayer } from "./AcademyPlayer";
import { AcademyQuiz, localText } from "./AcademyQuiz";

const statusIcons: Record<LessonStatus, typeof Circle> = {
  locked: LockKeyhole,
  preparing: Clock3,
  ready: Circle,
  watching: PlayCircle,
  quizReady: CircleHelp,
  failed: TriangleAlert,
  completed: CheckCircle2,
};

export function AcademyCourse({ initialCourse, initialLesson }: { initialCourse: CourseView; initialLesson: LessonDetail | null }) {
  const { language, t } = useLanguage();
  const formatPercent = new Intl.NumberFormat(language, { style: "percent" });
  const formatNumber = new Intl.NumberFormat(language);
  const [course, setCourse] = useState(initialCourse);
  const [lesson, setLesson] = useState(initialLesson);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const selected = useRef(initialLesson?.id);
  const loadSequence = useRef(0);
  const quizLoading = useRef(false);
  const lessonHeading = useRef<HTMLHeadingElement>(null);
  const videoRegion = useRef<HTMLDivElement>(null);

  async function loadLesson(id: string, navigate = false) {
    const sequence = navigate ? ++loadSequence.current : loadSequence.current;
    if (navigate) {
      selected.current = id;
      setLoading(true);
      setLesson(null);
    }
    setError("");
    try {
      const response = await fetch(`/api/dashboard/academy/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (sequence !== loadSequence.current || selected.current !== id) return;
      if (!response.ok) {
        setError(typeof data.code === "string" ? data.code : "requestFailed");
        return;
      }
      setLesson(data);
      if (navigate) requestAnimationFrame(() => lessonHeading.current?.focus());
    } catch {
      if (sequence === loadSequence.current && selected.current === id) setError("requestFailed");
    } finally {
      if (navigate && sequence === loadSequence.current) setLoading(false);
    }
  }

  function progressChanged(id: string, data: { status: LessonDetail["status"]; watchedPercent: number; quizAvailable: boolean }) {
    if (selected.current !== id || !lesson || lesson.id !== id) return;
    setLesson((previous) => previous?.id === id ? {
      ...previous, status: previous.status === "completed" ? previous.status : data.status, watchedPercent: data.watchedPercent,
    } : previous);
    if (lesson.status !== data.status) {
      setCourse((previous) => ({
        ...previous,
        lessons: previous.lessons.map((item) => "id" in item && item.id === id && item.status !== "completed" ? { ...item, status: data.status } : item),
      }));
    }
    if (data.quizAvailable && !lesson.questions && !quizLoading.current) {
      quizLoading.current = true;
      void loadLesson(id).finally(() => { quizLoading.current = false; });
    }
  }

  async function attemptRecorded(id: string, result: QuizResult) {
    setLesson((previous) => previous?.id === id ? {
      ...previous,
      status: result.passed || previous.status === "completed" ? "completed" : "failed",
      lastScore: result.score,
      lastAttemptPassed: result.passed,
      attemptCount: result.number,
    } : previous);
    try {
      const response = await fetch("/api/dashboard/academy", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setCourse(await response.json());
    } catch {
      setError("refreshProgress");
    }
  }

  const next = lesson ? course.lessons.find((item) => item.number === lesson.number + 1 && "id" in item) : null;
  const nextId = next && "id" in next ? next.id : null;
  const panel = "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#0f172a]";
  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-8">
      <header className={cn(panel, "p-5 sm:p-7")}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <BookOpen className="size-6 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              {t("academy.title")}
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t(course.completed ? "academy.courseComplete" : "academy.intro")}</p>
          </div>
          <Button className="text-white" disabled={loading || !course.continueId} onClick={() => {
            const id = course.continueId;
            if (!id) return;
            if (id === lesson?.id) lessonHeading.current?.focus();
            else void loadLesson(id, true);
          }}>{t(course.completed ? "academy.reviewLessons" : "academy.continue")}</Button>
        </div>
        <div className="mt-5">
          <div className="mb-2 flex justify-between gap-2 text-sm font-medium">
            <span id="academy-progress-label">{t("academy.progress")}</span>
            <span>{formatPercent.format(course.percent / 100)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar"
            aria-labelledby="academy-progress-label" aria-valuenow={course.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-blue-600 transition-[width] dark:bg-blue-400" style={{ width: `${course.percent}%` }} />
          </div>
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_17rem] xl:grid-cols-[minmax(0,1fr)_19rem]">
        <section className={cn(panel, "min-w-0 space-y-4 p-4 sm:p-6")} aria-busy={loading}>
          {error && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-red-700 dark:text-red-300" role="alert">
              {t(`academy.errors.${error}`)}
              {selected.current && <Button variant="outline" type="button" onClick={() => {
                if (error === "refreshProgress") window.location.reload();
                else if (selected.current) void loadLesson(selected.current, !lesson);
              }}>{t("academy.retry")}</Button>}
            </div>
          )}
          {loading && <p className="text-sm text-slate-600 dark:text-slate-400" role="status">{t("academy.loading")}</p>}
          {lesson && (
            <>
              <div>
                <h2 ref={lessonHeading} tabIndex={-1} className="break-words text-xl font-semibold" dir="auto">{localText(lesson.title, language)}</h2>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600 dark:text-slate-300" dir="auto">{localText(lesson.description, language)}</p>
              </div>
              {lesson.media ? (
                <>
                  <div ref={videoRegion} tabIndex={-1}>
                    <AcademyPlayer key={`${lesson.id}-${lesson.revision}`} lesson={lesson}
                      onProgress={(update) => progressChanged(lesson.id, update)}
                      onContentChanged={() => { void loadLesson(lesson.id); }} />
                  </div>
                  <AcademyQuiz key={`${lesson.id}-${lesson.revision}`} lesson={lesson} next={Boolean(nextId)}
                    courseCompleted={course.completed}
                    onResult={(result) => { void attemptRecorded(lesson.id, result); }}
                    onNext={() => { if (nextId) void loadLesson(nextId, true); }}
                    review={() => videoRegion.current?.focus()} />
                </>
              ) : <p className="rounded-xl bg-slate-100 p-5 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-300">{t("academy.preparingBody")}</p>}
            </>
          )}
          {!lesson && !loading && !error && (
            <div className="flex min-h-44 flex-col items-center justify-center gap-3 px-3 text-center">
              <Clock3 className="size-7 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="font-semibold">{t("academy.status.preparing")}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">{t("academy.empty")}</p>
            </div>
          )}
        </section>
        <aside className={cn(panel, "min-w-0 p-4 sm:p-5")} aria-labelledby="academy-lesson-list">
          <h2 id="academy-lesson-list" className="text-lg font-semibold">{t("academy.lessons")}</h2>
          {course.lessons.length === 0
            ? <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{t("academy.noLessons")}</p>
            : <ol className="mt-3 space-y-2">
              {course.lessons.map((item) => {
                const Icon = statusIcons[item.status];
                const number = t("academy.lessonNumber").replace("{value}", formatNumber.format(item.number));
                if (item.status === "locked") return (
                  <li key={item.number} className="flex min-w-0 items-start gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 text-sm">{number}<span className="block text-xs">{t("academy.status.locked")}</span></span>
                  </li>
                );
                const isSelected = item.id === lesson?.id;
                return (
                  <li key={item.number}>
                    <button type="button" aria-current={isSelected ? "step" : undefined}
                      onClick={() => { if (!isSelected) void loadLesson(item.id, true); }}
                      className={cn("flex w-full min-w-0 items-start gap-3 rounded-lg border px-3 py-2.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                        isSelected ? "border-blue-400 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/40" : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900")}>
                      <Icon className={cn("mt-0.5 size-4 shrink-0 text-blue-600 dark:text-blue-400", item.status === "completed" && "text-emerald-600 dark:text-emerald-400")} aria-hidden="true" />
                      <span className="min-w-0 text-sm">
                        <span className="block break-words font-semibold" dir="auto">{number} · {localText(item.title, language)}</span>
                        <span className="block text-xs text-slate-600 dark:text-slate-400">{t(`academy.status.${item.status}`)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>}
        </aside>
      </div>
    </div>
  );
}
