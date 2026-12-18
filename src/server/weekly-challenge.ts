import { randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import { day } from "@/lib/billing";

export function weekStart(now: Date) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  return start;
}

export function linkedAccounts(userId: string) {
  return prisma.tradingAccount.findMany({
    where: {
      userId,
      ingestionMode: "DIRECT_MT5",
      directConnection: {
        is: {
          userId,
          platform: "MT5",
          enabled: true,
          status: "ACTIVE",
          lastSyncAt: { not: null },
        },
      },
    },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
}

export async function joinWeek(userId: string, accountId: string, week: Date) {
  if (!(await linkedAccounts(userId)).some((a) => a.id === accountId))
    return false;
  const entry = {
    accountId,
    week,
    alias: randomBytes(6).toString("hex").toUpperCase(),
  };
  await prisma.verifiedChallengeEntry.upsert({
    where: { userId },
    create: { ...entry, userId },
    update: entry,
  });
  return true;
}

type Standing = { alias: string; score: number; place: number; mine: boolean };

export async function standings(userId: string, start: Date, now: Date) {
  const end = new Date(Math.min(+now, +start + 7 * day));
  // One UTC journal day per participant. Neither trade size nor number of deals affects rank.
  return prisma.$queryRaw<Standing[]>`
    WITH scores AS (
      SELECT e.alias, e."userId" = ${userId} AS mine, count(DISTINCT j.date::date)::int AS score
      FROM "VerifiedChallengeEntry" e
      JOIN "TradingAccount" a ON a.id = e."accountId" AND a."userId" = e."userId" AND a."ingestionMode" = 'DIRECT_MT5'
      JOIN "Mt5DirectConnection" c ON c."accountId" = a.id AND c."userId" = e."userId"
        AND c.enabled AND c.status = 'ACTIVE' AND c.platform = 'MT5' AND c."lastSyncAt" IS NOT NULL
      LEFT JOIN "DailyJournal" j ON j."userId" = e."userId" AND j.status = 'COMPLETED'
        AND j."completedAt" IS NOT NULL AND j.date >= (${start}::timestamptz AT TIME ZONE 'UTC') AND j.date < (${end}::timestamptz AT TIME ZONE 'UTC')
        AND EXISTS (
          SELECT 1 FROM "Mt5BrokerDeal" d
          WHERE d."connectionId" = c.id AND d."accountId" = a.id AND d."dealType" IN (0,1)
            AND d."entryType" IN (1,2,3) AND d."executedAt" >= j.date::date
            AND d."executedAt" < j.date::date + 1 AND d."executedAt" < (${end}::timestamptz AT TIME ZONE 'UTC')
        )
      WHERE e.week = (${start}::timestamptz AT TIME ZONE 'UTC')::date AND EXISTS (
        SELECT 1 FROM "Subscription" s JOIN "Plan" p ON p.id = s."planId"
        JOIN "User" u ON u.id = s."userId"
        WHERE s."userId" = e."userId" AND s.status IN ('ACTIVE','MANUAL')
          AND s."startedAt" <= (${now}::timestamptz AT TIME ZONE 'UTC') AND s."expiresAt" > (${now}::timestamptz AT TIME ZONE 'UTC')
          AND p.tier IN ('COACH','FULL_PATH') AND NOT p."isTrial" AND NOT p."isFree"
          AND u."loginDeletedAt" IS NULL
      ) GROUP BY e.alias, e."userId"
    ), board AS (
      SELECT *, rank() OVER (ORDER BY score DESC)::int AS place,
        row_number() OVER (ORDER BY score DESC,alias) AS position FROM scores
    )
    SELECT alias, score, mine, place FROM board WHERE position <= 50 OR mine ORDER BY position
  `;
}
