ALTER TABLE "Subscription" ADD COLUMN "aiTrialUsedAt" TIMESTAMP(3);

UPDATE "Subscription" AS subscription
SET "aiTrialUsedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
FROM "Plan" AS plan, "AiDailyUsage" AS usage
WHERE subscription."planId" = plan.id
  AND plan."isTrial"
  AND subscription.status = 'TRIAL'
  AND subscription."userId" = usage."userId"
  AND usage.used > 0
  AND usage.day BETWEEN
    (subscription."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran')::date
    AND (subscription."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran')::date;
