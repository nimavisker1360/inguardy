import { objectResponse } from "./storage";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Prisma, type AcademyLesson } from "@prisma/client";
import {
  assetSchema,
  finalSchema,
  placementSchema,
  snapshotSchema,
  technicalCourseId,
  videoLibraryId,
  type AssessmentSubmission,
} from "@/lib/academy/production";
import type { ManagedCourse, ManagedLesson, PlaybackLease } from "@/lib/academy/learner";
import prisma from "@/lib/prisma";
import { AcademyError, catalogLock } from "./service";
import {
  advanceClock,
  grade,
  leaseMs,
  publicQuestions,
  reportWait,
  resumePlaybackAt,
  validateRanges,
  type PlaybackReport,
} from "./rules";
import { hlsSchema, mediaEntry } from "./hls";
import { mediaResponse, privateHeaders, resolveMedia } from "./media";
import {canAccessFeature} from "@/server/entitlements"
import { assertCourse, audience, eligible } from "./catalog";
import { learningPath, syncPath, examFor } from "./path";
import { sharedCourse } from "./placement-targets";

const root = "/api/dashboard/academy/managed";
const keyFor = (userId: string, lessonId: string) => ({ userId_lessonId: { userId, lessonId } });
const enrollmentKey = (userId: string, courseId: string) => ({ userId_courseId: { userId, courseId } });
type Db = Prisma.TransactionClient;
export function write<T>(userId: string, operation: (tx: Db) => Promise<T>) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(${catalogLock}::bigint)::text`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-managed'),hashtext(${userId}))::text`;
      return operation(tx);
    },
    { timeout: 12000 },
  );
}
export async function getManagedCourses(userId: string) {
  const who = await audience(prisma, userId);
  const list = await prisma.academyCourse.findMany({
    where: {
      status: "PUBLISHED",
      OR: [{ id: { not: videoLibraryId } }, { lessons: { some: { published: true } } }],
    },
    select: {
      id: true,
      slug: true,
      titleEn: true,
      titleFa: true,
      status: true,
      access: true,
      grants: true,
      sort: true,
      enrollments: { where: { userId, startLessonId: { not: "" } }, select: { finishedAt: true } },
    },
    orderBy: [{ sort: "asc" }, { id: "desc" }],
  });
  const rank = (c: (typeof list)[number]) =>
    c.enrollments.length ? (c.enrollments[0].finishedAt ? 1 : 0) : sharedCourse(c.slug) ? 2 : 3;
  return list
    .filter((c) => eligible(c, who))
    .sort((a, b) => rank(a) - rank(b))
    .map(({ id, slug, titleEn, titleFa }) => ({ id, slug, titleEn, titleFa }));
}
function isReady(l: { published: boolean; liveVersionId: string | null }) {
  return Boolean(l.published && l.liveVersionId);
}
async function authorized(db: Db, userId: string, lessonId: string) {
  const lesson = await db.academyLesson.findUnique({
    where: { id: lessonId },
    include: { course: true, progress: { where: { userId } } },
  });
  if (!lesson?.course || !lesson.sourceId) throw new AcademyError(404, "notFound");
  await assertCourse(db, userId, lesson.course);
  if (lesson.course.slug==="foundations-of-trading" && lesson.moduleNumber!==1) {
    const who=await audience(db,userId);
    if(!who.admin && who.plans.some(p=>p.slug.startsWith("COACH_")) && !who.plans.some(p=>p.slug.startsWith("FULL_PATH_"))) throw new AcademyError(403,"locked");
  }
  const progress = lesson.progress[0];
  if (
    !isReady(lesson) ||
    progress?.access !== "OPEN" ||
    (await learningPath(db, userId, lesson.course.id)).path.find((l) => l.id === lessonId)?.access !== "OPEN"
  )
    throw new AcademyError(403, "locked");
  return { lesson, course: lesson.course, progress, sourceId: lesson.sourceId };
}
async function liveVideo(db: Db, lesson: AcademyLesson, id = lesson.liveVersionId) {
  if (!isReady(lesson) || !id) throw new AcademyError(409, "preparing");
  const v = await db.academyVideoVersion.findFirst({
    where: { id, lessonId: lesson.id, state: "READY", active: true },
    select: { id: true, durationMs: true, snapshot: true, language: true },
  });
  const snapshot = snapshotSchema.safeParse(v?.snapshot);
  if (!v?.durationMs || !snapshot.success) throw new AcademyError(409, "contentChanged");
  return { ...v, durationMs: v.durationMs, snapshot: snapshot.data };
}
function percentage(
  clock: { contiguousMs: number; completedAt: Date | null } | null | undefined,
  durationMs: number | null | undefined,
) {
  if (clock?.completedAt) return 100;
  return clock && durationMs ? Math.min(99, Math.floor((clock.contiguousMs * 100) / durationMs)) : 0;
}
function assetUrl(id: string, kind: string, version: string) {
  return root + "/lesson/" + encodeURIComponent(id) + "/" + kind + "?version=" + version;
}
async function placementWindow(
  db: Db,
  userId: string,
  courseId: string,
  revision: number,
  seconds = 0,
  retakes = 0,
  start = false,
) {
  const where = {
    userId,
    courseId,
    event: "placement-start",
    details: { path: ["revision"], equals: revision },
  };
  const reset = await db.academyActivity.findFirst({
    where: { userId, courseId, event: "reset-placement" },
    orderBy: { createdAt: "desc" },
  });
  const entries = await db.academyActivity.findMany({
    where: { ...where, createdAt: { gt: reset?.createdAt ?? new Date(0) } },
    orderBy: { createdAt: "desc" },
  });
  const until = entries[0] ? entries[0].createdAt.getTime() + seconds * 1000 : 0;
  if (until > Date.now()) return new Date(until).toISOString();
  if (!start || entries.length > retakes) throw new AcademyError(409, "timeExpired");
  const entry = await db.academyActivity.create({
    data: { userId, courseId, event: "placement-start", details: { revision } },
  });
  return new Date(entry.createdAt.getTime() + seconds * 1000).toISOString();
}
export async function getManagedCourse(
  userId: string,
  id: string,
  begin = false,
  startFirst = false,
): Promise<ManagedCourse> {
  return write(userId, async (db): Promise<ManagedCourse> => {
    const course = await db.academyCourse.findUnique({ where: { id } });
    const initial = {
      id,
      shared: sharedCourse(course?.slug ?? null),
      slug: course?.slug ?? undefined,
      description: course?.description,
      difficulty: course?.difficulty,
      title: { en: course?.titleEn ?? "Learning Path", fa: course?.titleFa ?? "" },
      placement: null,
      lessons: [],
      continueId: null,
      pathComplete: false,
      final: null,
      finalResult: null,
    };
    if (!course) {
      if (id !== technicalCourseId) throw new AcademyError(404, "notFound");
      return { ...initial, phase: "CONFIGURING" };
    }
    await assertCourse(db, userId, course);
    if (initial.shared && (begin || startFirst)) throw new AcademyError(409, "placementUnavailable");
    if (startFirst) {
      if (!["OPTIONAL", "FIRST_ELIGIBLE"].includes(course.placementPolicy))
        throw new AcademyError(403, "placementUnavailable");
      const current = await learningPath(db, userId, id);
      const first = current.path.find((l) => l.published && l.liveVersionId);
      if (!first || first.module?.prerequisite) throw new AcademyError(409, "preparing");
      if (!current.enrollment?.startLessonId) {
        const data = {
          startLessonId: first.id,
          level: "",
          placementScore: 0,
          rulesRevision: course.revision,
        };
        await db.academyEnrollment.upsert({
          where: enrollmentKey(userId, id),
          create: { userId, courseId: id, ...data },
          update: data,
        });
        await db.academyActivity.create({
          data: { courseId: id, userId, lessonId: first.id, event: "start-first" },
        });
      }
    }
    // Browsing the shared catalog does not enroll a learner or write progress.
    const assigned =
      !initial.shared ||
      (await db.academyEnrollment.findFirst({
        where: { userId, courseId: id, startLessonId: { not: "" } },
        select: { courseId: true },
      }));
    const { path, enrollment, done } = await (assigned ? syncPath : learningPath)(db, userId, id);
    if (!initial.shared && !enrollment?.startLessonId) {
      const first = path.find((l) => l.published && l.liveVersionId);
      const canStart =
        !!first &&
        !first.module?.prerequisite &&
        ["OPTIONAL", "FIRST_ELIGIBLE"].includes(course.placementPolicy);
      const placement =
        course.placementPolicy === "FIRST_ELIGIBLE"
          ? undefined
          : placementSchema.safeParse(course.placement).data;
      if (!placement || !validateRanges(placement.ranges, new Set(path.map((l) => l.sourceId ?? ""))))
        return { ...initial, canStart, phase: "CONFIGURING" };
      if (
        begin &&
        !placement.seconds &&
        !(await db.academyActivity.findFirst({ where: { courseId: id, userId, event: "placement-start" } }))
      ) {
        await db.academyActivity.create({
          data: { courseId: id, userId, event: "placement-start", details: { revision: course.revision } },
        });
      }
      const expiresAt =
        begin && placement.seconds
          ? await placementWindow(db, userId, id, course.revision, placement.seconds, placement.retakes, true)
          : undefined;
      return {
        ...initial,
        phase: "PLACEMENT",
        canStart,
        placement: {
          revision: course.revision,
          expiresAt,
          questions:
            placement.seconds && !begin ? [] : publicQuestions(placement.questions.slice(0, placement.count)),
        },
      };
    }
    const visible = path.filter((l) =>
      initial.shared ? l.published && l.module?.published : course.showFuture || l.published,
    );
    const videos = await db.academyVideoVersion.findMany({
      where: {
        lessonId: { in: visible.filter((l) => l.published).map((l) => l.id) },
        active: true,
        state: "READY",
      },
      select: {
        lessonId: true,
        id: true,
        durationMs: true,
        assets: true,
        playback: { where: { userId }, select: { completedAt: true, contiguousMs: true } },
      },
    });
    const lessons: ManagedCourse["lessons"] = visible.map((l) => {
      const choices = videos.filter((v) => v.lessonId === l.id);
      const v = choices.find((v) => v.id === l.liveVersionId);
      const p = l.progress[0];
      const viewed = choices.some((x) => x.playback[0]?.completedAt);
      const hasQuiz = (l.completion ?? course.policy) === "VIDEO_AND_QUIZ";
      const duration = v?.durationMs ?? 0;
      const watchedMs = Math.max(
        0,
        ...choices.map((x) =>
          Math.floor((duration * (x.playback[0]?.contiguousMs ?? 0)) / (x.durationMs || 1)),
        ),
      );
      return {
        description: { en: l.descriptionEn, fa: l.descriptionFa },
        moduleDescription: l.module?.description,
        difficulty: l.module?.difficulty,
        remainingMs: viewed ? 0 : Math.max(0, duration - watchedMs),
        passPercent: l.passPercent,
        quizSize: hasQuiz ? l.quizSize : 0,
        quizState: !hasQuiz
          ? "none"
          : p?.passedAt || p?.completedAt
            ? "passed"
            : !v || !viewed || l.access !== "OPEN"
              ? "locked"
              : l.retryLimit && (p?.attemptCount ?? 0) >= l.retryLimit
                ? "limit"
                : p?.lastAttemptPassed === false
                  ? "retry"
                  : "ready",
        id: l.id,
        sourceId: l.sourceId ?? l.id,
        moduleNumber: l.moduleNumber,
        moduleTitle: l.module?.title,
        title: { en: l.titleEn, fa: l.titleFa },
        access: l.access,
        ready: Boolean(v?.durationMs) && l.access === "OPEN",
        durationMs: v?.durationMs,
        completed: Boolean(p?.completedAt),
        failed: p?.lastAttemptPassed === false,
        watched: Math.max(0, ...choices.map((x) => percentage(x.playback[0], x.durationMs))),
        cover:
          v && (v.assets as { cover?: string } | null)?.cover
            ? root + "/lesson/" + encodeURIComponent(l.id) + "/cover"
            : null,
      };
    });
    if (!enrollment?.startLessonId) return { ...initial, phase: "CONFIGURING", lessons };
    const available = lessons.filter((l) => l.access === "OPEN");
    const next = available.find((l) => !l.completed) ?? available.at(-1);
    const final = finalSchema.safeParse(course.finalExam).data;
    const attempts = await db.academyFinalAttempt.findMany({
      where: { userId, courseId: id, createdAt: { gt: enrollment.resetAt ?? new Date(0) } },
      orderBy: { createdAt: "desc" },
    });
    const result = attempts[0];
    return {
      ...initial,
      phase: "LEARNING",
      lessons,
      continueId: next?.id ?? null,
      pathComplete: done,
      level: enrollment.level,
      placementScore: enrollment.level || enrollment.categories ? enrollment.placementScore : undefined,
      categories: (enrollment.categories ?? []) as { name: string; score: number }[],
      final:
        done &&
        final &&
        !result?.passed &&
        (!result || (final.retry && (!final.limit || attempts.length < final.limit)))
          ? {
              revision: course.revision,
              questions: publicQuestions(final.questions),
              retry: final.retry,
              passPercent: final.passPercent,
            }
          : null,
      finalResult: result ? { score: result.score, passed: result.passed } : null,
    };
  });
}
export async function assignPlacement(userId: string, id: string, input: AssessmentSubmission) {
  return write(userId, async (db) => {
    const course = await db.academyCourse.findUniqueOrThrow({ where: { id } });
    await assertCourse(db, userId, course);
    if (sharedCourse(course.slug)) throw new AcademyError(409, "placementUnavailable");
    const { enrollment, path } = await learningPath(db, userId, id);
    if (enrollment?.startLessonId) return { assigned: true };
    const p = placementSchema.safeParse(course.placement).data;
    if (
      course.placementPolicy === "FIRST_ELIGIBLE" ||
      !p ||
      !validateRanges(p.ranges, new Set(path.map((l) => l.sourceId ?? "")))
    )
      throw new AcademyError(409, "placementUnavailable");
    if (course.revision !== input.revision) throw new AcademyError(409, "contentChanged");
    if (p.seconds) await placementWindow(db, userId, id, course.revision, p.seconds, p.retakes);
    const questions = p.questions.slice(0, p.count);
    const result = grade(questions, input.answers);
    if (!result) throw new AcademyError(400, "answerAll");
    const range = p.ranges.find((r) => r.min <= result.score && r.max >= result.score)!;
    const start = path.find((l) => l.sourceId === range.lessonId)!;
    const categories = [...new Set(questions.map((q) => q.category || "General"))].map((name) => {
      const matches = questions.map((q, i) => ({ q, i })).filter((x) => (x.q.category || "General") === name);
      return {
        name,
        score: grade(
          matches.map((x) => x.q),
          matches.map((x) => input.answers[x.i]),
        )!.score,
      };
    });
    const data = {
      startLessonId: start.id,
      level: range.level ?? "",
      categories,
      placementScore: result.score,
      rulesRevision: course.revision,
    };
    await db.academyEnrollment.upsert({
      where: enrollmentKey(userId, id),
      create: { userId, courseId: id, ...data },
      update: data,
    });
    await db.academyActivity.create({
      data: { courseId: id, userId, lessonId: start.id, event: "placement", details: data },
    });
    await syncPath(db, userId, id);
    return { assigned: true };
  });
}
async function complete(db: Db, userId: string, lesson: AcademyLesson, now: Date, passed: boolean) {
  const update = await db.academyProgress.updateMany({
    where: { userId, lessonId: lesson.id, completedAt: null },
    data: { completedAt: now, ...(passed ? { passedAt: now } : {}) },
  });
  if (!update.count) return;
  await db.academyActivity.create({
    data: { courseId: lesson.courseId!, userId, lessonId: lesson.id, event: "completed" },
  });
  await syncPath(db, userId, lesson.courseId!);
}
async function task(db: Db, userId: string, id: string) {
  const { lesson, course, progress, sourceId } = await authorized(db, userId, id);
  const policy = lesson.completion ?? course.policy;
  const variants = await db.academyVideoVersion.findMany({
    where: { lessonId: id, active: true, state: "READY" },
    select: { language: true, id: true, playback: { where: { userId } } },
  });
  const viewed = variants.some((v) => v.playback[0]?.completedAt);
  const exam = await examFor(db, lesson, policy, userId);
  const moduleStage = Boolean(exam && (policy !== "VIDEO_AND_QUIZ" || progress.passedAt));
  const kind = moduleStage ? "module" : "lesson";
  const limit = moduleStage ? (exam!.retry ? (exam!.limit ?? 0) : 1) : lesson.retryLimit;
  const attempts = await db.academyAttempt.findMany({
    where: { userId, lessonId: id, createdAt: { gt: progress.resetAt ?? new Date(0) } },
    orderBy: { createdAt: "desc" },
  });
  const stageAttempts = attempts.filter(
    (a) => ((a.feedback as { kind?: string })?.kind ?? "lesson") === kind,
  );
  const exhausted = Boolean(limit && stageAttempts.length >= limit);
  const required = policy === "VIDEO_AND_QUIZ" || moduleStage;
  const revision = moduleStage ? 1000000000 + course.revision + lesson.revision : lesson.revision;
  return {
    lesson,
    course,
    progress,
    sourceId,
    variants,
    viewed,
    exam,
    moduleStage,
    kind,
    exhausted,
    required,
    revision,
    last: attempts[0],
  };
}
export async function getManagedLesson(
  userId: string,
  id: string,
  language?: string,
): Promise<ManagedLesson> {
  const {
    lesson,
    course,
    progress,
    sourceId,
    variants,
    viewed,
    exam,
    moduleStage,
    kind,
    exhausted,
    required,
    revision,
    last,
  } = await task(prisma, userId, id);
  const version = isReady(lesson)
    ? await liveVideo(prisma, lesson, variants.find((v) => v.language === language)?.id)
    : null;
  const next = progress.completedAt
    ? (await learningPath(prisma, userId, course.id)).path.find(
        (l) => l.included && l.position > lesson.position,
      )
    : null;
  const questions = moduleStage ? exam!.questions : version?.snapshot.questions;
  const feedback = last?.feedback as
    { fraction?: string; explanation?: { en: string; fa: string }[] } | undefined;
  return {
    id,
    sourceId,
    title: version?.snapshot.title ?? { en: lesson.titleEn, fa: lesson.titleFa },
    description: { en: lesson.descriptionEn, fa: lesson.descriptionFa },
    objectives: lesson.objectives,
    resources: lesson.resources,
    transcript: version?.snapshot.transcript,
    tracks: version
      ? Object.fromEntries(
          Object.keys(version.snapshot.assets.tracks ?? {}).map((code) => [
            code,
            assetUrl(id, "captions", version.id) + "&language=" + code,
          ]),
        )
      : {},
    languages: variants.map((v) => v.language),
    review: course.allowReview && !!progress.completedAt,
    versionId: version?.id ?? null,
    durationMs: version?.durationMs ?? null,
    cover: version?.snapshot.assets.cover ? assetUrl(id, "cover", version.id) : null,
    captions: version?.snapshot.assets.captions ? assetUrl(id, "captions", version.id) : null,
    watched: viewed
      ? 100
      : percentage(variants.find((v) => v.id === version?.id)?.playback[0], version?.durationMs),
    completed: !!progress.completedAt,
    lastScore: progress.lastScore,
    fraction: feedback?.fraction,
    explanation: feedback?.explanation,
    needsQuiz: required,
    limitReached: exhausted && !progress.completedAt,
    quiz:
      required && viewed && (await canAccessFeature(userId,course.slug==='foundations-of-trading'?'foundationQuiz':'technicalQuiz')) && version && !exhausted && !progress.completedAt && questions?.length
        ? { revision, kind, questions: publicQuestions(questions) }
        : null,
    next: next ? { id: next.id, ready: isReady(next) } : null,
  };
}
export async function openPlayback(
  userId: string,
  sessionId: string,
  id: string,
  versionId: string,
): Promise<PlaybackLease> {
  return write(userId, async (tx) => {
    const { lesson, progress, course } = await authorized(tx, userId, id);
    const version = await liveVideo(tx, lesson, versionId);
    if (version.id !== versionId) throw new AcademyError(409, "contentChanged");
    const key = { userId_versionId: { userId, versionId } };
    const clock = await tx.academyPlayback.findUnique({ where: key });
    if (
      clock?.completedAt &&
      (lesson.completion ?? course.policy) !== "VIDEO_AND_QUIZ" &&
      !(await examFor(tx, lesson, lesson.completion ?? course.policy, userId)) &&
      !progress.completedAt
    ) {
      await complete(tx, userId, lesson, new Date(), false);
    }
    await tx.academyPlayback.updateMany({
      where: { userId, token: { not: null } },
      data: { token: null, authSessionId: null, expiresAt: null, sampleAt: null },
    });
    const seed = randomUUID();
    const token = createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
      .update([seed, userId, sessionId, versionId].join("|"))
      .digest("hex");
    const watermark = course.watermark
      ? createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(userId).digest("hex").slice(0, 8) +
        " · " +
        seed.slice(0, 6)
      : undefined;
    let resumeMs = resumePlaybackAt(clock, version.durationMs, Boolean(progress.completedAt));
    if (!clock && !progress.completedAt) {
      const related = await tx.academyPlayback.findMany({
        where: { userId, version: { lessonId: id, active: true, language: { not: version.language } } },
        select: { contiguousMs: true, version: { select: { durationMs: true } } },
      });
      resumeMs = Math.min(
        version.durationMs - 1,
        Math.max(
          0,
          ...related.map((v) =>
            Math.floor((version.durationMs * v.contiguousMs) / (v.version.durationMs || version.durationMs)),
          ),
        ),
      );
    }
    const data = {
      state: "opened",
      heartbeat: new Date(),
      token,
      authSessionId: sessionId,
      expiresAt: new Date(Date.now() + leaseMs),
      positionMs: resumeMs,
      sequence: 0,
      sampleAt: null,
    };
    await tx.academyPlayback.upsert({
      where: key,
      create: { userId, versionId, contiguousMs: resumeMs, ...data },
      update: data,
    });
    return { token, watermark, playlist: root + "/stream/" + token + "/master.m3u8", resumeMs };
  });
}

export function validLease(
  clock: {
    userId: string;
    authSessionId: string | null;
    expiresAt: Date | null;
  } | null,
  userId: string,
  sessionId: string,
  now: Date,
) {
  return Boolean(
    clock &&
    clock.userId === userId &&
    clock.authSessionId === sessionId &&
    clock.expiresAt &&
    clock.expiresAt > now,
  );
}

export async function reportPlayback(
  userId: string,
  sessionId: string,
  token: string,
  input: PlaybackReport,
) {
  return write(userId, async (tx) => {
    const clock = await tx.academyPlayback.findUnique({ where: { token }, include: { version: true } });
    if (!clock || !validLease(clock, userId, sessionId, new Date()))
      throw new AcademyError(409, "playbackRestart");
    const { lesson, course, progress } = await authorized(tx, userId, clock.version.lessonId);
    const version = await liveVideo(tx, lesson, clock.versionId);
    if (version.id !== clock.versionId) throw new AcademyError(409, "contentChanged");
    if (progress.completedAt && course.allowReview) {
      if (input.sequence !== clock.sequence + 1 || input.positionMs > version.durationMs + 250)
        throw new AcademyError(409, "playbackRestart");
      await tx.academyPlayback.update({
        where: { token },
        data: {
          state: "review",
          sequence: input.sequence,
          heartbeat: new Date(),
          expiresAt: new Date(Date.now() + leaseMs),
        },
      });
      return { watched: 100, positionMs: input.positionMs, viewed: true };
    }
    const wait = reportWait(clock, input, version.durationMs, new Date());
    if (wait) await delay(wait);
    const now = new Date();
    const measured = advanceClock(clock, input, version.durationMs, now);
    if (!measured) throw new AcademyError(409, "playbackRestart");
    const expiresAt = new Date(now.getTime() + leaseMs);
    await tx.academyPlayback.update({
      where: { token },
      data: { ...measured, expiresAt, heartbeat: now, state: input.kind },
    });
    const delta = measured.positionMs - clock.positionMs;
    if (delta > 0) {
      const day = new Date(now.toISOString().slice(0, 10));
      const key = { userId, versionId: version.id, day };
      await tx.academyWatchDay.upsert({
        where: { userId_versionId_day: key },
        create: { ...key, ms: delta },
        update: { ms: { increment: delta } },
      });
    }
    if (measured.completedAt && !clock.completedAt)
      await tx.academyActivity.create({
        data: {
          courseId: course.id,
          userId,
          lessonId: lesson.id,
          event: "video",
          details: { versionId: version.id },
        },
      });
    if (
      measured.completedAt &&
      (lesson.completion ?? course.policy) !== "VIDEO_AND_QUIZ" &&
      !(await examFor(tx, lesson, lesson.completion ?? course.policy, userId)) &&
      !progress.completedAt
    )
      await complete(tx, userId, lesson, now, false);
    return {
      watched: percentage(measured, version.durationMs),
      positionMs: measured.positionMs,
      viewed: Boolean(measured.completedAt),
    };
  });
}

export async function takeLessonQuiz(userId: string, id: string, input: AssessmentSubmission) {
  return write(userId, async (db) => {
    const item=await db.academyLesson.findFirst({where:{id},select:{course:{select:{slug:true}}}})
    if(!await canAccessFeature(userId,item?.course?.slug==='foundations-of-trading'?'foundationQuiz':'technicalQuiz',undefined,db))throw new AcademyError(403,'forbidden')
    const { lesson, course, progress, viewed, exam, moduleStage, kind, exhausted, required, revision } =
      await task(db, userId, id);
    const key = { userId, lessonId: id, requestId: input.requestId };
    const prior = await db.academyAttempt.findUnique({ where: { userId_lessonId_requestId: key } });
    if (prior) return { score: prior.score, passed: prior.passed };
    if (!isReady(lesson) || !viewed || !required || exhausted || progress.completedAt)
      throw new AcademyError(403, "watchRequired");
    if (input.revision !== revision) throw new AcademyError(409, "contentChanged");
    const questions = moduleStage
      ? exam!.questions
      : (await liveVideo(db, lesson, input.versionId)).snapshot.questions;
    const result = grade(questions, input.answers);
    if (!result) throw new AcademyError(400, "answerAll");
    const passed = result.score >= (moduleStage ? exam!.passPercent : lesson.passPercent);
    const feedback = {
      kind,
      answers: input.answers,
      fraction: result.correct + "/" + questions.length,
      explanation: questions.map((q) => q.explanation),
    };
    await db.academyAttempt.create({
      data: {
        ...key,
        lessonRevision: revision,
        number: progress.attemptCount + 1,
        score: result.score,
        passed,
        feedback,
      },
    });
    await db.academyProgress.update({
      where: keyFor(userId, id),
      data: {
        attemptCount: { increment: 1 },
        lastScore: result.score,
        lastAttemptPassed: passed,
        ...(passed ? { passedAt: new Date() } : {}),
      },
    });
    await db.academyActivity.create({
      data: {
        userId,
        courseId: course.id,
        lessonId: id,
        event: kind + "-quiz",
        details: { score: result.score, passed },
      },
    });
    if (passed && (moduleStage || !exam)) await complete(db, userId, lesson, new Date(), true);
    return { score: result.score, passed };
  });
}
export async function takeFinal(userId: string, id: string, input: AssessmentSubmission) {
  return write(userId, async (db) => {
    const course = await db.academyCourse.findUniqueOrThrow({ where: { id } });
    await assertCourse(db, userId, course);
    const { done, enrollment } = await learningPath(db, userId, id);
    if (!done || !enrollment) throw new AcademyError(403, "locked");
    const key = { userId, courseId: id, requestId: input.requestId };
    const prior = await db.academyFinalAttempt.findUnique({ where: { userId_courseId_requestId: key } });
    if (prior) return { score: prior.score, passed: prior.passed };
    const final = finalSchema.safeParse(course.finalExam).data;
    if (!final || input.revision !== course.revision) throw new AcademyError(409, "contentChanged");
    const attempts = await db.academyFinalAttempt.findMany({
      where: { userId, courseId: id, createdAt: { gt: enrollment.resetAt ?? new Date(0) } },
    });
    if (
      attempts.some((a) => a.passed) ||
      (attempts.length && (!final.retry || (final.limit && attempts.length >= final.limit)))
    )
      throw new AcademyError(409, "examFinished");
    const result = grade(final.questions, input.answers);
    if (!result) throw new AcademyError(400, "answerAll");
    const passed = result.score >= final.passPercent;
    await db.academyFinalAttempt.create({
      data: { ...key, revision: course.revision, score: result.score, passed },
    });
    await db.academyActivity.create({
      data: {
        userId,
        courseId: id,
        event: "final",
        details: { score: result.score, passed, answers: input.answers },
      },
    });
    await syncPath(db, userId, id);
    return { score: result.score, passed };
  });
}
async function privateFile(request: Request, path: string) {
  const file = await resolveMedia(path);
  if (!file) throw new AcademyError(404, "notFound");
  return mediaResponse(request, file);
}

export async function lessonAsset(request: Request, userId: string, id: string, kind: "cover" | "captions") {
  // Only the current published cover is catalog metadata. Captions, variants
  // and all streaming endpoints still require full lesson authorization.
  if (kind === "cover" && !new URL(request.url).searchParams.has("version")) {
    const row = await prisma.academyLesson.findFirst({
      where: { id, published: true, module: { published: true }, course: { status: "PUBLISHED" } },
      select: { liveVersionId: true, course: { select: { status: true, slug:true, grants: true, access: true } } },
    });
    if (!row?.course || !row.liveVersionId) throw new AcademyError(404, "notFound");
    if (!eligible(row.course, await audience(prisma, userId))) throw new AcademyError(403, "forbidden");
    const live = await prisma.academyVideoVersion.findFirst({
      where: { id: row.liveVersionId, lessonId: id, state: "READY", active: true },
      select: { assets: true },
    });
    const cover = assetSchema.safeParse(live?.assets).data?.cover;
    if (!cover) throw new AcademyError(404, "notFound");
    return privateFile(request, "managed/" + row.liveVersionId + "/" + cover);
  }
  const { lesson } = await authorized(prisma, userId, id);
  const version = await liveVideo(
    prisma,
    lesson,
    new URL(request.url).searchParams.get("version") ?? undefined,
  );
  const language = new URL(request.url).searchParams.get("language");
  const name =
    kind === "captions" && language && /^[a-z]{2}$/.test(language)
      ? version.snapshot.assets.tracks?.[language]
      : version.snapshot.assets[kind];
  if (!name) throw new AcademyError(404, "notFound");
  return privateFile(request, "managed/" + version.id + "/" + name);
}

export async function hlsFile(
  request: Request,
  versionId: string,
  hlsValue: unknown,
  name: string,
  positionMs: number | null,
) {
  const hls = hlsSchema.safeParse(hlsValue).data;
  const entry = hls ? mediaEntry(hls, name, positionMs) : null;
  if (!entry || !hls) throw new AcademyError(404, "notFound");
  if (entry.ahead) throw new AcademyError(425, "bufferWindow");
  if (entry.playlist)
    return new Response(request.method === "HEAD" ? null : entry.playlist, {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/vnd.apple.mpegurl",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Referrer-Policy": "no-referrer",
      },
    });
  if (hls.storage === "object")
    return objectResponse(request, versionId + "/" + hls.directory + "/" + entry.file);
  return privateFile(request, "managed/" + versionId + "/" + hls.directory + "/" + entry.file);
}

export async function stream(
  request: Request,
  userId: string,
  sessionId: string,
  token: string,
  name: string,
) {
  const clock = await prisma.academyPlayback.findUnique({
    where: { token },
    include: { version: { select: { lessonId: true, state: true, active: true, hls: true } } },
  });
  if (!clock || !validLease(clock, userId, sessionId, new Date()))
    throw new AcademyError(403, "playbackRestart");
  const { lesson, course, progress } = await authorized(prisma, userId, clock.version.lessonId);
  if (!isReady(lesson) || !clock.version.active || clock.version.state !== "READY")
    throw new AcademyError(403, "locked");
  return hlsFile(
    request,
    clock.versionId,
    clock.version.hls,
    name,
    progress.completedAt && course.allowReview ? null : clock.positionMs,
  );
}
