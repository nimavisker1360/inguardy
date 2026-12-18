import {getUserEntitlements} from "@/server/entitlements"
import {allowed,type Rights} from "@/lib/entitlements"
import { Prisma, type AcademyCourse } from "@prisma/client";
import { z } from "zod";
import { invalidate, clearReview } from "./publication";
import prisma from "@/lib/prisma";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";
import { getAdminEmails } from "@/lib/subscription-policy";
import { finalSchema, policies } from "@/lib/academy/production";
import { scope } from "@/lib/academy/placement";
import { entitlement } from "@/server/payments/whop-sandbox/personal";
import { AcademyError, catalogLock } from "./service";

type Db = Prisma.TransactionClient;
export async function audience(db: Db, userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      role: true,
      email: true,
      emailVerified: true,
      subscriptions: {
        where: activeSubscriptionWhere(),
        select: { plan: { select: { slug: true, isTrial: true } } },
      },
    },
  });
  const test=entitlement(userId);
  const {rights}=await getUserEntitlements(userId,undefined,db);
  if(test)return {rights,tester:true,sandboxFullPath:false,admin:false,email:"",plans:test.slug && user.emailVerified?[{slug:test.slug,isTrial:false}]:[]};

  return {
    rights,tester:false,sandboxFullPath: false,
    email: user.email.toLowerCase(),
    admin: user.role === "ADMIN" || getAdminEmails().includes(user.email.toLowerCase()),
    plans: user.subscriptions.map((s) => s.plan),
  };
}
export function eligible(
  c: Pick<AcademyCourse, "status" | "access" | "grants"> & {slug?:string|null},
  a: Omit<Awaited<ReturnType<typeof audience>>,"sandboxFullPath"|"tester"|"rights"> & {rights?:Rights;sandboxFullPath?:boolean;tester?:boolean},
) {
  if(!a.admin && a.rights){
    if(c.slug==='foundations-of-trading'&&!allowed(a.rights,'foundations'))return false
    if(c.slug==='inguardy-technical-analysis'&&(!allowed(a.rights,'technical')||!allowed(a.rights,'modules')))return false
  }
  if (!a.admin && a.tester && c.slug!=="foundations-of-trading" && a.plans.some(p=>p.slug.startsWith("COACH_")))return false;
  if (!a.admin && c.slug==="inguardy-technical-analysis" && a.plans.length && a.plans.every(p=>p.slug.startsWith("COACH_")||p.isTrial) && a.plans.some(p=>p.slug.startsWith("COACH_"))) return false;
  return (
    c.status === "PUBLISHED" &&
    (a.admin ||
      c.access.includes("FREE") ||
      c.grants.includes(a.email) ||
      (a.sandboxFullPath && c.access.includes("ACTIVE") && scope.some((slug) => slug === c.slug)) ||
      a.plans.some((p) =>
        c.access.some(
          (x) => x === "ACTIVE" || x === (p.isTrial ? "TRIAL" : "PAID") || x === "plan:" + p.slug,
        ),
      ))
  );
}
export async function assertCourse(db: Db, userId: string, c: AcademyCourse) {
  if (!eligible(c, await audience(db, userId))) throw new AcademyError(403, "forbidden");
}
const natural = z.number().int().min(0).max(100000);
const name = z.string().trim().min(1).max(160);
const title = z.string().trim().max(160);
const text = z.string().trim().max(3000);
const info = { description: text, objectives: text };
const common = { courseId: name, revision: natural };
const mod = natural.min(1);
const command = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("course"),
    id: name.optional(),
    revision: natural.optional(),
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
    titleEn: name,
    titleFa: title,
    description: text,
    cover: z.union([z.literal(""), z.url({ protocol: /^https$/ })]),
    difficulty: title,
    language: z.string().regex(/^[a-z]{2}$/),
    minutes: natural,
    sort: natural,
    status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
    access: z.array(name).max(100),
    grants: z.array(z.email().toLowerCase()).max(500),
    watermark: z.boolean(),
    allowReview: z.boolean(),
  }),
  z.object({
    ...common,
    kind: z.literal("module"),
    number: mod,
    title: name,
    ...info,
    difficulty: title,
    prerequisite: mod.nullable(),
    sort: natural,
    published: z.boolean(),
  }),
  z.object({ ...common, kind: z.literal("exam"), number: mod, exam: finalSchema.nullable() }),
  z.object({
    ...common,
    kind: z.literal("lesson"),
    id: name.optional(),
    sourceId: z.string().regex(/^\d{1,5}\.\d{1,5}$/),
    moduleNumber: mod,
    titleEn: name,
    titleFa: title,
    descriptionEn: text,
    descriptionFa: text,
    objectives: text,
    resources: text,
    passPercent: natural.min(1).max(100),
    retryLimit: natural.max(100),
    quizSize: natural.min(1).max(40),
    completion: z.enum(policies).nullable(),
    sort: natural,
  }),
  z.object({ ...common, kind: z.literal("move"), module: mod, before: mod }),
  z.object({
    ...common,
    kind: z.literal("student"),
    userId: name,
    lessonId: name.optional(),
    confirm: z.literal(true),
    action: z.enum(["reset-placement", "reset-progress", "reset-quiz", "start", "exempt", "reset-final"]),
  }),
]);

async function reorder(db: Db, courseId: string, move?: { id: string; sort: number }) {
  const modules = await db.academyModule.findMany({
    where: { courseId },
    orderBy: [{ sort: "asc" }, { number: "asc" }],
    include: {
      lessons: { orderBy: { position: "asc" }, select: { id: true, sourceId: true, position: true } },
    },
  });
  const seen = new Set<number>();
  const ordered = modules.flatMap((m) => {
    if (m.prerequisite && !seen.has(m.prerequisite)) throw new AcademyError(422, "prerequisite");
    seen.add(m.number);
    const list = m.lessons;
    const i = list.findIndex((l) => l.id === move?.id);
    if (i >= 0 && move) list.splice(Math.max(0, move.sort - 1), 0, ...list.splice(i, 1));
    return list;
  });
  const positions = ordered.map((l) => l.position).sort((a, b) => a - b);
  const changes = ordered.filter((l, i) => l.position !== positions[i]);
  for (const l of changes)
    await db.academyLesson.update({ where: { id: l.id }, data: { position: -l.position } });
  for (const [i, l] of ordered.entries())
    await db.academyLesson.update({
      where: { id: l.id },
      data: { position: positions[i], nextLessonId: ordered[i + 1]?.sourceId ?? null },
    });
}
export async function catalogChange(actor: string, body: unknown) {
  const parsed = command.safeParse(body);
  if (!parsed.success) throw new AcademyError(422, "invalidInput");
  const input = parsed.data;
  return prisma
    .$transaction(
      async (db) => {
        await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
        if (input.kind === "course") {
          const { kind, id, revision, ...data } = input;
          if (!id && ["legacy", "technical", "introductory", "video-library"].includes(data.slug))
            throw new AcademyError(409, "duplicate");
          if (id && (!revision || !(await db.academyCourse.findFirst({ where: { id, revision } }))))
            throw new AcademyError(409, "contentChanged");
          const c = id
            ? await db.academyCourse.update({ where: { id }, data: { ...data, revision: { increment: 1 } } })
            : await db.academyCourse.create({ data: { id: data.slug, ...data } });
          await db.academyActivity.create({ data: { actor, userId: actor, courseId: c.id, event: kind } });
          if (id)
            await db.academyVideoVersion.updateMany({
              where: { lesson: { courseId: id }, state: "READY", active: false },
              data: invalidate,
            });
          return { id: c.id };
        }
        const { kind, courseId, revision } = input;
        const c = await db.academyCourse.findFirst({
          where: { id: courseId, revision },
          include: { modules: { orderBy: { sort: "asc" } } },
        });
        if (!c) throw new AcademyError(409, "contentChanged");
        if (kind === "student") {
          const { action, userId, lessonId } = input;
          const key = { userId, courseId };
          const enrollment = await db.academyEnrollment.findUnique({ where: { userId_courseId: key } });
          const lessons = await db.academyLesson.findMany({
            where: { courseId },
            orderBy: { position: "asc" },
          });
          const l = lessons.find((x) => x.id === lessonId);
          if (!enrollment && action !== "start" && action !== "reset-placement")
            throw new AcademyError(409, "locked");
          const now = new Date();
          const reset = {
            completedAt: null,
            passedAt: null,
            lastScore: null,
            lastAttemptPassed: null,
            attemptCount: 0,
            resetAt: now,
          };
          if (action === "start" || action === "reset-placement") {
            if (action === "start" && !l) throw new AcademyError(422, "invalidInput");
            const data = {
              startLessonId: action === "start" ? l!.id : "",
              level: action === "start" ? "Assigned" : "",
              categories: Prisma.DbNull,
              placementScore: 0,
              rulesRevision: revision,
              resetAt: now,
              finishedAt: null,
            };
            await db.academyEnrollment.upsert({
              where: { userId_courseId: key },
              create: { ...key, ...data },
              update: data,
            });
            await db.academyProgress.updateMany({
              where: { userId, lesson: { courseId } },
              data: { access: "LOCKED", exempted: false },
            });
          } else if (action === "reset-final") {
            await db.academyEnrollment.update({
              where: { userId_courseId: key },
              data: { resetAt: now, finishedAt: null },
            });
          } else {
            if (!l) throw new AcademyError(422, "invalidInput");
            const p = { userId, lessonId: l.id };
            const data =
              action === "exempt" ? { exempted: true, access: "EXEMPT" } : { ...reset, exempted: false };
            await db.academyProgress.upsert({
              where: { userId_lessonId: p },
              create: { ...p, ...data },
              update: data,
            });
            if (action === "reset-progress")
              await db.academyPlayback.updateMany({
                where: { userId, version: { lessonId: l.id } },
                data: { positionMs: 0, contiguousMs: 0, completedAt: null, token: null, sampleAt: null },
              });
            await db.academyEnrollment.update({
              where: { userId_courseId: key },
              data: { finishedAt: null, resetAt: now },
            });
          }
          await db.academyPlayback.updateMany({
            where: { userId, version: { lesson: { courseId } } },
            data: { token: null, sampleAt: null },
          });
          await db.academyActivity.create({
            data: {
              ...key,
              actor,
              lessonId,
              event: action,
              details: { previous: enrollment?.startLessonId ?? "" },
            },
          });
          return { id: courseId };
        }
        if (kind === "module") {
          const { number, title, description, objectives, difficulty, prerequisite, sort, published } = input;
          const data = { title, description, objectives, difficulty, prerequisite, sort, published };
          await db.academyModule.upsert({
            where: { courseId_number: { courseId, number } },
            create: { courseId, number, ...data },
            update: data,
          });
          await reorder(db, courseId);
        }
        if (kind === "exam") {
          if (
            !input.exam &&
            (await db.academyLesson.count({
              where: {
                courseId,
                moduleNumber: input.number,
                published: true,
                OR: [
                  { completion: "VIDEO_AND_MODULE_EXAM" },
                  ...(c.policy === "VIDEO_AND_MODULE_EXAM" ? [{ completion: null }] : []),
                ],
              },
            }))
          )
            throw new AcademyError(409, "examUnavailable");
          await db.academyModule.update({
            where: { courseId_number: { courseId, number: input.number } },
            data: { exam: input.exam ?? Prisma.DbNull },
          });
        }
        if (kind === "move") {
          const list = c.modules.map((m) => m.number);
          if (!list.includes(input.module) || !list.includes(input.before))
            throw new AcademyError(422, "invalidInput");
          const dest = list.indexOf(input.before);
          list.splice(list.indexOf(input.module), 1);
          list.splice(dest, 0, input.module);
          for (const [i, number] of list.entries())
            await db.academyModule.update({
              where: { courseId_number: { courseId, number } },
              data: { sort: i + 1 },
            });
          await reorder(db, courseId);
        }
        let lessonId;
        if (kind === "lesson") {
          const {
            id,
            sort,
            sourceId,
            moduleNumber,
            titleEn,
            titleFa,
            descriptionEn,
            descriptionFa,
            objectives,
            resources,
            passPercent,
            retryLimit,
            quizSize,
            completion,
          } = input;
          const data = {
            courseId,
            sourceId,
            moduleNumber,
            titleEn,
            titleFa,
            descriptionEn,
            descriptionFa,
            objectives,
            resources,
            passPercent,
            retryLimit,
            quizSize,
            completion,
          };
          if (!c.modules.some((m) => m.number === data.moduleNumber))
            throw new AcademyError(422, "invalidInput");
          const existing = id ? await db.academyLesson.findFirst({ where: { id, courseId } }) : null;
          if (id && (!existing || existing.sourceId !== data.sourceId))
            throw new AcademyError(422, "invalidInput");
          if (
            existing?.published &&
            (data.completion ?? c.policy) === "VIDEO_AND_QUIZ" &&
            (
              await db.academyVideoVersion.findMany({
                where: { lessonId: id, active: true },
                select: { snapshot: true },
              })
            ).some((v) => (v.snapshot as { questions: unknown[] }).questions.length !== data.quizSize)
          )
            throw new AcademyError(409, "fiveQuestionsRequired");
          const position =
            ((await db.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0) + 1;
          const l = id
            ? await db.academyLesson.update({ where: { id }, data: { ...data, revision: { increment: 1 } } })
            : await db.academyLesson.create({ data: { ...data, position, watchPercent: 100 } });
          if (id)
            await db.academyVideoVersion.updateMany({
              where: { lessonId: id, snapshot: { equals: Prisma.DbNull } },
              data: clearReview,
            });
          lessonId = l.id;
          await reorder(db, courseId, { id: l.id, sort });
        }
        if (kind === "module" || kind === "exam")
          await db.academyVideoVersion.updateMany({
            where: { lesson: { courseId, moduleNumber: input.number }, state: "READY", active: false },
            data: invalidate,
          });
        await db.academyCourse.update({ where: { id: courseId }, data: { revision: { increment: 1 } } });
        await db.academyActivity.create({ data: { userId: actor, actor, courseId, lessonId, event: kind } });
        return { id: courseId, lessonId };
      },
      { timeout: 20000 },
    )
    .catch((err) => {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
        throw new AcademyError(409, "duplicate");
      throw err;
    });
}
