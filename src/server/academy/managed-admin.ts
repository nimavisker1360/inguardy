import { Prisma } from "@prisma/client";
import { questionsSchema } from "@/lib/academy/content";
import {
  assetSchema,
  emptyProduction,
  productionSchema,
  videoLibraryId,
  type CourseSettings,
  type QualityReview,
} from "@/lib/academy/production";
import type { z } from "zod";
import type { draftSchema } from "@/lib/academy/production";
import prisma from "@/lib/prisma";
import { clearReview, invalidate, globalSettings, effective } from "./publication";
import { reviewRequired } from "@/lib/academy/publication";
import { reviewStatus } from "./validation";
export { changePublication } from "./publication";
import { AcademyError, catalogLock } from "./service";
import { validateRanges } from "./rules";

export async function adminCourses() {
  return prisma.academyCourse.findMany({
    orderBy: [{ sort: "asc" }, { id: "desc" }],
    include: {
      modules: { orderBy: { sort: "asc" } },
      lessons: {
        orderBy: { position: "asc" },
        select: {
          descriptionEn: true,
          descriptionFa: true,
          objectives: true,
          resources: true,
          passPercent: true,
          completion: true,
          quizSize: true,
          retryLimit: true,
          position: true,
          id: true,
          sourceId: true,
          moduleNumber: true,
          sourceStatus: true,
          published: true,
          titleEn: true,
          titleFa: true,
          nextLessonId: true,
          liveVersionId: true,
          versions: {
            where: { state: { notIn: ["CANCELLED", "ABANDONED"] } },
            select: { state: true, review: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      },
    },
  });
}

export async function listLibraryVideos() {
  const lessons = await prisma.academyLesson.findMany({
    where: { courseId: videoLibraryId },
    orderBy: { position: "desc" },
    select: {
      id: true,
      titleEn: true,
      published: true,
      liveVersionId: true,
      versions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, state: true, assets: true, error: true, snapshot: true },
      },
    },
  });
  return lessons.flatMap(({ id, titleEn, published, liveVersionId, versions: [video] }) =>
    video
      ? [
          {
            id,
            title: titleEn,
            versionId: video.id,
            state: video.state,
            error: video.error,
            assets: assetSchema.parse(video.assets ?? {}),
            published: published && liveVersionId === video.id,
            editable: video.state === "READY" && !video.snapshot,
          },
        ]
      : [],
  );
}

export async function getDraft(id: string) {
  const item = await prisma.academyLesson.findFirst({
    where: { id, courseId: { not: null } },
    include: { course: true, versions: { orderBy: { createdAt: "desc" } } },
  });
  if (!item) throw new AcademyError(404, "notFound");
  const rules = effective((await globalSettings(prisma)).global, item.course!);
  return {
    manualRequired: reviewRequired(rules),
    id,
    revision: item.revision,
    title: { en: item.titleEn, fa: item.titleFa },
    sourceContent: item.sourceContent,
    production: productionSchema.safeParse(item.production).data ?? emptyProduction,
    questions: questionsSchema
      .parse(item.questions)
      .map(({ prompt, options, explanation, category, weight, difficulty }) => ({
        prompt,
        options,
        explanation,
        category,
        weight,
        difficulty,
      })),
    answerKey: questionsSchema.parse(item.questions).map(({ correctIndex }) => correctIndex),
    versions: item.versions.map(
      ({
        id,
        language,
        active,
        percent,
        state,
        error,
        attempts,
        durationMs,
        uploadBytes,
        receivedBytes,
        assets,
        review,
        snapshot,
        reviewState,
        validationErrors,
        createdAt,
      }) => ({
        id,
        language,
        active,
        percent,
        state,
        error,
        attempts,
        durationMs,
        uploadBytes,
        receivedBytes,
        assets,
        review,
        reviewState: reviewStatus({ review, reviewState }, rules),
        validationErrors,
        frozen: Boolean(snapshot),
        createdAt,
      }),
    ),
    liveVersionId: item.liveVersionId,
    published: item.published,
    requiresRecording: item.moduleNumber === 11 || item.sourceStatus === "RECORDING_REQUIRED",
  };
}

export async function saveDraft(id: string, input: z.infer<typeof draftSchema>) {
  const questions = questionsSchema.safeParse(
    input.questions.map((question, i) => ({
      ...question,
      correctIndex: input.answerKey[i],
      explanation: question.explanation ?? { en: "", fa: "" },
    })),
  );
  if (!questions.success) throw new AcademyError(400, "invalidInput");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const updated = await tx.academyLesson.updateMany({
      where: { id, revision: input.revision, courseId: { not: null } },
      data: {
        titleEn: input.title.en,
        titleFa: input.title.fa,
        production: input.production,
        questions: questions.data,
        revision: { increment: 1 },
      },
    });
    if (!updated.count) throw new AcademyError(409, "contentChanged");
    await tx.academyVideoVersion.updateMany({
      where: { lessonId: id, snapshot: { equals: Prisma.DbNull } },
      data: clearReview,
    });
  });
  return getDraft(id);
}

export async function saveCourseSettings(id: string, input: CourseSettings) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const course = await tx.academyCourse.findUnique({ where: { id }, include: { lessons: true } });
    if (!course) throw new AcademyError(404, "notFound");
    if (course.revision !== input.revision) throw new AcademyError(409, "contentChanged");
    const lessonIds = new Set(course.lessons.flatMap(({ sourceId }) => (sourceId ? [sourceId] : [])));
    if (input.placement && !validateRanges(input.placement.ranges, lessonIds))
      throw new AcademyError(422, "placementRanges");
    if (input.placement?.count && input.placement.count > input.placement.questions.length)
      throw new AcademyError(422, "invalidInput");
    if (input.policy === "VIDEO_AND_MODULE_EXAM") {
      const modules = await tx.academyModule.findMany({
        where: { courseId: id, lessons: { some: { published: true, completion: null } } },
      });
      if (modules.some((m) => !m.exam)) throw new AcademyError(422, "examUnavailable");
    }
    if (input.policy === "VIDEO_AND_QUIZ") {
      const liveIds = course.lessons
        .filter((l) => l.published && !l.completion)
        .flatMap(({ liveVersionId }) => (liveVersionId ? [liveVersionId] : []));
      const live = await tx.academyVideoVersion.findMany({
        where: { id: { in: liveIds } },
        select: { snapshot: true, lesson: { select: { quizSize: true } } },
      });
      if (
        live.some(
          ({ snapshot, lesson }) =>
            questionsSchema.safeParse((snapshot as { questions?: unknown })?.questions).data?.length !==
            lesson.quizSize,
        )
      ) {
        throw new AcademyError(409, "fiveQuestionsRequired");
      }
    }
    await tx.academyVideoVersion.updateMany({
      where: { lesson: { courseId: id }, state: "READY", active: false },
      data: invalidate,
    });
    return tx.academyCourse.update({
      where: { id },
      data: {
        policy: input.policy,
        placement: input.placement ?? Prisma.DbNull,
        finalExam: input.finalExam ?? Prisma.DbNull,
        revision: { increment: 1 },
      },
    });
  });
}

export async function reviewVersion(id: string, revision: number, review: QualityReview) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-upload'), hashtext(${id}))::text`;
    const version = await tx.academyVideoVersion.findUnique({ where: { id }, include: { lesson: true } });
    if (!version || version.state !== "READY" || version.snapshot)
      throw new AcademyError(409, "reviewUnavailable");
    if (version.lesson.revision !== revision) throw new AcademyError(409, "contentChanged");
    return tx.academyVideoVersion.update({
      where: { id },
      data: {
        review,
        ...invalidate,
        reviewState:
          review.picture && review.sound && review.captions && review.charts
            ? "MANUALLY_APPROVED"
            : "NOT_REVIEWED",
      },
    });
  });
}
