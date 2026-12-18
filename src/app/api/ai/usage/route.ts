import { registry } from "@/server/payments/whop-sandbox/store";
import { getUserEntitlements } from "@/server/entitlements";
import { actionKeys } from "@/lib/ai-cost";
import { actionAccess } from "@/server/ai/action-access";
import { jobScope } from "@/server/ai-backtest/job-scope";
import { settings } from "@/server/ai/meter";
import { planLimits } from "@/server/market/policy";
import prisma from "@/lib/prisma";
import { requireUser, authErrorResponse } from "@/lib/server-auth";
import { readAiAllowance } from "@/server/ai/daily-quota";
import { entitlement } from "@/server/payments/whop-sandbox/personal";
export async function GET(request: Request) {
  try {
    const { id } = await requireUser();
    const test = entitlement(id);
    const [usage, limits, {rights}, {config}] = await Promise.all([
      readAiAllowance(id, test?.slug ?? undefined),
      planLimits(id),
      getUserEntitlements(id),
      settings(),
    ]);
    const access = actionAccess(usage, rights, config);
    Object.assign(usage, access);
    if (limits.ai !== undefined) {
      const where = {
        ...jobScope(id),
        kind: { in: ["compose", "explain", "extract"] },
        OR: [{ stage: null }, { stage: { not: "reused" } }],
        createdAt: { gte: new Date(Date.parse(usage.serverTime) - 86400000) },
      };
      const count = await prisma.aiBacktestJob.count({ where });
      const oldest = await prisma.aiBacktestJob.findFirst({
        where,
        select: { createdAt: true },
        orderBy: { createdAt: "asc" },
        skip: Math.max(0, count - limits.ai),
      });
      usage.backtest = {
        limit: limits.ai,
        remaining: Math.max(0, limits.ai - count),
        resetAt: oldest
          ? new Date(+oldest.createdAt + 86400001).toISOString()
          : null,
      };
    }
    if (new URL(request.url).searchParams.get("history") === "1") {
      const rates = actionKeys
        .filter(k => k !== "Other" && access.creditRanges[k])
        .map(k => ({ feature: k, credits: access.creditRanges[k].min }));
      const history = test
        ? (registry()?.mockHistory(test.owner) ?? []).map((item) => ({
            feature: item.feature,
            status: item.status,
            createdAt: new Date(item.at),
            credits: 1,
          }))
        : await prisma.$queryRaw`SELECT "createdAt",feature,status,CASE WHEN status='FAILED' THEN 0 ELSE "creditCost" END credits FROM "AiUsageEvent" WHERE "userId"=${id} ORDER BY "createdAt" DESC LIMIT 50`;
      return Response.json(
        { usage, rates, history },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return Response.json(test ? { ...usage, access: test.summary } : usage, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return authErrorResponse(e) ?? new Response(null, { status: 503 });
  }
}
