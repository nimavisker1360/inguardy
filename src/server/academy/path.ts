import type { Prisma, AcademyLesson } from "@prisma/client";
import { finalSchema } from "@/lib/academy/production";
import { AcademyError } from "./service";

type Db = Prisma.TransactionClient;
export async function learningPath(db: Db, userId: string, courseId: string) {
  const enrollment = await db.academyEnrollment.findUnique({
    where: { userId_courseId: { userId, courseId } },
  });
  const rows = await db.academyLesson.findMany({
    where: { courseId },
    orderBy: { position: "asc" },
    select: {
      id: true,
      sourceId: true,
      position: true,
      moduleNumber: true,
      titleEn: true,
      titleFa: true,
      descriptionEn: true,
      descriptionFa: true,
      completion: true,
      retryLimit: true,
      quizSize: true,
      passPercent: true,
      published: true,
      liveVersionId: true,
      module: {
        select: { title: true, description: true, difficulty: true, prerequisite: true, published: true },
      },
      progress: { where: { userId } },
    },
  });
  for (const row of rows) if (row.module && !row.module.published) row.published = false;
  const start =
    rows.find((l) => l.id === enrollment?.startLessonId)?.position ??
    (enrollment?.startLessonId
      ? (
          await db.academyLesson.findUnique({
            where: { id: enrollment.startLessonId },
            select: { position: true },
          })
        )?.position
      : undefined);
  let blocked = !start;
  // A future draft cannot displace an already published successor.
  const published = rows.some((l) => l.published && l.position >= (start ?? 0));
  const path = rows.map((l) => {
    const p = l.progress[0];
    const exempt = start ? Boolean(l.position < start || p?.exempted) : p?.access === "EXEMPT";
    if (
      !exempt &&
      l.module?.prerequisite &&
      !rows.some((previous) => previous.moduleNumber === l.module!.prerequisite && previous.published)
    )
      blocked = true;
    const included = !exempt && (l.published || (!published && l.module?.published !== false));
    const access = exempt
      ? ("EXEMPT" as const)
      : !included || blocked
        ? ("LOCKED" as const)
        : ("OPEN" as const);
    if (included && !p?.completedAt) blocked = true;
    return { ...l, access, included };
  });
  return {
    path,
    enrollment,
    done: !blocked && published && path.some((l) => l.included),
  };
}

export async function syncPath(db: Db, userId: string, courseId: string) {
  const result = await learningPath(db, userId, courseId);
  for (const l of result.path) {
    if ((l.progress[0]?.access ?? "LOCKED") === l.access) continue;
    const key = { userId, lessonId: l.id };
    const p = await db.academyProgress.upsert({
      where: { userId_lessonId: key },
      create: { ...key, access: l.access },
      update: { access: l.access },
    });
    l.progress = [p];
  }
  if (result.enrollment) {
    const course = await db.academyCourse.findUniqueOrThrow({
      where: { id: courseId },
      select: { finalExam: true },
    });
    const passed =
      !course.finalExam ||
      (await db.academyFinalAttempt.findFirst({
        where: {
          userId,
          courseId,
          passed: true,
          createdAt: { gt: result.enrollment.resetAt ?? new Date(0) },
        },
      }));
    const finished = Boolean(result.done && passed);
    if (finished !== Boolean(result.enrollment.finishedAt))
      await db.academyEnrollment.update({
        where: { userId_courseId: { userId, courseId } },
        data: { finishedAt: finished ? new Date() : null },
      });
  }
  return result;
}

export async function examFor(db: Db, lesson: AcademyLesson, policy: string, userId: string) {
  if (!lesson.courseId || !lesson.moduleNumber) return null;
  const { path } = await learningPath(db, userId, lesson.courseId);
  if (path.some((l) => l.moduleNumber === lesson.moduleNumber && l.position > lesson.position && l.included))
    return null;
  const m = await db.academyModule.findUnique({
    where: { courseId_number: { courseId: lesson.courseId, number: lesson.moduleNumber } },
  });
  const exam = finalSchema.safeParse(m?.exam).data;
  if (!exam && policy === "VIDEO_AND_MODULE_EXAM") throw new AcademyError(409, "examUnavailable");
  return exam ?? null;
}
