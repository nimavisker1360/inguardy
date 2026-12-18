import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, authErrorResponse } from "@/lib/server-auth";
import { configSchema, day, defaults, intraday, mappedSymbols } from "@/lib/market-history";
import { checkLicense, configId, marketConfig } from "@/server/market/policy";
import { enqueue } from "@/server/market/sync";
import { providerReport } from "@/server/market-intelligence/provider-transport";
export const dynamic = "force-dynamic";
const reply = (value: unknown, status = 200) =>
  NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const failure = (error: unknown) =>
  authErrorResponse(error) ?? reply({ error: "Market history operation failed." }, 503);
export async function GET() {
  try {
    await requireAdmin();
    const [config, plans, jobs, quality, usage, db, storage] = await Promise.all([
      marketConfig(),
      prisma.plan.findMany({ select: { id: true, name: true } }),
      prisma.marketDataSyncJob.findMany({ orderBy: { updatedAt: "desc" }, take: 40 }),
      prisma.historicalDataCoverage.findMany({ orderBy: { updatedAt: "desc" }, take: 40 }),
      providerReport(),
      prisma.$queryRaw<{ provider: string; symbol: string; frame: string; total: number; first: Date; last: Date }[]>`
 SELECT dataset provider,symbol,timeframe frame,COUNT(*)::int total,MIN(time) AS first,MAX(time) AS last FROM "ReplayReferenceCandle" GROUP BY 1,2,3
 UNION ALL SELECT "providerId","instrumentId",timeframe,COUNT(*)::int,MIN(timestamp),MAX(timestamp) FROM "HistoricalCandle" WHERE "expiresAt" IS NULL OR "expiresAt">NOW() GROUP BY 1,2,3 ORDER BY 1,2,3`,
      prisma.$queryRaw<
        { size: string }[]
      >`SELECT pg_size_pretty(pg_total_relation_size('"HistoricalCandle"')+pg_total_relation_size('"ReplayReferenceCandle"')) AS size`,
    ]);
    let online = "Authorized";
    try {
      await checkLicense(config, "twelve");
    } catch (e) {
      online = e instanceof Error && e.name === "Error" ? e.message : "Unavailable";
    }
    return reply({ config, plans, jobs, quality, usage, online, db, size: storage[0].size });
  } catch (e) {
    return failure(e);
  }
}
export async function PUT(request: Request) {
  try {
    await requireAdmin();
    const parsed = configSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({ error: "Invalid settings · " + parsed.error.issues[0].path.join(".") }, 400);
    const c = parsed.data;
    if (
      !c.fxArchive.attribution ||
      c.fxArchive.credit !== defaults.fxArchive.credit ||
      c.reference.credit !== defaults.reference.credit ||
      !c.reference.attribution
    )
      return reply({ error: "Keep the required archive attribution." }, 400);
    if (c.twelve.temporary && !c.twelve.ttl) return reply({ error: "Set cache duration." }, 400);
    if (c.entries.some((e) => e.provider === "twelve" && e.frames.length)) {
      try {
        await checkLicense(c, "twelve");
      } catch {
        return reply({ error: "Verify the plan, authorized use and server license before enabling Twelve Data." }, 403);
      }
    }
    const settings = JSON.parse(JSON.stringify(c));
    await prisma.$transaction(async (tx) => {
      await tx.marketIntelligenceConfig.upsert({
        where: { id: configId },
        create: { id: configId, settings },
        update: { settings },
      });
      // Never extend a previous license window when policy changes.
      const r = c.twelve,
        ttl = r.storage ? r.retentionDays * 86400 : r.temporary ? r.ttl : 0;
      if (!r.storage || ttl || !r.shared || !r.commercial || !r.derived) {
        const deadline = new Date(Date.now() + (r.shared && r.commercial && r.derived ? ttl : 0) * 1000);
        await tx.historicalCandle.updateMany({
          where: { providerId: "twelve", OR: [{ expiresAt: null }, { expiresAt: { gt: deadline } }] },
          data: { expiresAt: deadline },
        });
      }
    });
    return reply({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
const commands = z.union([
  z.strictObject({ action: z.enum(["cancel", "retry"]), id: z.string().max(100) }),
  z.strictObject({
    action: z.enum(["download", "update", "repair", "validate"]),
    provider: z.enum(["reference", "twelve", "fxArchive"]),
    symbol: z.enum(mappedSymbols),
    frame: z.enum(intraday),
    from: z.iso.date(),
    through: z.iso.date(),
  }),
]);
export async function POST(request: Request) {
  try {
    await requireAdmin();
    const parsed = commands.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({ error: "Invalid command or UTC dates." }, 400);
    const cmd = parsed.data;
    if ("id" in cmd) {
      const retry = cmd.action === "retry";
      const result = await prisma.marketDataSyncJob.updateMany({
        where: { id: cmd.id, status: { in: retry ? ["failed", "cancelled"] : ["queued", "running"] } },
        data: retry
          ? { status: "queued", nextRun: new Date(), error: null, leaseUntil: null }
          : { status: "cancelled", leaseUntil: null },
      });
      return result.count ? reply({ ok: true }) : reply({ error: "Job status changed." }, 409);
    }
    const config = await marketConfig();
    const entry = config.entries.find((e) => e.provider === cmd.provider && e.symbol === cmd.symbol);
    if (!entry || (cmd.provider !== "twelve" && cmd.action !== "validate"))
      return reply({ error: "Use the verified archive importer for offline data." }, 400);
    try {
      await checkLicense(config, entry.provider);
      return reply(
        await enqueue(entry, cmd.frame, Date.parse(cmd.from), Date.parse(cmd.through) + day, cmd.action),
        202,
      );
    } catch {
      return reply({ error: "Check the license, enabled timeframe and range (up to 32,000 closed slots)." }, 422);
    }
  } catch (e) {
    return failure(e);
  }
}
