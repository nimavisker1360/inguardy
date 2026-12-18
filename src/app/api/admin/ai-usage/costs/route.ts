import { z } from "zod";
import prisma from "@/lib/prisma";
import { authorize } from "@/server/payments/nowpayments/http";
import { authErrorResponse } from "@/lib/server-auth";
import { budgetThreshold, costConfig, margin } from "@/lib/ai-cost";
import { flags, activeModels, policyVersion } from "@/server/ai/router";
import { pricingVersion } from "@/lib/ai-models";
import { modelUsage, settings, budgetLock, totals } from "@/server/ai/meter";
import { policy, windowAt } from "@/server/ai/daily-quota";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function fail(e: unknown) {
  const code = (e as { status?: number })?.status;
  return (
    authErrorResponse(e) ??
    reply(
      { error: "Cost service unavailable" },
      code && code >= 400 && code < 500 ? code : 503,
    )
  );
}
export async function GET(req: Request) {
  try {
    await authorize(req, "meterOverview", 120, true);
    const zone = (await policy(prisma)).zone;
    const w = await windowAt(prisma, zone);
    const [t, book, models, top, recent, audit, plans, shadow, decisions, [sales]] = await Promise.all([
      totals(prisma, w),
      settings(),
      modelUsage(w.monthStart),
      prisma.$queryRaw`SELECT "userId",count(*)::int n,sum("estimatedUsd")::float8 cost,sum("creditCost") FILTER(WHERE status='SUCCESS')::int credits FROM "AiUsageEvent" WHERE "createdAt">=${w.monthStart} GROUP BY 1 ORDER BY cost DESC NULLS LAST LIMIT 10`,
      prisma.$queryRaw`SELECT "createdAt",feature,"userId",coalesce(sku,"planName") plan,provider,model,status,"httpStatus","providerStatus",input,cached,output,"write30","write12","reasoningTokens","estimatedUsd"::float8 cost,CASE WHEN status='FAILED' THEN 0 ELSE "creditCost" END credits FROM "AiUsageEvent" ORDER BY "createdAt" DESC LIMIT 60`,
      prisma.$queryRaw`SELECT revision,actor,reason,config,"createdAt" FROM "AiCostPolicy" ORDER BY revision DESC LIMIT 12`,
      prisma.$queryRaw`SELECT coalesce(sku,"planName") plan,count(*)::int n,
        count(*) FILTER(WHERE "estimatedUsd" IS NULL)::int unknown,sum("estimatedUsd")::float8 cost
        FROM "AiUsageEvent" WHERE "createdAt">=${w.monthStart} GROUP BY 1 ORDER BY cost DESC NULLS LAST`,
      prisma.$queryRaw`WITH metrics AS (
        SELECT report->>'feature' feature,(report->>'actualLegacyCostUsd')::numeric actual,
        (report->>'estimatedRouterCostUsd')::numeric estimate FROM "AiRouterShadow"
        WHERE "recordedAt">=${w.monthStart} AND report->>'status'='SUCCESS'
      ) SELECT feature,count(*)::int n, count(estimate) FILTER(WHERE actual IS NOT NULL)::int comparable,
        sum(actual) FILTER(WHERE estimate IS NOT NULL)::float8 cost,
        sum(estimate) FILTER(WHERE actual IS NOT NULL)::float8 estimate,
        sum(actual-estimate)::float8 savings,
        round(100*sum(actual-estimate)/nullif(sum(actual) FILTER(WHERE estimate IS NOT NULL),0),2)::float8 percent
        FROM metrics GROUP BY 1 ORDER BY n DESC`,
      prisma.$queryRaw`SELECT report FROM "AiRouterShadow" ORDER BY "recordedAt" DESC LIMIT 60`,
      prisma.$queryRaw<
        { revenue: number }[]
      >`SELECT coalesce(sum(greatest(0,o.total-coalesce(a.refunded,0))/nullif(o."durationDays",0)),0)::float8 revenue
 FROM "CheckoutOrder" o JOIN "Subscription" s ON s.id=o."subscriptionId" JOIN "CheckoutAttempt" a ON a.id=o."fulfilledBy"
 WHERE o."fulfilledAt" IS NOT NULL AND upper(o.currency)='USD' AND s.status='ACTIVE' AND s."startedAt"<=now() AND s."expiresAt">now() AND coalesce(a.dispute,'')='' `,
    ]);
    const elapsed = Math.max(
      1,
      Math.round((+w.dayStart - +w.monthStart) / 86400000) + 1,
    );
    const projected = (t.month * w.days) / elapsed,
      revenue = sales.revenue * w.days;
    const alerts: string[] = [];
    const balance = (name: string, cap: number | null, spent: number) => {
      if (cap === null) return null;
      const level = budgetThreshold(cap,spent,book.config.thresholds);
      if(level) alerts.push(name + " budget at or above " + level + "%");
      return Math.max(0, cap - spent);
    };
    const day = balance("Daily", book.config.dayUsd, t.today + t.heldDay);
    const month = balance(
      "Monthly",
      book.config.monthUsd,
      t.month + t.heldMonth,
    );
    if(book.config.paused || process.env.AI_KILL_SWITCH==="1") alerts.push("Paid AI paused");
    for (const [feature,caps] of Object.entries(book.config.featureBudgets ?? {})) {
      if(!caps) continue;
      const f=await totals(prisma,w,undefined,feature);
      balance(feature+" daily",caps.dayUsd,f.today+f.heldDay);
      balance(feature+" monthly",caps.monthUsd,f.month+f.heldMonth);
    }
    if(book.config.userDayUsd!=null || book.config.userMonthUsd!=null){
      const [max]=await prisma.$queryRaw<{today:number;month:number}[]>`
        SELECT max(today)::float8 today,max("month")::float8 AS "month" FROM (
          SELECT sum(coalesce("estimatedUsd","holdUsd",0)) FILTER (WHERE "createdAt">=${w.dayStart}) today,
            sum(coalesce("estimatedUsd","holdUsd",0)) AS "month" FROM "AiUsageEvent"
          WHERE "createdAt">=${w.monthStart} GROUP BY "userId") users`;
      balance("Highest per-user daily",book.config.userDayUsd??null,max.today??0);
      balance("Highest per-user monthly",book.config.userMonthUsd??null,max.month??0);
    }
    if (t.unknown)
      alerts.push(
        t.unknown + " requests with unreported usage or missing prices",
      );
    if (book.config.monthUsd !== null && projected > book.config.monthUsd)
      alerts.push("Projected spend exceeds the monthly cap");
    return reply({
      zone,
      routing: { flags: flags(), models: activeModels(), policyVersion: book.config.routerPolicy ?? policyVersion, pricingVersion },
      t,
      book,
      models,
      top,
      recent,
      audit, plans,shadow,decisions,
      projected,
      revenue,
      margin: t.unknown ? null : margin(revenue, projected),
      alerts,
      day,
      month,
    });
  } catch (e) {
    return fail(e);
  }
}
const change = z.strictObject({
  base: z.number().int().positive(),
  config: costConfig,
  reason: z.string().trim().min(4).max(240),
  confirm: z.literal(true),
});
export async function POST(req: Request) {
  try {
    const actor = await authorize(req, "meterEdit", 15, true);
    if (
      !req.headers.get("content-type")?.includes("application/json") ||
      Number(req.headers.get("content-length")) > 32000
    )
      return reply({}, 400);
    const raw=await req.text();
    if(Buffer.byteLength(raw)>32000)return reply({},413);
    const parsed = change.safeParse(await Promise.resolve().then(()=>JSON.parse(raw)).catch(()=>null));
    if (!parsed.success)
      return reply({ error: "Invalid limits or weights" }, 400);
    const { base, config, reason } = parsed.data;
    return await prisma.$transaction(async (tx) => {
      await budgetLock(tx);
      const previous = await settings(tx);
      if (previous.revision !== base)
        return reply(
          { error: "Reload the latest settings before saving." },
          409,
        );
      if (JSON.stringify(previous.config) === JSON.stringify(config))
        return reply({ error: "No changes." }, 400);
      const [v] = await tx.$queryRaw<
        { revision: number }[]
      >`INSERT INTO "AiCostPolicy"(actor,reason,config,proposal) VALUES (${actor},${reason},${JSON.stringify(config)}::jsonb,${JSON.stringify(previous.proposal)}::jsonb) RETURNING revision`;
      return reply(v);
    });
  } catch (e) {
    return fail(e);
  }
}
