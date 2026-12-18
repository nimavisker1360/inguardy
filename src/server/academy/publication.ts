import { Prisma, type AcademyCourse } from "@prisma/client";
import { automatic, defaults, settingsSchema, type Settings } from "@/lib/academy/publication";
import { videoLibraryId } from "@/lib/academy/production";
import prisma from "@/lib/prisma";
import { AcademyError, catalogLock } from "./service";
import { validateVersion } from "./validation";

type Db = Prisma.TransactionClient;
export async function globalSettings(db: Db) {
  const record = await db.academyPublishing.findUnique({ where: { id: "global" } });
  return {
    global: record ? settingsSchema.parse(record.settings) : defaults,
    globalRevision: record?.revision ?? 0,
  };
}
export function effective(global: Settings, c: Pick<AcademyCourse, "publishing" | "autoSelected">) {
  // Unselected courses retain their existing manual safeguards.
  return c.publishing ? settingsSchema.parse(c.publishing) : c.autoSelected ? global : defaults;
}
export const invalidate = { checkedAt: null, validatingAt: null, validationErrors: [] };
export const clearReview = { ...invalidate, review: Prisma.DbNull, reviewState: "NOT_REVIEWED" };
const candidate = { lesson: { include: { course: true, module: true } } } as const;
type Intent = "validate" | "manual" | "worker" | "batch";
export async function evaluate(
  id: string,
  intent: Intent,
  expected?: { lessonId: string; revision: number; policy?: string },
) {
  const v = await prisma.academyVideoVersion.findUnique({ where: { id }, include: candidate });
  const c = v?.lesson.course;
  if (!v || !c || v.state !== "READY") throw new AcademyError(409, "reviewUnavailable");
  if (expected && (v.lessonId !== expected.lessonId || v.lesson.revision !== expected.revision))
    throw new AcademyError(409, "contentChanged");
  const settings = await globalSettings(prisma);
  const rules = effective(settings.global, c);
  if (expected?.policy && expected.policy !== JSON.stringify(rules))
    throw new AcademyError(409, "contentChanged");
  const { errors, snapshot, reviewState } = await validateVersion(v, rules);
  // Do not hold the catalog lock while doing media I/O.
  return prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-upload'), hashtext(${id}))::text`;
    const fresh = await db.academyVideoVersion.findUniqueOrThrow({ where: { id }, include: candidate });
    if (
      fresh.updatedAt.getTime() !== v.updatedAt.getTime() ||
      fresh.lesson.revision !== v.lesson.revision ||
      fresh.lesson.course?.revision !== c.revision ||
      (await globalSettings(db)).globalRevision !== settings.globalRevision
    )
      throw new AcademyError(409, "contentChanged");
    const publishAuto = intent === "worker" && automatic(rules, c.autoSelected) && !v.held;
    const batch = intent === "batch" || (intent === "worker" && v.publishPending && !v.held);
    const release = intent === "manual" || batch || publishAuto;
    const approved = reviewState === "MANUALLY_APPROVED" || reviewState === "MANUAL_REVIEW_NOT_REQUIRED";
    const valid = !errors.length && approved;
    const live = v.active && v.lesson.published;
    const queued =
      intent === "validate" &&
      !live &&
      !v.held &&
      (v.publishPending || automatic(rules, c.autoSelected)) &&
      valid;
    const status = {
      reviewState,
      validationErrors: errors,
      checkedAt: queued ? null : new Date(),
      validatingAt: null,
    };
    await db.academyVideoVersion.update({ where: { id }, data: status });
    if (valid && live && publishAuto && c.id !== videoLibraryId) {
      if (rules.modules && v.lesson.module && !v.lesson.module.published)
        await db.academyModule.update({
          where: { courseId_number: { courseId: c.id, number: v.lesson.module.number } },
          data: { published: true },
        });
      if (rules.courses && (rules.modules || v.lesson.module?.published) && c.status === "DRAFT")
        await db.academyCourse.update({
          where: { id: c.id },
          data: { status: "PUBLISHED", revision: { increment: 1 } },
        });
    }
    if (!release || !valid || live) return { errors, approved, published: live };
    const l = v.lesson;
    if (intent !== "manual") {
      if (l.published || (v.snapshot && v.held && intent !== "batch"))
        return { errors, approved, published: false };
      const latest = await db.academyVideoVersion.findFirst({
        where: {
          lessonId: l.id,
          language: v.language,
          state: { notIn: ["UPLOADING", "CANCELLED", "ABANDONED"] },
        },
        orderBy: { createdAt: "desc" },
      });
      if (latest?.id !== id) return { errors, approved, published: false };
    }
    const manual = intent === "manual" || batch;
    if (!manual && !rules.videos && !v.snapshot) return { errors, approved, published: false };
    const publishLesson = manual || rules.lessons;
    if (!v.snapshot || publishLesson) {
      if (publishLesson)
        await db.academyVideoVersion.updateMany({
          where: { lessonId: l.id, language: v.language, active: true },
          data: { active: false },
        });
      await db.academyVideoVersion.update({
        where: { id },
        data: {
          active: publishLesson,
          snapshot: v.snapshot ? undefined : snapshot,
          automatic: intent === "worker",
          publishPending: false,
          held: false,
        },
      });
    }
    if (!publishLesson) return { errors, approved, published: false };
    await db.academyLesson.update({
      where: { id: l.id },
      data: {
        published: true,
        liveVersionId: v.language === c.language || !l.liveVersionId ? id : l.liveVersionId,
        revision: { increment: 1 },
      },
    });
    if (intent !== "manual" && c.id !== videoLibraryId) {
      if (rules.modules && !l.module?.published)
        await db.academyModule.update({
          where: { courseId_number: { courseId: c.id, number: l.moduleNumber! } },
          data: { published: true },
        });
      if (rules.courses && (l.module?.published || rules.modules) && c.status === "DRAFT")
        await db.academyCourse.update({
          where: { id: c.id },
          data: { status: "PUBLISHED", revision: { increment: 1 } },
        });
    }
    return { errors, approved, published: true };
  });
}
export async function changePublication(lessonId: string, versionId: string | null, revision: number) {
  if (versionId) {
    const result = await evaluate(versionId, "manual", { lessonId, revision });
    if (!result.published) throw new AcademyError(409, result.errors[0] ?? "qualityRequired");
    return;
  }
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const updated = await db.academyLesson.updateMany({
      where: { id: lessonId, revision, courseId: { not: null } },
      data: { published: false, revision: { increment: 1 } },
    });
    if (!updated.count) throw new AcademyError(409, "contentChanged");
    await db.academyVideoVersion.updateMany({
      where: { lessonId },
      data: { held: true, publishPending: false },
    });
  });
}
export async function processValidation(id?: string) {
  const now = new Date();
  const where = {
    id,
    state: "READY",
    checkedAt: null,
    OR: [{ validatingAt: null }, { validatingAt: { lt: new Date(+now - 10 * 60 * 1000) } }],
  };
  const v = await prisma.academyVideoVersion.findFirst({
    where,
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (
    !v ||
    !(
      await prisma.academyVideoVersion.updateMany({
        where: { ...where, id: v.id },
        data: { validatingAt: now },
      })
    ).count
  )
    return false;
  try {
    await evaluate(v.id, "worker");
  } catch (error) {
    const changed = error instanceof AcademyError && error.code === "contentChanged";
    console.error("Publication check", v.id, error);
    await prisma.academyVideoVersion.updateMany({
      where: { id: v.id, validatingAt: now },
      data: {
        validatingAt: null,
        ...(changed
          ? {}
          : {
              checkedAt: new Date(),
              validationErrors: ["Validation could not finish. Retry or check the worker log."],
            }),
      },
    });
  }
  return true;
}
