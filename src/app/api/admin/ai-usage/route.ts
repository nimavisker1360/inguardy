import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createHmac, timingSafeEqual } from "node:crypto";
import { requireAdmin, authErrorResponse } from "@/lib/server-auth";
import { policy, windowAt, readAiAllowance } from "@/server/ai/daily-quota";
import prisma from "@/lib/prisma";
import { validZone } from "@/lib/display-time";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const failure = (e: unknown) => authErrorResponse(e) ?? reply({ error: "Service unavailable" }, 503);
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const params = new URL(req.url).searchParams;
    const current = await policy(prisma);
    const w = await windowAt(prisma, current.zone);
    const id = params.get("id");
    if (id) {
      if (id.length > 128 || !(await prisma.user.findUnique({ where: { id }, select: { id: true } })))
        return reply({}, 404);
      return reply(await readAiAllowance(id));
    }
    const search = params.get("q")?.trim().slice(0, 120) ?? "";
    const offset = z.coerce.number().int().min(0).max(1000000).catch(0).parse(params.get("offset"));
    const aggregate = (field: Prisma.Sql, users = false) => prisma.$queryRaw`
 SELECT ${field} AS label,${users ? Prisma.sql`u.id` : Prisma.sql`NULL`} AS id,
 count(*) FILTER (WHERE e."createdAt">=${w.dayStart})::int AS today,
 count(*)::int AS month,
 count(*) FILTER (WHERE status='SUCCESS')::int AS success,
 count(*) FILTER (WHERE status='FAILED')::int AS failed,
 count(*) FILTER (WHERE status='PENDING')::int AS pending,
 sum(input+output)::text AS tokens,sum("estimatedUsd")::text AS cost,
 count(*) FILTER (WHERE "estimatedUsd" IS NULL)::int AS unknown
 FROM "AiUsageEvent" e JOIN "User" u ON u.id=e."userId"
 WHERE e."createdAt">=${w.monthStart}
 ${users ? Prisma.sql`AND position(lower(${search}) in lower(u.email))>0` : Prisma.empty}
 GROUP BY 1,2 ORDER BY month DESC,1 ${users ? Prisma.sql`LIMIT 26 OFFSET ${offset}` : Prisma.empty}`;
    const [feature, plan, users, audit, first] = await Promise.all([
      aggregate(Prisma.sql`e.feature`),
      aggregate(Prisma.sql`e."planName"`),
      aggregate(Prisma.sql`u.email`, true),
      prisma.aiQuotaPolicy.findMany({ take: 12, orderBy: { revision: "desc" } }),
      prisma.aiUsageEvent.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    return reply({
      feature,
      plan,
      users,
      current,
      audit,
      first: first?.createdAt,
      reset: current.mode === "rolling" ? null : current.mode === "monthly" ? w.nextMonth : w.tomorrow,
    });
  } catch (e) {
    return failure(e);
  }
}
const change = z
  .object({
    mode: z.enum(["fixed", "rolling", "monthly"]),
    zone: z.string().refine(validZone),
    revision: z.number().int().min(0),
    approval: z.string().max(120).optional(),
  })
  .strict();
export async function POST(req: Request) {
  try {
    const { id } = await requireAdmin();
    if (
      !req.headers.get("content-type")?.includes("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      return reply({}, 403);
    const parsed = change.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    const { mode, zone, revision, approval } = parsed.data;
    return await prisma.$transaction(async (tx) => {
      if (approval) await tx.$executeRaw`SELECT pg_advisory_xact_lock(1904756231)`;
      const current = await policy(tx);
      if (current.revision !== revision) return reply({}, 409);
      if (
        !(
          await tx.$queryRaw<
            { ok: boolean }[]
          >`SELECT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=${zone}) AS ok`
        )[0].ok
      )
        return reply({}, 400);
      const w = await windowAt(tx, zone);
      const rolling = mode === "rolling";
      const from = rolling ? new Date(+w.now - 86400000) : mode === "monthly" ? w.monthStart : w.dayStart;
      const [stats] = await tx.$queryRaw<
        { accounts: number; requests: number; first: Date | null }[]
      >`SELECT count(distinct "userId")::int accounts,count(*)::int requests,min("createdAt") AS first FROM "AiUsageEvent" WHERE "createdAt">=${from}`;
      const reset = rolling
        ? stats.first
          ? new Date(+stats.first + 86400000)
          : null
        : mode === "monthly"
          ? w.nextMonth
          : w.tomorrow;
      const expires = approval ? Number(approval.split(".")[0]) : +w.now + 300000;
      const digest = createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
        .update(JSON.stringify([id, revision, mode, zone, w.dayStart, expires]))
        .digest("hex");
      const token = expires + "." + digest;
      if (!approval)
        return reply({
          approval: token,
          reset,
          days: w.days,
          accounts: stats.accounts,
          requests: stats.requests,
        });
      if (
        expires <= +w.now ||
        !Number.isSafeInteger(expires) ||
        Buffer.byteLength(token) !== Buffer.byteLength(approval) ||
        !timingSafeEqual(Buffer.from(token), Buffer.from(approval))
      )
        return reply({}, 409);
      const log = await tx.aiQuotaPolicy.create({ data: { mode, zone, actorId: id } });
      return reply({ revision: log.revision });
    });
  } catch (e) {
    return failure(e);
  }
}
