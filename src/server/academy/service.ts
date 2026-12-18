import { createHash } from "node:crypto";
import { Prisma, type AcademyLesson } from "@prisma/client";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { questionsSchema, type LessonInput } from "@/lib/academy/content";
import type { CourseView, LessonDetail, LessonListItem, QuizResult } from "@/lib/academy/types";
import { resolveMedia } from "./media";
import { advancePlayback, emptyPlayback, readRanges, watchedPercent, type PlaybackInput } from "./playback";

export class AcademyError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export const catalogLock = 87152941008261;
const lessonOrder = { position: "asc" } as const;

async function loadCatalog(db: Prisma.TransactionClient, userId: string) {
  return db.academyLesson.findMany({
    where: { courseId: null, OR: [{ published: true }, { progress: { some: { userId, passedAt: { not: null } } } }] },
    orderBy: lessonOrder,
    include: { progress: { where: { userId } } },
  });
}

type Catalog = Awaited<ReturnType<typeof loadCatalog>>;
type CatalogLesson = Catalog[number];

function canOpen(lessons: Catalog, index: number) {
  if (lessons[index].progress[0]?.passedAt) return true;
  for (let previous = index - 1; previous >= 0; previous--) {
    if (lessons[previous].published) return Boolean(lessons[previous].progress[0]?.passedAt);
  }
  return true;
}

async function authorizedLesson(db: Prisma.TransactionClient, userId: string, lessonId: string) {
  const catalog = await loadCatalog(db, userId);
  const index = catalog.findIndex(({ id }) => id === lessonId);
  if (index === -1) throw new AcademyError(404, "notFound");
  if (!canOpen(catalog, index)) throw new AcademyError(403, "locked");
  return { lesson: catalog[index], number: index + 1 };
}

function mediaVersion(lesson: AcademyLesson) {
  return createHash("sha256").update(JSON.stringify([lesson.videoKey, lesson.durationMs])).digest("hex");
}

function lessonState(lesson: CatalogLesson) {
  const progress = lesson.progress[0];
  const version = mediaVersion(lesson);
  const playback = progress?.mediaVersion === version
    ? { ...progress, ranges: readRanges(progress.ranges) }
    : emptyPlayback;
  const watched = lesson.durationMs ? watchedPercent(playback.ranges, lesson.durationMs) : 0;
  const parsed = questionsSchema.safeParse(lesson.questions);
  const questions = parsed.success ? parsed.data : [];
  return { progress, version, playback, watched, questions, viewed: playback.ended && watched >= lesson.watchPercent };
}

async function prepareLesson(lesson: CatalogLesson) {
  const state = lessonState(lesson);
  const video = lesson.durationMs ? await resolveMedia(lesson.videoKey) : null;
  return { ...state, video, ready: Boolean(video && state.questions.length) };
}

function lessonStatus(state: Awaited<ReturnType<typeof prepareLesson>>): LessonDetail["status"] {
  if (state.progress?.passedAt) return "completed";
  if (!state.ready) return "preparing";
  if (state.viewed) return state.progress?.lastAttemptPassed === false ? "failed" : "quizReady";
  return state.playback.playbackId ? "watching" : "ready";
}

function localTitle(lesson: AcademyLesson) {
  return { en: lesson.titleEn, fa: lesson.titleFa };
}

export async function getCourse(userId: string): Promise<CourseView> {
  const catalog = await loadCatalog(prisma, userId);
  const lessons = await Promise.all(catalog.map(async (lesson, index): Promise<LessonListItem> => {
    const number = index + 1;
    if (!canOpen(catalog, index)) return { number, status: "locked" };
    const status = lessonStatus(await prepareLesson(lesson));
    return { number, status, id: lesson.id, title: localTitle(lesson) };
  }));
  const published = lessons.filter((_, index) => catalog[index].published);
  const count = published.filter(({ status }) => status === "completed").length;
  const next = lessons.find((lesson) => lesson.status !== "locked" && lesson.status !== "completed")
    ?? lessons.findLast((lesson) => lesson.status === "completed");
  return {
    lessons,
    percent: published.length ? Math.floor(count * 100 / published.length) : 0,
    completed: published.length > 0 && count === published.length,
    continueId: next && "id" in next ? next.id : null,
  };
}

export async function getLesson(userId: string, lessonId: string): Promise<LessonDetail> {
  const { lesson, number } = await authorizedLesson(prisma, userId, lessonId);
  const state = await prepareLesson(lesson);
  const { playback, progress } = state;
  const source = `/api/dashboard/academy/${lesson.id}/media`;
  let media: LessonDetail["media"] = null;
  if (state.video && (state.ready || progress?.passedAt)) {
    const [cover, captionsEn, captionsFa] = await Promise.all([
      resolveMedia(lesson.coverKey), resolveMedia(lesson.captionsEnKey), resolveMedia(lesson.captionsFaKey),
    ]);
    media = {
      video: `${source}/video?v=${state.version}`,
      ...(cover ? { cover: `${source}/cover` } : {}),
      ...(captionsEn ? { captionsEn: `${source}/captions-en` } : {}),
      ...(captionsFa ? { captionsFa: `${source}/captions-fa` } : {}),
    };
  }
  return {
    id: lesson.id,
    revision: lesson.revision,
    number,
    title: localTitle(lesson),
    description: { en: lesson.descriptionEn, fa: lesson.descriptionFa },
    status: lessonStatus(state),
    watchPercent: lesson.watchPercent,
    passPercent: lesson.passPercent,
    watchedPercent: state.watched,
    resumeMs: playback.resumeMs,
    attemptCount: progress?.attemptCount ?? 0,
    lastScore: progress?.lastScore ?? null,
    lastAttemptPassed: progress?.lastAttemptPassed ?? null,
    media,
    // These fields are deliberately picked from the server-only question records.
    questions: state.ready && (state.viewed || progress?.passedAt)
      ? state.questions.map(({ prompt, options }) => ({ prompt, options }))
      : null,
  };
}

export const mediaKinds = ["video", "cover", "captions-en", "captions-fa"] as const;
type MediaKind = typeof mediaKinds[number];

export async function getLessonMedia(userId: string, lessonId: string, kind: MediaKind, version: string | null) {
  const { lesson } = await authorizedLesson(prisma, userId, lessonId);
  const state = await prepareLesson(lesson);
  if (!state.video || (!state.ready && !state.progress?.passedAt) || (kind === "video" && version !== state.version)) {
    throw new AcademyError(404, "notFound");
  }
  if (kind === "video") return state.video;
  const key = { cover: lesson.coverKey, "captions-en": lesson.captionsEnKey, "captions-fa": lesson.captionsFaKey }[kind];
  const file = await resolveMedia(key);
  if (!file) throw new AcademyError(404, "notFound");
  return file;
}

function writeProgress<T>(userId: string, callback: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(${catalogLock}::bigint)::text`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy'), hashtext(${userId}))::text`;
    return callback(tx);
  });
}

export async function recordPlayback(userId: string, lessonId: string, revision: number, input: PlaybackInput) {
  return writeProgress(userId, async (tx) => {
    const { lesson } = await authorizedLesson(tx, userId, lessonId);
    if (revision !== lesson.revision) throw new AcademyError(409, "contentChanged");
    const state = await prepareLesson(lesson);
    if (!lesson.durationMs || !state.video || (!state.ready && !state.progress?.passedAt)) {
      throw new AcademyError(409, "preparing");
    }
    const playback = advancePlayback(state.playback, input, lesson.durationMs, new Date());
    if (!playback) throw new AcademyError(409, "playbackRestart");
    const data = { ...playback, mediaVersion: state.version };
    const progress = await tx.academyProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, ...data },
      update: data,
    });
    const updated = lessonState({ ...lesson, progress: [progress] });
    return {
      status: lessonStatus({ ...updated, video: state.video, ready: state.ready }),
      watchedPercent: updated.watched,
      quizAvailable: state.ready && (updated.viewed || Boolean(progress.passedAt)),
    };
  });
}

export const quizInput = z.object({
  requestId: z.uuid(),
  revision: z.number().int().positive(),
  answers: z.array(z.number().int().min(0).max(3)).min(1).max(40),
});

export async function submitQuiz(userId: string, lessonId: string, input: z.infer<typeof quizInput>): Promise<QuizResult> {
  return writeProgress(userId, async (tx) => {
    const { lesson } = await authorizedLesson(tx, userId, lessonId);
    const key = { userId, lessonId, requestId: input.requestId };
    const stored = await tx.academyAttempt.findUnique({ where: { userId_lessonId_requestId: key } });
    if (stored) return {
      score: stored.score, passed: stored.passed, number: stored.number,
      feedback: stored.feedback as QuizResult["feedback"],
    };
    if (input.revision !== lesson.revision) throw new AcademyError(409, "contentChanged");
    const state = await prepareLesson(lesson);
    if (!state.ready) throw new AcademyError(409, "preparing");
    const progress = state.progress;
    if (!progress || (!state.viewed && !progress.passedAt)) throw new AcademyError(403, "watchRequired");
    if (input.answers.length !== state.questions.length) throw new AcademyError(400, "answerAll");

    const feedback = state.questions.map((question, index) => ({
      correct: input.answers[index] === question.correctIndex,
      explanation: question.explanation,
    }));
    const score = Math.floor(feedback.filter(({ correct }) => correct).length * 100 / feedback.length);
    const passed = score >= lesson.passPercent;
    const number = progress.attemptCount + 1;
    await tx.academyAttempt.create({ data: { ...key, lessonRevision: lesson.revision, number, score, passed, feedback } });
    const update: Prisma.AcademyProgressUpdateInput = { attemptCount: number, lastScore: score, lastAttemptPassed: passed };
    if (passed && !progress.passedAt) update.passedAt = new Date();
    await tx.academyProgress.update({ where: { userId_lessonId: { userId, lessonId } }, data: update });
    return { score, passed, number, feedback };
  });
}

function adminLesson(lesson: AcademyLesson): LessonInput {
  return {
    id: lesson.id, revision: lesson.revision, position: lesson.position, published: lesson.published,
    title: localTitle(lesson),
    description: { en: lesson.descriptionEn, fa: lesson.descriptionFa },
    videoKey: lesson.videoKey, coverKey: lesson.coverKey,
    captionsEnKey: lesson.captionsEnKey, captionsFaKey: lesson.captionsFaKey,
    durationMs: lesson.durationMs, watchPercent: lesson.watchPercent, passPercent: lesson.passPercent,
    questions: questionsSchema.parse(lesson.questions),
  };
}

async function adminLessonWithReadiness(lesson: AcademyLesson) {
  return { ...adminLesson(lesson), ready: (await prepareLesson({ ...lesson, progress: [] })).ready };
}

export async function listAdminLessons() {
  return Promise.all((await prisma.academyLesson.findMany({ where: { courseId: null }, orderBy: lessonOrder })).map(adminLessonWithReadiness));
}

export async function saveAdminLesson(input: LessonInput) {
  const saved = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const atPosition = await tx.academyLesson.findUnique({ where: { position: input.position } });
    if (atPosition && atPosition.id !== input.id) throw new AcademyError(409, "positionTaken");
    const data = {
      position: input.position, published: input.published,
      titleEn: input.title.en, titleFa: input.title.fa,
      descriptionEn: input.description.en, descriptionFa: input.description.fa,
      videoKey: input.videoKey, coverKey: input.coverKey,
      captionsEnKey: input.captionsEnKey, captionsFaKey: input.captionsFaKey,
      durationMs: input.durationMs, watchPercent: input.watchPercent, passPercent: input.passPercent,
      questions: input.questions,
    };
    if (!input.id) return tx.academyLesson.create({ data });
    const existing = await tx.academyLesson.findUnique({ where: { id: input.id } });
    if (!existing || existing.courseId) throw new AcademyError(404, "notFound");
    if (existing.revision !== input.revision) throw new AcademyError(409, "contentChanged");
    return tx.academyLesson.update({ where: { id: input.id }, data: { ...data, revision: { increment: 1 } } });
  });
  return adminLessonWithReadiness(saved);
}
