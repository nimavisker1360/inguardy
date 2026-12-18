"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock3,
  GraduationCap,
  Layers3,
  LockKeyhole,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { academyUrl, modules, step, time, type Overview } from "@/lib/academy/overview";
import { scope, type PlacementView } from "@/lib/academy/placement";
import type { CourseLesson } from "@/lib/academy/learner";
import type { LearningText } from "@/lib/academy/types";
import { localText } from "./AcademyQuiz";
import { LanguageChoice, PlacementEntry } from "./Placement";
import { LearningCard, Thumbnail } from "./ContinueLearning";
import { academyRequest } from "./managed-client";

const panel =
  "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-600 dark:text-slate-300";
const chip = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold";
const tab =
  "inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium hover:bg-sky-100 dark:hover:bg-sky-900";
const selectedTab = tab + " bg-blue-600 text-white hover:bg-blue-700 dark:hover:bg-blue-700";
type Group = ReturnType<typeof modules>[number];

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="block h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
    >
      <span
        className={"block h-full rounded-full " + (value === 100 ? "bg-emerald-500" : "bg-blue-500")}
        style={{ width: value + "%" }}
      />
    </span>
  );
}

function LessonRow({
  lesson: l,
  available,
  active,
  choose,
}: {
  lesson: CourseLesson;
  available: boolean;
  active: boolean;
  choose: () => void;
}) {
  const { language } = useLanguage();
  const fa = language === "fa";
  const quiz = {
    none: fa ? "بدون آزمون" : "No quiz",
    locked: fa ? "آزمون قفل است" : "Quiz locked",
    ready: fa ? "آزمون آماده" : "Quiz ready",
    retry: fa ? "تکرار آزمون" : "Retry quiz",
    passed: fa ? "آزمون قبول شده" : "Quiz passed",
    limit: fa ? "پایان فرصت آزمون" : "Quiz limit reached",
  }[l.quizState ?? "none"];
  const exempt = l.access === "EXEMPT";
  const status = l.completed
    ? fa
      ? "تکمیل شده"
      : "Completed"
    : exempt
      ? fa
        ? "معاف"
        : "Exempt"
      : !available
        ? fa
          ? "قفل"
          : "Locked"
        : l.watched
          ? fa
            ? "ادامه"
            : "Resume"
          : fa
            ? "پخش"
            : "Play";
  const Icon = l.completed ? CheckCircle2 : !available ? LockKeyhole : l.watched ? RotateCcw : Play;
  const desc = l.description && localText(l.description, language);
  const needed = Math.ceil(((l.quizSize ?? 0) * (l.passPercent ?? 0)) / 100);
  return (
    <button
      type="button"
      data-lesson={l.sourceId}
      aria-current={active ? "step" : undefined}
      onClick={choose}
      className={
        "flex w-full min-w-0 items-center gap-3 border-t border-slate-100 px-3 py-3 text-start hover:bg-slate-50 focus-visible:outline-blue-500 sm:gap-5 sm:px-5 dark:border-slate-800 dark:hover:bg-sky-900/30 " +
        (active ? "bg-blue-50/70 dark:bg-blue-950/40" : "")
      }
    >
      <Thumbnail lesson={l} />
      <span className="min-w-0 grow space-y-1.5 break-words">
        <span className="block text-sm font-semibold sm:text-base">
          <bdi>
            {l.sourceId} · {localText(l.title, language)}
          </bdi>
        </span>
        <span className={"block text-xs leading-5 " + muted} dir="auto">
          {desc ||
            (needed
              ? fa
                ? `پس از تماشا، به ${needed} سؤال از ${l.quizSize} سؤال پاسخ درست دهید.`
                : `Watch the lesson and pass the quiz with ${needed} of ${l.quizSize} correct.`
              : null)}
        </span>
        <span className={"flex flex-wrap items-center gap-x-2 gap-y-1 text-xs " + muted}>
          <span className="w-14 sm:w-20">
            <Bar label={l.sourceId} value={l.completed ? 100 : l.watched} />
          </span>
          {!exempt && <span>{l.completed ? 100 : l.watched}%</span>}
          <span>{quiz}</span>
          <span className="sm:hidden">· {status}</span>
        </span>
      </span>
      <span
        className={
          "flex shrink-0 items-center gap-2 text-xs font-semibold " +
          (l.completed
            ? "text-emerald-600 dark:text-emerald-400"
            : available
              ? "text-blue-600 dark:text-blue-300"
              : muted)
        }
      >
        <Icon className="size-4" />
        <span className="hidden sm:block">{status}</span>
      </span>
    </button>
  );
}

function Section({
  group: g,
  active,
  direct,
  choose,
  defaultOpen,
}: {
  group: Group;
  defaultOpen: boolean;
  active?: string;
  direct?: string;
  choose: (l: CourseLesson) => void;
}) {
  const { language } = useLanguage();
  const fa = language === "fa";
  const [first] = g.lessons;
  const available = (l: CourseLesson) => l.ready || direct === l.id;
  const locked = !g.lessons.some(available);
  const current = g.lessons.some((l) => l.id === active);
  const [expanded, expand] = useState(current || defaultOpen);
  useEffect(() => {
    if (current) expand(true);
  }, [current]);
  const label = first.moduleTitle || localText(g.course.title, language);
  const desc =
    first.moduleDescription ||
    (g.course.lessons.length === g.lessons.length ? g.course.description : "") ||
    (g.lessons.length > 1
      ? (fa ? "از " : "From ") +
        localText(first.title, language) +
        (fa ? " تا " : " to ") +
        localText(g.lessons[g.lessons.length - 1].title, language)
      : "");
  const state = !g.required
    ? fa
      ? "معاف"
      : "Exempt"
    : g.percent === 100
      ? fa
        ? "تکمیل شده"
        : "Completed"
      : locked
        ? fa
          ? "قفل"
          : "Locked"
        : g.completed || first.watched
          ? fa
            ? "در حال یادگیری"
            : "In progress"
          : fa
            ? "در دسترس"
            : "Available";
  return (
    <section
      data-module={g.number}
      className={panel + " overflow-hidden " + (current ? "ring-1 ring-blue-400/60" : "")}
    >
      <h3>
        <button
          aria-expanded={expanded}
          className="flex w-full items-start gap-3 p-4 text-start sm:gap-5 sm:p-5"
          onClick={() => expand(!expanded)}
        >
          <span className="min-w-0 grow space-y-2">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
              <span className="uppercase tracking-wider text-blue-700 dark:text-blue-300">
                {fa ? "بخش" : "Module"} {String(g.number ?? "").padStart(2, "0")}
              </span>
              <span
                className={
                  chip +
                  (g.percent === 100
                    ? " bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : locked
                      ? " bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      : " bg-blue-500/10 text-blue-700 dark:text-blue-300")
                }
              >
                {g.percent === 100 ? (
                  <CheckCircle2 className="size-3" />
                ) : locked ? (
                  <LockKeyhole className="size-3" />
                ) : null}
                {state}
              </span>
            </span>
            <span className="block text-lg font-bold leading-tight">
              <bdi>{label}</bdi>
            </span>
            {desc && (
              <span className={"block text-sm " + muted}>
                <bdi>{desc}</bdi>
              </span>
            )}
            <span
              className={
                "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium tabular-nums sm:text-sm " +
                muted
              }
            >
              <span>
                {g.lessons.length} {fa ? "درس" : "lessons"}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock3 className="size-3.5" />
                <bdi>{time(g.duration)}</bdi>
              </span>
              <span>
                {g.completed}/{g.lessons.length} {fa ? "تکمیل شده" : "completed"}
              </span>
              <span className="ms-auto">{g.percent}%</span>
            </span>
            <Bar value={g.percent} label={label} />
          </span>
          <ChevronDown
            aria-hidden
            className={"mt-1 size-5 shrink-0 transition-transform " + (expanded ? "rotate-180" : "")}
          />
        </button>
      </h3>
      <div hidden={!expanded}>
        {g.lessons.map((l) => (
          <LessonRow
            key={l.id}
            lesson={l}
            active={l.id === active}
            available={available(l)}
            choose={() => choose(l)}
          />
        ))}
      </div>
    </section>
  );
}

export function LearningPath({
  data,
  filter,
  legacy,
  others,
  selected,
  player,
  finalPanel,
  onOpen,
  onEntry,
  onClose,
  test,
}: {
  data: Overview;
  filter?: string;
  test?: boolean;
  legacy: boolean;
  others: { id: string; title: LearningText }[];
  selected?: string;
  player: ReactNode;
  finalPanel: ReactNode;
  onOpen: (id: string) => void;
  onEntry: (view: PlacementView) => void;
  onClose: () => void;
}) {
  const { language, t } = useLanguage();
  const fa = language === "fa";
  const { catalog, entry } = data;
  const { started, lesson, course, done, direct, quiz, lessons, completed, percent, duration, required } =
    step(data);
  const groups = modules(catalog);
  const visible = groups.filter((g) => !filter || g.course.id === filter);
  const focused = catalog.find((c) => c.id === filter);
  const technical = focused?.slug === scope[1];
  const beginner = catalog.find((c) => c.slug === scope[0]);
  const current = selected ?? (entry.result ? entry.starts?.[0]?.id : lesson?.id);
  const active = visible.some((g) => g.lessons.some((l) => l.id === current)) ? current : undefined;
  const level =
    entry.result?.level ||
    catalog.find((c) => c.level)?.level ||
    lesson?.difficulty ||
    course?.difficulty ||
    beginner?.difficulty ||
    (fa ? "تعیین نشده" : "Not assessed");
  const [locked, setLocked] = useState<CourseLesson>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canTest = !started && !entry.result && !!(entry.canTest || entry.ongoing);
  const showEntry = !started && (!technical || !!entry.result || test);
  const url = (id?: string | null) => academyUrl(id, language);
  const outside = !!filter && course && course.id !== filter;
  const title = fa ? "مسیر یادگیری شما" : "Your Learning Path";
  const explanation =
    technical && !beginner && !started
      ? fa
        ? "ابتدا دسترسی به دوره مقدماتی را فعال کنید."
        : "Access to Foundations is required to start this path."
      : fa
        ? "درس فعلی را کامل کنید و آزمون آن را بگذرانید تا گام بعدی باز شود."
        : "Complete your current lesson and pass its quiz to unlock the next step in your learning path.";
  async function choose(item: CourseLesson) {
    dialog.current?.close();
    if (item.ready) {
      onOpen(item.id);
      return;
    }
    if (item.id !== direct?.id) {
      setLocked(item);
      dialog.current?.showModal();
      return;
    }
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await academyRequest<PlacementView>("/api/dashboard/academy/managed/placement", "POST", {
        action: started ? "advance" : "direct",
        locale: language,
      });
      if (!result.continueId) throw new Error("requestFailed");
      window.location.assign(academyUrl(filter ? result.continueId : null, language, "open"));
    } catch {
      setError(
        fa
          ? "مسیر تغییر کرده است. صفحه را تازه کنید."
          : "Your path changed. Refresh to see available lessons.",
      );
      setBusy(false);
    }
  }
  const continueLesson = () => {
    if (!lesson) return;
    if (outside && lesson.id !== direct?.id)
      window.location.assign(academyUrl(course.id, language, lesson.ready ? "open" : undefined));
    else void choose(lesson);
  };
  const viewTest = (
    <Button asChild variant="outline" className="h-11">
      <Link href={academyUrl(null, language, "test") + "#placement-test"}>
        {fa ? "تعیین سطح" : "Take Placement Test"}
      </Link>
    </Button>
  );
  return (
    <main
      dir={fa ? "rtl" : "ltr"}
      lang={language}
      className="mx-auto min-w-0 max-w-6xl space-y-5 pb-12 text-slate-950 dark:text-slate-50"
    >
      <header className={panel + " space-y-4 p-4 sm:p-6"}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
            <p className={"mt-1 text-sm " + muted}>
              {fa
                ? "مهارت معامله‌گری خود را درس به درس ارتقا دهید."
                : "Build your trading skills, one lesson at a time."}
            </p>
          </div>
          <LanguageChoice
            value={language}
            set={(locale) => window.location.assign(academyUrl(filter, locale))}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm font-medium">
          <span className={chip + " bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"}>
            <GraduationCap className="size-4" />
            {level}
          </span>
          <span className="inline-flex items-center gap-2">
            <Layers3 className="size-4 text-blue-500" />
            {groups.length} {fa ? "بخش" : "modules"}
          </span>
          <span className="inline-flex items-center gap-2">
            <BookOpen className="size-4 text-blue-500" />
            {lessons.length} {fa ? "درس" : "lessons"}
          </span>
          <span className="inline-flex items-center gap-2">
            <Clock3 className="size-4 text-blue-500" />
            <bdi>{time(duration)}</bdi> {fa ? "زمان کل" : "total"}
          </span>
        </div>
        <div className="space-y-2">
          <div className="flex justify-between gap-2 text-sm font-semibold">
            <span>
              {completed} / {required} {fa ? "درس تکمیل شده" : "lessons completed"}
              {required < lessons.length && (
                <>
                  {" "}
                  · {lessons.length - required} {fa ? "معاف" : "exempt"}
                </>
              )}
            </span>
            <span>{percent}%</span>
          </div>
          <Bar label={title} value={percent} />
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {player && (
        <div className="space-y-2">
          <Button variant="ghost" onClick={onClose}>
            <X className="size-4" />
            {fa ? "بستن پخش‌کننده" : "Close player"}
          </Button>
          {player}
        </div>
      )}
      {finalPanel}
      {!player && showEntry && (
        <PlacementEntry onEntry={onEntry} initial={entry} filter={filter} focusTest={test} />
      )}
      {!player && started && (done || (lesson && !outside)) && (
        <LearningCard
          started
          done={done}
          quiz={quiz}
          lesson={lesson}
          moduleCount={groups.length}
          count={lessons.length}
          onContinue={done ? undefined : continueLesson}
        />
      )}
      {player && direct && started && (
        <Button disabled={busy} onClick={() => void choose(direct)}>
          {t("academy.managed.next")} · {direct.sourceId}
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Button>
      )}
      <section className="space-y-3" id="curriculum">
        <h2 className="text-xl font-bold">{fa ? "برنامه آموزشی" : "Curriculum"}</h2>
        <nav aria-label={fa ? "دوره‌ها" : "Courses"} className="flex flex-wrap items-center gap-1">
          <Link
            scroll={false}
            className={!filter ? selectedTab : tab}
            aria-current={!filter ? "page" : undefined}
            href={url()}
          >
            {fa ? "همه دوره‌ها" : "All Courses"}
          </Link>
          {catalog.map((c) => (
            <Link
              scroll={false}
              key={c.id}
              href={url(c.slug)}
              className={c.id === filter ? selectedTab : tab}
              aria-current={c.id === filter ? "page" : undefined}
            >
              {localText(c.title, language).replace(/^Inguardy /, "")}
            </Link>
          ))}
          {others.map((c) => (
            <Link className={tab} key={c.id} href={url(c.id)}>
              {localText(c.title, language)}
            </Link>
          ))}
          {legacy && (
            <Link className={tab} href={url("legacy")}>
              {t("academy.managed.legacy")}
            </Link>
          )}
        </nav>
        {technical &&
          ((!started && !entry.result) || (started && outside && !done && focused?.phase !== "LEARNING")) && (
            <div className={panel + " flex flex-wrap items-center gap-3 p-4 text-sm"}>
              <LockKeyhole className="size-5 text-blue-500" />
              <p className="min-w-0 grow basis-52">
                {fa
                  ? "برای باز شدن این دوره ابتدا دوره مقدماتی را کامل کنید."
                  : "Complete Foundations of Trading to unlock Technical Analysis."}{" "}
                {canTest &&
                  (fa ? "یا آزمون تعیین سطح را انجام دهید." : "You can also take the placement test.")}
              </p>
              {beginner && (
                <Button asChild variant="outline" className="h-11">
                  <Link href={url(beginner.slug)}>{fa ? "پیش‌نیازها" : "View Prerequisites"}</Link>
                </Button>
              )}
              {canTest && viewTest}
            </div>
          )}
        {outside && started && lesson && (
          <Button className="h-11" variant="outline" onClick={continueLesson}>
            {fa ? "ادامه درس فعلی" : "Continue Current Lesson"}
          </Button>
        )}
        {visible.map((g, i) => (
          <div key={g.key} className="space-y-3">
            {visible[i - 1]?.course.id !== g.course.id && (
              <h3 className={"mt-5 text-sm font-semibold " + muted}>{localText(g.course.title, language)}</h3>
            )}
            <Section
              group={g}
              defaultOpen={!active && i === 0}
              active={active}
              direct={direct?.id}
              choose={(l) => void choose(l)}
            />
          </div>
        ))}
        {!visible.length && <p>{fa ? "هنوز درسی منتشر نشده است." : "No lessons have been published yet."}</p>}
      </section>
      <dialog
        ref={dialog}
        aria-labelledby="lesson-lock"
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl bg-white p-6 text-slate-950 shadow-2xl backdrop:bg-slate-950/60 dark:bg-slate-900 dark:text-white"
      >
        <div className="flex items-center justify-between">
          <LockKeyhole className="size-6 text-blue-500" />
          <Button
            variant="ghost"
            size="icon"
            aria-label={fa ? "بستن" : "Close"}
            onClick={() => dialog.current?.close()}
          >
            <X className="size-5" />
          </Button>
        </div>
        <h2 id="lesson-lock" className="mt-3 text-xl font-bold">
          {locked?.access === "EXEMPT"
            ? fa
              ? "معافیت بر اساس تعیین سطح"
              : "Exempt by placement"
            : fa
              ? "این درس اکنون قفل است."
              : "This lesson is currently locked."}
        </h2>
        <p className="mt-2 text-sm font-medium">
          <bdi>
            {locked?.sourceId} · {locked && localText(locked.title, language)}
          </bdi>
        </p>
        <p className={"my-4 text-sm leading-6 " + muted}>
          {locked?.access === "EXEMPT"
            ? fa
              ? "این درس در مسیر شما الزامی نیست."
              : "Your learning path skips this lesson. It does not count as completed."
            : explanation}
        </p>
        <div className="flex flex-wrap gap-2">
          {lesson && (
            <Button className="h-11" onClick={continueLesson}>
              {started
                ? fa
                  ? "ادامه درس فعلی"
                  : "Continue Current Lesson"
                : fa
                  ? "شروع یادگیری"
                  : "Start Learning"}
            </Button>
          )}
          <Button variant="outline" asChild className="h-11">
            <a href={url(course?.slug) + "#curriculum"}>{fa ? "پیش‌نیازها" : "View Prerequisites"}</a>
          </Button>
          {canTest && viewTest}
        </div>
      </dialog>
    </main>
  );
}
