"use client";
import { Button } from "@/components/ui/button";
import type { CourseLesson } from "@/lib/academy/learner";
import { time, academyUrl } from "@/lib/academy/overview";
import Link from "next/link";
import { BookOpenCheck, ChevronRight } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import type { ManagedCourse } from "@/lib/academy/learner";
import { localText } from "./AcademyQuiz";

export function ContinueLearning({ course }: { course: ManagedCourse }) {
  const { language, t } = useLanguage();
  const next = course.lessons.find((l) => l.id === course.continueId);
  const seconds = Math.round((next?.durationMs ?? 0) / 1000);
  const copy = (key: string) => t("academy.managed." + key);
  return (
    <Link
      href={"/dashboard/academy?course=" + course.id}
      className="mb-5 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-colors hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-900"
    >
      <BookOpenCheck className="size-8 text-indigo-500" />
      <div className="min-w-0 flex-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {copy("yourPath")} · {course.level || localText(course.title, language)}
        </span>
        {next && (
          <>
            <div className="font-semibold">
              {next.moduleTitle} · {next.sourceId} {localText(next.title, language)}
            </div>
            <div className="flex items-center gap-3 text-xs tabular-nums">
              {seconds > 0 && Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")}{" "}
              <progress
                value={next.watched}
                max={100}
                aria-label={t("academy.progress")}
                className="h-1.5 w-28"
              />{" "}
              {next.watched}%
            </div>
          </>
        )}
      </div>
      <span className="flex items-center gap-1 text-sm font-semibold text-indigo-600 dark:text-indigo-300">
        {course.shared && course.phase !== "LEARNING"
          ? t("placement.entry")
          : copy(
              course.phase === "PLACEMENT"
                ? "discover"
                : course.pathComplete && !course.final
                  ? "results"
                  : "continue",
            )}
        <ChevronRight className="size-4 rtl:rotate-180" />
      </span>
    </Link>
  );
}

export function Thumbnail({ lesson, large = false }: { lesson: CourseLesson; large?: boolean }) {
  return (
    <span
      className={
        "relative block aspect-video shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 " +
        (large ? "w-32 sm:w-40" : "w-[5.5rem] sm:w-[7.5rem]")
      }
    >
      {lesson.cover ? (
        // Private, cookie-authenticated covers must bypass the shared image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          loading={large ? "eager" : "lazy"}
          className="size-full object-cover"
          src={lesson.cover}
        />
      ) : (
        <BookOpenCheck className="mx-auto h-full text-slate-400" />
      )}
      {!!lesson.durationMs && (
        <span
          dir="ltr"
          className="absolute bottom-1 end-1 rounded bg-black/85 px-1 text-[11px] font-semibold tabular-nums text-[#fff]"
        >
          {time(lesson.durationMs)}
        </span>
      )}
    </span>
  );
}

export function LearningCard({
  started,
  done,
  lesson,
  quiz,
  test,
  count,
  moduleCount,
  onContinue,
}: {
  started: boolean;
  done: boolean;
  lesson?: CourseLesson;
  quiz: boolean;
  test?: boolean;
  count: number;
  moduleCount: number;
  onContinue?: () => void;
}) {
  const { language } = useLanguage();
  const fa = language === "fa";
  const heading = done
    ? fa
      ? "همه درس‌های فعلی را به پایان رساندید!"
      : "You're all caught up!"
    : quiz
      ? fa
        ? "آزمون خود را تکمیل کنید"
        : "Complete Your Quiz"
      : started
        ? fa
          ? "ادامه یادگیری"
          : "Continue Learning"
        : fa
          ? "آموزش معامله‌گری را آغاز کنید"
          : "Start Your Trading Education";
  const button = done
    ? fa
      ? "مرور درس‌ها"
      : "Review lessons"
    : started
      ? fa
        ? "ادامه"
        : "Continue"
      : fa
        ? "شروع یادگیری"
        : "Start Learning";
  const show = started && lesson && !done;
  return (
    <section className="mb-5 flex min-w-0 flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900">
      {show ? (
        <Thumbnail lesson={lesson} large />
      ) : (
        <BookOpenCheck className="size-10 rounded-xl bg-blue-500/10 p-2 text-blue-600 dark:text-blue-300" />
      )}
      <div className="min-w-0 flex-1 basis-44 space-y-1">
        <h2 className="font-bold">{heading}</h2>
        {show ? (
          <>
            <p className="text-sm">
              <bdi>
                {lesson.moduleTitle} · {lesson.sourceId} · {localText(lesson.title, language)}
              </bdi>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <progress
                className="h-1.5 w-28 accent-blue-600"
                max={100}
                value={lesson.watched}
                aria-label={heading}
              />
              {lesson.watched}% · <bdi>{time(lesson.remainingMs)}</bdi> {fa ? "باقی‌مانده" : "remaining"}
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {moduleCount} {fa ? "بخش" : "modules"} · {count} {fa ? "درس" : "lessons"}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {test && (
          <Button asChild className="h-11" variant="outline">
            <Link href={academyUrl(null, language, "test")}>{fa ? "تعیین سطح" : "Take Placement Test"}</Link>
          </Button>
        )}
        {onContinue ? (
          <Button className="h-11" onClick={onContinue}>
            {fa ? "ادامه یادگیری" : "Continue Learning"}
          </Button>
        ) : (
          <Button className="h-11" asChild>
            <Link href={academyUrl(null, language, show && lesson.ready ? "open" : undefined)}>{button}</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
