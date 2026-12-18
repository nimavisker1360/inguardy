import prisma from "@/lib/prisma";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";
import { AcademyError } from "./service";

const mean = (values: number[]) =>
  values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
const day = (date: Date) => date.toISOString().slice(0, 10);
function week(date: Date) {
  const start = new Date(date);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return day(start);
}
function group<T>(rows: T[], key: (row: T) => string, value: (items: T[]) => number) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  return Array.from(groups, ([label, list]) => ({ label, value: value(list) })).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
}
export async function overview(params: URLSearchParams) {
  const from = new Date(params.get("from") ?? ""),
    to = new Date(params.get("to") ?? "");
  if (!(from <= to) || to.getTime() - from.getTime() > 366 * 86400000)
    throw new AcademyError(422, "invalidInput");
  to.setUTCDate(to.getUTCDate() + 1);
  const range = { gte: from, lt: to };
  const [courses, modules, lessons, enrolled, watch, attempts, waiting, versions] = await Promise.all([
    prisma.academyCourse.count(),
    prisma.academyModule.count(),
    prisma.academyLesson.findMany({
      where: { courseId: { not: null } },
      select: {
        id: true,
        sourceId: true,
        titleEn: true,
        published: true,
        courseId: true,
        progress: { where: { completedAt: range }, select: { userId: true } },
      },
    }),
    prisma.academyEnrollment.findMany({
      where: { startLessonId: { not: "" } },
      select: {
        userId: true,
        courseId: true,
        finishedAt: true,
        createdAt: true,
        user: {
          select: {
            academyProgress: {
              where: { lesson: { courseId: { not: null }, published: true } },
              select: { lesson: { select: { courseId: true } }, completedAt: true, access: true },
            },
          },
        },
      },
    }),
    prisma.academyWatchDay.findMany({
      where: { day: range },
      select: {
        userId: true,
        ms: true,
        day: true,
        playback: { select: { version: { select: { lessonId: true } } } },
      },
    }),
    prisma.academyAttempt.findMany({
      where: { createdAt: range, progress: { lesson: { courseId: { not: null } } } },
      select: { score: true, passed: true, lessonId: true, userId: true, createdAt: true },
    }),
    prisma.academyActivity.findMany({
      where: { event: "placement-start", createdAt: range },
      select: { userId: true, courseId: true },
    }),
    prisma.academyVideoVersion.groupBy({
      where: { state: { notIn: ["ABANDONED", "CANCELLED"] } },
      by: ["active", "lessonId"],
      _count: true,
    }),
  ]);
  const students = (list: { userId: string }[]) => new Set(list.map((x) => x.userId)).size;
  const finished = enrolled.filter((e) => e.finishedAt && e.finishedAt >= from && e.finishedAt < to);
  const title = (id: string) => {
    const l = lessons.find((x) => x.id === id);
    return l ? l.sourceId + " · " + l.titleEn + " (" + l.courseId + ")" : id;
  };
  const percent = enrolled.flatMap((e) => {
    const p = e.user.academyProgress.filter((p) => p.lesson.courseId === e.courseId);
    const n =
      lessons.filter((l) => l.courseId === e.courseId && l.published).length -
      p.filter((x) => x.access === "EXEMPT").length;
    return n ? [(100 * p.filter((x) => x.completedAt && x.access !== "EXEMPT").length) / n] : [];
  });
  const live = versions
    .filter((v) => v.active && lessons.find((l) => l.id === v.lessonId)?.published)
    .reduce((a, b) => a + b._count, 0);
  const minutes = (list: typeof watch) => Math.round(list.reduce((s, w) => s + w.ms, 0) / 600) / 100;
  return {
    metrics: {
      "Total students": students(enrolled),
      "Active students": students([...watch, ...attempts]),
      Courses: courses,
      Modules: modules,
      Lessons: lessons.length,
      "Published videos": live,
      "Draft videos": versions.reduce((a, b) => a + b._count, 0) - live,
      "Watch hours": +(minutes(watch) / 60).toFixed(2),
      "Avg. completion (%)": mean(percent),
      "Avg. quiz (%)": mean(attempts.map((a) => a.score)),
      "Course completion (%)": mean(enrolled.map((e) => (e.finishedAt ? 100 : 0))),
      "Awaiting placement": students(
        waiting.filter((w) => !enrolled.some((e) => e.courseId === w.courseId && e.userId === w.userId)),
      ),
      "Failed a quiz": students(attempts.filter((a) => !a.passed)),
      "Completed a course": students(finished),
    },
    charts: {
      "Daily watch minutes": group(watch, (w) => day(w.day), minutes),
      "Weekly active students": group(
        [
          ...watch.map((w) => ({ userId: w.userId, date: w.day })),
          ...attempts.map((a) => ({ userId: a.userId, date: a.createdAt })),
        ],
        (w) => week(w.date),
        students,
      ),
      "Course completions": group(
        finished,
        (e) => day(e.finishedAt!),
        (a) => a.length,
      ),
      "Quiz performance (%)": group(
        attempts,
        (a) => day(a.createdAt),
        (a) => mean(a.map((x) => x.score))!,
      ),
      "Lesson drop-off (%)": group(
        watch,
        (w) => title(w.playback.version.lessonId),
        (a) => {
          const completed = new Set(
            lessons.find((l) => l.id === a[0].playback.version.lessonId)?.progress.map((p) => p.userId),
          );
          return Math.round((100 * students(a.filter((w) => !completed.has(w.userId)))) / students(a));
        },
      ),
      "Most watched (min)": group(watch, (w) => title(w.playback.version.lessonId), minutes).sort(
        (a, b) => b.value - a.value,
      ),
      "Most difficult (% failed)": group(
        attempts,
        (w) => title(w.lessonId),
        (a) => Math.round((100 * a.filter((x) => !x.passed).length) / a.length),
      ).sort((a, b) => b.value - a.value),
    },
  };
}

export async function students(params: URLSearchParams) {
  const q = params.get("q")?.trim().slice(0, 120) ?? "",
    id = params.get("id") ?? undefined;
  const page = Math.max(0, Math.min(100000, Number(params.get("page")) || 0));
  const rows = await prisma.user.findMany({
    where: {
      id,
      role: "USER",
      OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }],
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 30,
    skip: Math.floor(page) * 30,
    select: {
      id: true,
      name: true,
      email: true,
      subscriptions: { where: activeSubscriptionWhere(), select: { plan: { select: { name: true } } } },
      academyEnrollments: {
        select: {
          courseId: true,
          level: true,
          startLessonId: true,
          finishedAt: true,
          placementScore: true,
          createdAt: true,
          course: {
            select: {
              titleEn: true,
              lessons: {
                where: { published: true },
                orderBy: { position: "asc" },
                select: { id: true, titleEn: true, sourceId: true, moduleNumber: true },
              },
            },
          },
          finalAttempts: id ? { select: { createdAt: true, score: true, passed: true } } : false,
        },
      },
      academyProgress: {
        where: { lesson: { courseId: { not: null } } },
        select: {
          lessonId: true,
          completedAt: true,
          access: true,
          updatedAt: true,
          attempts: { select: { score: true, passed: true, createdAt: true } },
        },
      },
      academyPlayback: {
        select: {
          heartbeat: true,
          completedAt: true,
          contiguousMs: true,
          version: { select: { lessonId: true } },
          days: { select: { ms: true } },
        },
      },
    },
  });
  const timeline = id
    ? await prisma.academyActivity.findMany({
        where: { userId: id },
        orderBy: { createdAt: "desc" },
        take: 500,
      })
    : [];
  return {
    timeline,
    rows: rows.map((u) => {
      const attempts = u.academyProgress.flatMap((p) => p.attempts);
      const activity = [
        ...u.academyProgress.map((p) => p.updatedAt),
        ...u.academyPlayback.flatMap((p) => (p.heartbeat ? [p.heartbeat] : [])),
      ].sort((a, b) => +b - +a)[0];
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        subscription: u.subscriptions.map((s) => s.plan.name).join(", ") || "No active plan",
        minutes: Math.round(u.academyPlayback.flatMap((v) => v.days).reduce((s, v) => s + v.ms, 0) / 60000),
        last: activity,
        average: mean(attempts.map((a) => a.score)),
        failed: attempts.filter((a) => !a.passed).length,
        courses: u.academyEnrollments.map((e) => {
          const list = e.course.lessons.map((l) => ({
            ...l,
            progress: u.academyProgress.find((p) => p.lessonId === l.id),
            videos: id ? u.academyPlayback.filter((v) => v.version.lessonId === l.id) : undefined,
          }));
          const required = list.filter((l) => l.progress?.access !== "EXEMPT");
          const done = required.filter((l) => l.progress?.completedAt).length;
          const next = required.find((l) => !l.progress?.completedAt);
          return {
            id: e.courseId,
            title: e.course.titleEn,
            level: e.level,
            score: e.placementScore,
            assigned: e.startLessonId,
            finished: e.finishedAt,
            done,
            total: required.length,
            current: next ? "M" + next.moduleNumber + " · " + next.sourceId + " " + next.titleEn : "",
            list: id ? list : undefined,
            finals: e.finalAttempts,
          };
        }),
      };
    }),
  };
}
