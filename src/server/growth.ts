import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getUserEntitlements } from "@/server/entitlements";
import { allowed, type Scope } from "@/lib/entitlements";
import { journal, currentPolicy } from "@/server/discipline/data";
import { discipline, dayMs } from "@/lib/discipline/analytics";
import { overview } from "@/server/academy/overview";
import { step, academyUrl } from "@/lib/academy/overview";
import {
  phase,
  shouldRemind,
  tracks,
  schedule,
  priorities,
  utc,
  type Metrics,
  type Plan,
  type Evidence,
  type Task,
} from "@/lib/growth";

type DB = Prisma.TransactionClient;
export class GrowthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function access(id: string, db: DB = prisma) {
  const a = await getUserEntitlements(id, undefined, db);
  if (
    !a.sku.startsWith("FULL_PATH_") ||
    a.legacy ||
    !allowed(a.rights, "improvement")
  )
    throw new GrowthError(403, "Full Path access required.");
  return a.scope;
}

async function read(db: DB, id: string, scope: Scope, archive?: string) {
  const [row] = await db.$queryRaw<
    (Omit<Plan, "startedAt"> & { startedAt: Date })[]
  >`
 SELECT id,version,"startedAt",focus,paused,reminder,baseline,schedule,entries
 FROM "GrowthPlan" WHERE "userId"=${id} AND scope=${scope}
 AND (CASE WHEN ${archive ?? null}::text IS NULL THEN "archivedAt" IS NULL ELSE id=${archive ?? null} AND "archivedAt" IS NOT NULL END)`;
  return row ? { ...row, startedAt: row.startedAt.toISOString() } : null;
}
export async function growthNav(id: string) {
  const a = await getUserEntitlements(id);
  if (!allowed(a.rights, "improvement")) return null;
  const [p] = await prisma.$queryRaw<
    {
      paused: boolean;
      reminder: Plan["reminder"];
      n: number;
      last: string | null;
    }[]
  >`
 SELECT paused,reminder,jsonb_array_length(entries) n,entries->-1->>'date' AS last
 FROM "GrowthPlan" WHERE "userId"=${id} AND scope=${a.scope} AND "archivedAt" IS NULL`;
  const day = p ? p.n + 1 : 0;
  return {
    day:
      p && shouldRemind(p.paused, p.reminder, p.n, p.last, utc(new Date()))
        ? day
        : 0,
  };
}

export async function metrics(userId: string, now: Date): Promise<Metrics> {
  const since = new Date(+now - 30 * dayMs);
  const range = { gte: since, lte: now };
  const [
    { all },
    policy,
    dna,
    initial,
    placement,
    lifetime,
    risk,
    checks,
    coach,
    lessons,
    quizzes,
  ] = await Promise.all([
    journal(userId, undefined, since),
    currentPolicy(userId),
    prisma.dnaAttempt.findFirst({
      where: { userId, excluded: false, submittedAt: { lte: now } },
      orderBy: { submittedAt: "desc" },
      select: { result: true, answers: true },
    }),
    prisma.dnaAttempt.findFirst({
      where: {
        userId,
        kind: "initial_assessment",
        excluded: false,
        submittedAt: { lte: now },
      },
      orderBy: { submittedAt: "desc" },
      select: { answers: true },
    }),
    prisma.academyPlacementAttempt.findFirst({
      where: { userId, submittedAt: { lte: now } },
      orderBy: { submittedAt: "desc" },
      select: { result: true },
    }),
    prisma.trade.findFirst({
      where: {
        userId,
        account: { userId },
        status: { not: "CANCELLED" },
        openedAt: { lte: now },
      },
      select: { id: true },
    }),
    prisma.riskEvent.count({
      where: {
        userId,
        account: { userId },
        createdAt: range,
        riskLevel: { not: "SAFE" },
      },
    }),
    prisma.checklistRun.aggregate({
      where: {
        userId,
        completed: true,
        updatedAt: range,
        compliance: { gte: 0, lte: 100 },
      },
      _avg: { compliance: true },
      _count: true,
    }),
    prisma.tradeCoachCommitment.findFirst({
      where: { userId, acceptedAt: { lte: now }, sourceTrade: { userId } },
      orderBy: { acceptedAt: "desc" },
      select: { category: true },
    }),
    prisma.academyProgress.count({
      where: {
        userId,
        completedAt: { lte: now },
        exempted: false,
        lesson: { published: true },
      },
    }),
    prisma.academyProgress.count({
      where: {
        userId,
        passedAt: { lte: now },
        exempted: false,
        lesson: { published: true },
      },
    }),
  ]);
  const rows = all.filter((t) => t.opened && Date.parse(t.opened) <= +now);
  const d = discipline(rows, policy);
  const place = z
    .object({
      raw: z.number().nonnegative(),
      total: z.number().positive(),
      unmet: z.array(z.object({ category: z.string() })).optional(),
    })
    .safeParse(placement?.result);
  const profile = z
    .object({ needs: z.array(z.string()) })
    .safeParse(dna?.result);
  const experience = Object.values(
    (initial?.answers ?? dna?.answers ?? {}) as Record<string, string>,
  ).find((v) => ["never", "under6m", "sixTo12m", "over1y"].includes(v));
  return {
    score: d.score,
    compliance: d.compliance,
    reviewed: d.reviewed,
    trades: rows.length,
    lifetime: !!lifetime,
    critical: d.critical,
    risk,
    breaches: rows.filter((t) => t.riskExceeded).length,
    psych: rows.filter((t) => t.psychologyReviewed).length,
    checklist: checks._avg.compliance,
    checks: checks._count,
    dna: profile.success ? profile.data.needs : [],
    experience: experience ?? null,
    placement: place.success ? (100 * place.data.raw) / place.data.total : null,
    gap: place.success ? (place.data.unmet?.[0]?.category ?? null) : null,
    lessons,
    quizzes,
    coach: coach?.category ?? null,
    policy: policy.version,
  };
}
export async function nextLesson(id: string) {
  const info = await overview(id, "en");
  if (!info) return null;
  const { lesson, course, quiz } = step(info);
  if (
    !lesson ||
    !course ||
    lesson.access !== "OPEN" ||
    !lesson.ready ||
    lesson.completed
  )
    return null;
  return {
    title: lesson.title.en,
    quiz,
    href: academyUrl(course.id, "en", "open"),
  };
}
export async function dashboard(id: string, archive?: string) {
  const scope = await access(id);
  const now = new Date();
  const [plan, history] = await Promise.all([
    read(prisma, id, scope, archive),
    prisma.$queryRaw<
      { id: string; startedAt: Date; focus: Plan["focus"]; n: number }[]
    >`
 SELECT id,"startedAt",focus,jsonb_array_length(entries) n FROM "GrowthPlan" WHERE "userId"=${id} AND scope=${scope} AND "archivedAt" IS NOT NULL ORDER BY "startedAt" DESC`,
  ]);
  if (archive && !plan) throw new GrowthError(404, "Plan not found.");
  const frozen = archive || plan?.entries.length === 30;
  const [current, lesson] = await Promise.all([
    frozen && plan
      ? (plan.entries.at(-1)?.metrics ?? plan.baseline)
      : metrics(id, now),
    archive ? null : nextLesson(id).catch(() => null),
  ]);
  return {
    plan,
    today: utc(now),
    current,
    lesson,
    archived: !!archive,
    history: history.map((h) => ({ ...h, startedAt: utc(h.startedAt) })),
  };
}

const note = z
  .string()
  .trim()
  .min(15)
  .max(700)
  .refine(
    (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]/gu)).size >= 6,
    "Add a specific observation.",
  );
const ref = { id: z.string().uuid(), version: z.number().int().positive() };
const focus = z.enum(tracks);
const command = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("start"),
    focus: focus.optional(),
    confirm: z.literal(true),
    previous: z.strictObject(ref).nullable(),
  }),
  z.strictObject({ action: z.literal("focus"), ...ref, focus }),
  z.strictObject({ action: z.literal("pause"), ...ref, paused: z.boolean() }),
  z.strictObject({
    action: z.literal("reminder"),
    ...ref,
    reminder: z.enum(["daily", "weekly", "off"]),
  }),
  z.strictObject({ action: z.literal("reflect"), ...ref, note, next: note }),
  z.strictObject({ action: z.literal("verify"), ...ref }),
]);

// Read evidence from the owning module. No lesson or checklist status can be supplied by the client.
async function proof(
  db: DB,
  userId: string,
  task: Task,
  from: Date,
  now: Date,
) {
  const range = { gte: from, lte: now };
  switch (task.kind) {
    case "learning": {
      const row = await db.academyProgress.findFirst({
        where: {
          userId,
          lesson: { published: true },
          exempted: false,
          OR: [{ completedAt: range }, { passedAt: range }],
        },
        select: { passedAt: true },
      });
      if (row)
        return row.passedAt && row.passedAt >= from && row.passedAt <= now
          ? "Passed academy quiz"
          : "Academy lesson completed";
      break;
    }
    case "journal":
      if (
        await db.dailyJournal.count({ where: { userId, completedAt: range } })
      )
        return "Completed daily journal";
      break;
    case "psychology":
      if (
        await db.trade.count({
          where: {
            userId,
            account: { userId },
            psychologyReviewCompletedAt: range,
          },
        })
      )
        return "Psychology review";
      break;
    case "checklist":
      if (
        await db.checklistRun.count({
          where: {
            userId,
            completed: true,
            checkedAt: range,
            compliance: { not: null },
          },
        })
      )
        return "Completed checklist";
      break;
    case "replay":
      if (
        await db.backtestSession.count({
          where: {
            userId,
            completedAt: range,
            currentCandleTime: { not: null },
          },
        })
      )
        return "Saved replay completed";
      break;
  }
  throw new GrowthError(
    422,
    "No matching record since today’s practice opened. Complete the linked activity or save a paper exercise here.",
  );
}
export async function change(id: string, input: unknown) {
  const parsed = command.safeParse(input);
  if (!parsed.success)
    throw new GrowthError(
      400,
      "Check both fields. Use 15–700 characters with specific details.",
    );
  const c = parsed.data;
  const scope = await access(id);
  const stats = ["start", "focus", "reflect", "verify"].includes(c.action)
    ? await metrics(id, new Date())
    : null;
  return prisma.$transaction(
    async (db) => {
      await db.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${"growth:" + scope + ":" + id},0))`;
      if ((await access(id, db)) !== scope)
        throw new GrowthError(403, "Access changed.");
      const p = await read(db, id, scope);
      const now = new Date(),
        today = utc(now);
      const target = c.action === "start" ? c.previous : c;
      if (
        (p?.id ?? null) !== (target?.id ?? null) ||
        p?.version !== target?.version
      )
        throw new GrowthError(409, "Your plan changed. Refresh and try again.");
      if (c.action === "start") {
        const focus = c.focus ?? priorities(stats!, p ?? undefined)[0].focus;
        if (p)
          await db.$executeRaw`UPDATE "GrowthPlan" SET "archivedAt"=${now} WHERE id=${p.id} AND "userId"=${id} AND scope=${scope}`;
        await db.$executeRaw`INSERT INTO "GrowthPlan"(id,"userId",scope,"startedAt",focus,reminder,baseline,schedule)
 VALUES(${randomUUID()},${id},${scope},${now},${focus},${p?.reminder ?? "off"},${JSON.stringify(stats)}::jsonb,${JSON.stringify(schedule(stats!, focus))}::jsonb)`;
        return;
      }
      if (!p) throw new GrowthError(404, "Plan not found.");
      const state = phase(p, today);
      if (c.action === "reminder") p.reminder = c.reminder;
      else if (state.done) throw new GrowthError(409, "This plan is complete.");
      else if (c.action === "pause") p.paused = c.paused;
      else if (c.action === "focus") {
        p.focus = c.focus;
        p.schedule = p.schedule
          .slice(0, state.count)
          .concat(schedule(stats!, c.focus).slice(state.count));
      } else {
        if (!state.available)
          throw new GrowthError(
            409,
            "Practice is paused or already recorded today.",
          );
        const entry: Evidence = {
          at: now.toISOString(),
          date: today,
          metrics: stats!,
          source: "Written exercise",
        };
        if (c.action === "reflect") {
          const key = (v: string) =>
            v.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
          if (
            key(c.note) === key(c.next) ||
            p.entries.some((e) => e.note && key(e.note) === key(c.note))
          )
            throw new GrowthError(
              422,
              "Add a new observation and a distinct next action.",
            );
          entry.note = c.note;
          entry.action = c.next;
        } else
          entry.source = await proof(
            db,
            id,
            p.schedule[state.count],
            new Date(Math.max(Date.parse(today), Date.parse(p.startedAt))),
            now,
          );
        p.entries.push(entry);
      }
      await db.$executeRaw`UPDATE "GrowthPlan" SET version=version+1,paused=${p.paused},reminder=${p.reminder},focus=${p.focus},entries=${JSON.stringify(p.entries)}::jsonb,schedule=${JSON.stringify(p.schedule)}::jsonb WHERE id=${p.id} AND "userId"=${id} AND scope=${scope}`;
    },
    { timeout: 10000 },
  );
}
