import { createHmac } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { batchInput, settingsInput, versionAction, automatic } from "@/lib/academy/publication";
import { placementSchema, videoLibraryId } from "@/lib/academy/production";
import { AcademyError, catalogLock } from "./service";
import { effective, evaluate, globalSettings, invalidate } from "./publication";
import { reviewStatus } from "./validation";
import { validateRanges } from "./rules";
import { sharedCourse } from "./placement-targets";

export async function publishingSettings(id: string) {
  const c = await prisma.academyCourse.findUniqueOrThrow({
    where: { id },
    include: {
      lessons: { select: { sourceId: true, published: true, module: { select: { published: true } } } },
    },
  });
  const p = placementSchema.safeParse(c.placement).data;
  const available = new Set(
    c.lessons.filter((l) => l.published && l.module?.published).map((l) => l.sourceId ?? ""),
  );
  const shared = sharedCourse(c.slug);
  const configured = shared
    ? Boolean(await prisma.academyPlacementRevision.findFirst({where:{published:true},select:{id:true}}))
    : !!p && (!p.count || p.questions.length >= p.count) && validateRanges(p.ranges, available);
  return {
    ...(await globalSettings(prisma)),
    revision: c.revision,
    selected: c.autoSelected,
    override: c.publishing,
    placementPolicy: c.placementPolicy,
    showFuture: c.showFuture,
    configured,
    shared,
    directUntilLaunch: shared && !configured && process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT === "1",
  };
}
export async function savePublishing(id: string, input: z.infer<typeof settingsInput>, actor: string) {
  await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const previous = await globalSettings(db);
    if (previous.globalRevision !== input.globalRevision || id === videoLibraryId)
      throw new AcademyError(409, "contentChanged");
    const changed = JSON.stringify(previous.global) !== JSON.stringify(input.global);
    if (changed)
      await db.academyPublishing.upsert({
        where: { id: "global" },
        create: { id: "global", settings: input.global },
        update: { settings: input.global, revision: { increment: 1 } },
      });
    const result = await db.academyCourse.updateMany({
      where: { id, revision: input.revision },
      data: {
        publishing: input.override ?? Prisma.DbNull,
        autoSelected: input.selected,
        placementPolicy: input.placementPolicy,
        showFuture: input.showFuture,
        revision: { increment: 1 },
      },
    });
    if (!result.count) throw new AcademyError(409, "contentChanged");
    await db.academyVideoVersion.updateMany({
      where: {
        state: "READY",
        lesson: {
          OR: [
            { courseId: id },
            ...(changed ? [{ course: { autoSelected: true, publishing: { equals: Prisma.DbNull } } }] : []),
          ],
        },
      },
      data: invalidate,
    });
    await db.academyActivity.create({
      data: { actor, userId: actor, courseId: id, event: "publishing-settings", details: input },
    });
  });
  return publishingSettings(id);
}

const inactive = ["CANCELLED", "ABANDONED"];
const states: Record<string, string> = {
  UPLOADING: "Uploading",
  QUEUED: "Queued",
  PROCESSING: "Processing",
  FAILED: "Processing Failed",
  ABANDONED: "Abandoned",
  CANCELLED: "Cancelled",
};
export async function pipeline(courseId: string) {
  const [c, settings, queue] = await Promise.all([
    prisma.academyCourse.findUniqueOrThrow({
      where: { id: courseId },
      include: {
        lessons: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            revision: true,
            titleEn: true,
            sourceId: true,
            moduleNumber: true,
            published: true,
            versions: {
              orderBy: { createdAt: "desc" },
              select: {
                id: true,
                state: true,
                language: true,
                percent: true,
                error: true,
                validationErrors: true,
                review: true,
                reviewState: true,
                checkedAt: true,
                active: true,
                automatic: true,
                publishPending: true,
                attempts: true,
                uploadBytes: true,
                receivedBytes: true,
                startedAt: true,
                finishedAt: true,
                processingLog: true,
                updatedAt: true,
                availableAt: true,
              },
            },
          },
        },
      },
    }),
    globalSettings(prisma),
    prisma.academyVideoVersion.findMany({
      where: { state: "QUEUED" },
      orderBy: [{ availableAt: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    }),
  ]);
  const rules = effective(settings.global, c);
  const rows = c.lessons.map(({ versions, ...lesson }) => {
    const details = versions.map(({ review, ...v }) => {
      const reviewState = reviewStatus({ ...v, review }, rules);
      const status =
        states[v.state] ??
        (lesson.published && v.active
          ? v.automatic
            ? "Automatically Published"
            : "Published"
          : !v.checkedAt
            ? "Validating"
            : v.validationErrors.length
              ? "Validation Failed"
              : reviewState === "NOT_REVIEWED"
                ? "Waiting for Manual Review"
                : "Ready to Publish");
      const elapsed = v.startedAt
        ? Math.max(0, Math.round(((v.finishedAt?.getTime() ?? Date.now()) - v.startedAt.getTime()) / 1000))
        : 0;
      return {
        ...v,
        status,
        reviewState,
        elapsed,
        position: queue.findIndex((x) => x.id === v.id) + 1,
        eta:
          v.state === "PROCESSING" && v.percent
            ? Math.round((elapsed * (100 - v.percent)) / v.percent)
            : null,
        stale: v.state === "UPLOADING" && Date.now() - v.updatedAt.getTime() > 15 * 60 * 1000,
      };
    });
    const active = details.filter((v) => !inactive.includes(v.state));
    // skip incomplete replacements when a complete version exists

    const current =
      active.find((v) => lesson.published && v.active) ??
      active.find((v) => v.language === c.language && v.state !== "UPLOADING") ??
      active.find((v) => v.state !== "UPLOADING") ??
      active[0];
    return { ...lesson, versions: details, current };
  });
  return { rows, rules, enabled: automatic(rules, c.autoSelected), status: c.status };
}
export type Pipeline = Awaited<ReturnType<typeof pipeline>>;
export function summarize(rows: Pipeline["rows"]) {
  const count = (status: string) => rows.filter((r) => !r.published && r.current?.status === status).length;
  const match = (pattern: RegExp) =>
    rows.filter((r) => !r.published && r.current?.validationErrors.some((e) => pattern.test(e))).length;
  return {
    "Total selected lessons": rows.length,
    "Ready to publish": count("Ready to Publish"),
    "Still processing": count("Processing"),
    "Waiting in queue": count("Queued"),
    Uploading: count("Uploading"),
    "Missing video": rows.filter((r) => !r.current).length + match(/Missing video/),
    "Missing thumbnail": match(/Missing thumbnail/),
    "Missing subtitles": match(/Missing subtitles/),
    "Missing transcript": match(/Missing transcript/),
    "Invalid quiz": match(/Invalid quiz/),
    "Missing answer key": match(/Missing answer key/),
    "Already published": rows.filter((r) => r.published).length,
    "Failed validation": count("Validation Failed"),
    "Waiting for manual review": count("Waiting for Manual Review"),
    "Processing failed": count("Processing Failed"),
  };
}
export async function batch(id: string, input: z.infer<typeof batchInput>, actor: string) {
  const before = await pipeline(id);
  const selected = before.rows.filter((r) => input.ids.includes(r.id));
  if (selected.length !== input.ids.length) throw new AcademyError(409, "contentChanged");
  // Bind confirmation to the exact preview. A queued version may finish while the dialog is open.
  const sign = (payload: string) =>
    createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(payload).digest("hex");
  const encode = (rows: typeof selected, rules: Pipeline["rules"]) => {
    const payload = Buffer.from(
      JSON.stringify({
        actor,
        id,
        rules,
        expires: Date.now() + 900000,
        rows: rows.map((r) => ({
          lesson: r.id,
          revision: r.revision,
          id: r.current?.id ?? "",
          state: r.current?.status ?? "",
          updatedAt: r.current?.updatedAt.getTime() ?? 0,
        })),
      }),
    ).toString("base64url");
    return payload + "." + sign(payload);
  };
  const approved = new Map<string, { state: string }>();
  if (input.action === "publish") {
    const [payload, signature] = (input.confirmation ?? "").split(".");
    if (!payload || signature !== sign(payload)) throw new AcademyError(409, "contentChanged");
    const preview = z
      .object({
        actor: z.string(),
        id: z.string(),
        expires: z.number(),
        rules: z.unknown(),
        rows: z.array(
          z.object({
            lesson: z.string(),
            id: z.string(),
            revision: z.number(),
            state: z.string(),
            updatedAt: z.number(),
          }),
        ),
      })
      .parse(JSON.parse(Buffer.from(payload, "base64url").toString()));
    if (
      actor !== preview.actor ||
      id !== preview.id ||
      Date.now() > preview.expires ||
      JSON.stringify(before.rules) !== JSON.stringify(preview.rules) ||
      preview.rows.length !== selected.length
    )
      throw new AcademyError(409, "contentChanged");
    for (const [i, row] of selected.entries()) {
      const old = preview.rows[i];
      if (
        old.lesson !== row.id ||
        old.revision !== row.revision ||
        old.id !== (row.current?.id ?? "") ||
        (old.state === "Ready to Publish" && old.updatedAt !== row.current?.updatedAt.getTime())
      )
        throw new AcademyError(409, "contentChanged");
      approved.set(row.id, old);
    }
  }
  const issues: string[] = [];
  for (const row of selected) {
    const v = row.current;
    if (!v || row.published) continue;
    try {
      if (input.action === "stop") {
        await prisma.academyVideoVersion.updateMany({
          where: { id: v.id, active: false },
          data: { publishPending: false, held: true },
        });
        continue;
      }
      if (input.action === "retry") {
        if (v.state === "FAILED") await manageVersion(v.id, { action: "retry" }, actor);
        continue;
      }
      if (
        input.action === "publish" &&
        input.remaining &&
        ["Queued", "Processing"].includes(approved.get(row.id)?.state ?? "")
      ) {
        await prisma.academyVideoVersion.updateMany({
          where: {
            id: v.id,
            active: false,
            lesson: { revision: row.revision, published: false },
            state: { in: ["QUEUED", "PROCESSING", "READY"] },
          },
          data: { publishPending: true, held: false, ...invalidate },
        });
        continue;
      }
      if (
        v.state === "READY" &&
        (input.action === "validate" ||
          (approved.get(row.id)?.state === "Ready to Publish" && v.status === "Ready to Publish"))
      ) {
        const result = await evaluate(v.id, input.action === "publish" ? "batch" : "validate", {
          lessonId: row.id,
          revision: row.revision,
          policy: JSON.stringify(before.rules),
        });
        if (input.action === "publish" && !result.published)
          issues.push(
            row.sourceId + " · " + (result.errors.join(" ") || "Review or refresh the selected version."),
          );
      }
    } catch (e) {
      issues.push(
        row.sourceId + " · " + (e instanceof AcademyError ? e.code : "Check failed. Retry this lesson."),
      );
    }
  }
  const after = await pipeline(id);
  const rows = after.rows.filter((r) => input.ids.includes(r.id));
  if (input.action === "publish")
    await prisma.academyActivity.create({
      data: {
        actor,
        userId: actor,
        courseId: id,
        event: "batch-publish",
        details: { ids: input.ids, remaining: !!input.remaining, issues },
      },
    });
  return {
    summary: summarize(rows),
    confirmation: input.action === "validate" ? encode(rows, after.rules) : "",
    issues,
  };
}
export async function manageVersion(id: string, input: z.infer<typeof versionAction>, actor: string) {
  return prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-upload'),hashtext(${id}))::text`;
    const v = await db.academyVideoVersion.findUniqueOrThrow({ where: { id } });
    if (v.active || v.snapshot) throw new AcademyError(409, "reviewUnavailable");
    if (input.action === "retry" && v.state === "FAILED")
      return db.academyVideoVersion.update({
        where: { id },
        data: { state: "QUEUED", attempts: 0, error: null, availableAt: new Date(), percent: 0 },
      });
    if (input.action === "reject" && v.state === "READY")
      return db.academyVideoVersion.update({
        where: { id },
        data: { ...invalidate, reviewState: "MANUALLY_REJECTED", review: Prisma.DbNull },
      });
    if (
      v.receivedBytes !== input.receivedBytes ||
      v.receivedBytes >= v.uploadBytes ||
      !["UPLOADING", ...inactive].includes(v.state)
    )
      throw new AcademyError(409, "uploadOffset");
    if (input.action === "resume" && actor === v.uploadedBy)
      return db.academyVideoVersion.update({ where: { id }, data: { state: "UPLOADING" } });
    if (input.action === "archive" && v.state === "UPLOADING" && Date.now() - v.updatedAt.getTime() < 900000)
      throw new AcademyError(409, "Wait for 15 minutes of inactivity before archiving.");
    if (input.action === "cancel" && actor !== v.uploadedBy)
      throw new AcademyError(409, "Only the uploader may cancel.");
    if (input.action !== "archive" && input.action !== "cancel") throw new AcademyError(409, "uploadOffset");
    return db.academyVideoVersion.update({
      where: { id },
      data: { state: input.action === "archive" ? "ABANDONED" : "CANCELLED", publishPending: false },
    });
  });
}
