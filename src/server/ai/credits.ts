import type { Prisma } from "@prisma/client";
export async function spent(
  tx: Prisma.TransactionClient,
  userId: string,
  from: Date,
  feature?: string,
) {
  const [r] = await tx.$queryRaw<
    { n: number }[]
  >`SELECT coalesce(sum("creditCost"),0)::int n FROM "AiUsageEvent" WHERE "userId"=${userId} AND "createdAt">=${from} AND status IN ('PENDING','SUCCESS') AND (${feature ?? null}::text IS NULL OR feature=${feature ?? null})`;
  return r.n;
}
export async function rollingReset(
  tx: Prisma.TransactionClient,
  userId: string,
  from: Date,
  used: number,
  limit: number,
  feature?: string,
) {
  const [row] = await tx.$queryRaw<{ at: Date }[]>`SELECT min(at) at FROM (
 SELECT "createdAt" at,sum("creditCost") OVER(ORDER BY "createdAt",id) units FROM "AiUsageEvent"
 WHERE "userId"=${userId} AND "createdAt">=${from} AND status IN ('PENDING','SUCCESS') AND "creditCost">0 AND (${feature ?? null}::text IS NULL OR feature=${feature ?? null})
 ) t WHERE units>${Math.max(0, used - limit)}`;
  return row?.at ? new Date(+row.at + 86400000) : null;
}
