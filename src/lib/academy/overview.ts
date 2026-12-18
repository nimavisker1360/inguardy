import type { CourseLesson, ManagedCourse } from "./learner";
import type { PlacementView } from "./placement";

export type Overview = { catalog: ManagedCourse[]; entry: PlacementView };

export function summarize(lessons: CourseLesson[]) {
  const required = lessons.filter((l) => l.access !== "EXEMPT");
  const completed = required.filter((l) => l.completed).length;
  return {
    completed,
    required: required.length,
    percent: required.length ? Math.floor((completed * 100) / required.length) : 0,
    duration: lessons.reduce((total, l) => total + (l.durationMs ?? 0), 0),
  };
}
export function modules(catalog: ManagedCourse[]) {
  return catalog.flatMap((course) => {
    const groups = new Map<number | null, CourseLesson[]>();
    for (const lesson of course.lessons) {
      const key = lesson.moduleNumber;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(lesson);
    }
    return Array.from(groups, ([number, lessons]) => ({
      key: course.id + "/" + number,
      number,
      course,
      lessons,
      ...summarize(lessons),
    }));
  });
}
export function step({ catalog, entry }: Overview) {
  const lessons = catalog.flatMap((c) => c.lessons);
  const started = catalog.some((c) => c.phase === "LEARNING");
  const current = catalog.find(
    (c) => c.phase === "LEARNING" && (!c.pathComplete || c.final || c.finalResult?.passed === false),
  );
  const direct =
    entry.direct?.status === "ready" ? lessons.find((l) => l.id === entry.direct?.id) : undefined;
  const lesson = current?.lessons.find((l) => l.id === current.continueId && !l.completed) ?? direct;
  const course = catalog.find((c) => c.lessons.some((l) => l.id === lesson?.id)) ?? current;
  const done = started && !current && lessons.every((l) => l.completed || l.access === "EXEMPT");
  const quiz = lesson?.quizState === "ready" || lesson?.quizState === "retry";
  return { started, lesson, course, done, direct, quiz, lessons, ...summarize(lessons) };
}
export function time(ms = 0) {
  const s = Math.ceil(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ":" + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) +
    ":" +
    two(s % 60)
  );
}
export function academyUrl(course?: string | null, locale = "en", action?: "open" | "test") {
  const params = new URLSearchParams();
  if (course) params.set("course", course);
  if (locale === "fa") params.set("lang", "fa");
  if (action) params.set(action, "1");
  return "/dashboard/academy" + (params.size ? "?" + params : "");
}
