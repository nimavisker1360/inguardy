import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { jobLimits, getUserEntitlements } from "@/server/entitlements";
import { planLimits } from "@/server/market/policy";
import { readAiAllowance } from "@/server/ai/daily-quota";

// UTC millisecond precision is shared by Prisma's original column and the retry timestamp.
export async function runBalance(
  tx: Prisma.TransactionClient,
  user: string,
  cap: number,
) {
  const [r] = await tx.$queryRaw<{ used: number; next: Date | null }[]>`
 WITH recent AS (
 SELECT coalesce("runReservedAt","createdAt" AT TIME ZONE 'UTC') AS stamp
 FROM "AiBacktestJob" WHERE "userId"=${user} AND kind='run'
 AND coalesce("runReservedAt","createdAt" AT TIME ZONE 'UTC') > statement_timestamp()-interval '24 hours')
 SELECT count(*)::int AS used,(array_agg(stamp ORDER BY stamp))[greatest(1,count(*)::int-${cap}::bigint+1)::int]+interval '24 hours' AS next FROM recent`;
  const unlimited = cap === Number.MAX_SAFE_INTEGER;
  return {
    used: r.used,
    limit: unlimited ? null : cap,
    remaining: unlimited ? null : Math.max(0, cap - r.used),
    next: !cap || unlimited ? null : (r.next?.toISOString() ?? null),
  };
}
export async function overview(id: string) {
  const [capacity, limits, access, usage] = await Promise.all([
    jobLimits(id),
    planLimits(id),
    getUserEntitlements(id),
    readAiAllowance(id),
  ]);
  const balance = await runBalance(
    prisma,
    id,
    Math.min(capacity.runs, limits.runs ?? Infinity),
  );
  const mode = access.rights.backtest.mode;
  return {
    ...balance,
    mode,
    years: limits.years,
    advanced: mode === "advanced" && limits.advanced !== false,
    validation: mode !== "basic" && limits.advanced !== false,
    extract: usage.weights?.["AI Backtest"] ?? 1,
    explain: usage.weights?.["Backtest Report"] ?? 1,
  };
}
export type Overview = Awaited<ReturnType<typeof overview>>;
