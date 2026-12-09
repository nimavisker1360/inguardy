import { NextResponse } from "next/server";
import {
  AI_RESET_TIME_ZONE,
  aiDailyLimitLabel,
  isYearlyPlan,
  MIN_YEARLY_PLAN_DAYS,
  MONTHLY_AI_DAILY_LIMIT,
  TRIAL_AI_LIMIT,
  YEARLY_AI_DAILY_LIMIT,
} from "@/lib/ai-daily-limit";
import prisma from "@/lib/prisma";
import { getActiveSubscription } from "@/lib/subscription";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";

export type AiRequestOwner = {
  userId: string;
  language?: "en" | "fa";
};

type ExhaustedQuota = { period: "trial" } | { period: "day"; limit: number; resetsAt: Date };

export class AiQuotaError extends Error {
  constructor(
    readonly language: "en" | "fa",
    readonly quota: ExhaustedQuota | null,
    cause?: unknown
  ) {
    super(quota ? "AI quota exhausted" : "Could not check AI quota", { cause });
    this.name = "AiQuotaError";
  }
}

async function claimTrialRequest(subscriptionId: string) {
  // Honor requests the previous app version records between migration and activation.
  return prisma.$executeRaw`
    UPDATE "Subscription" AS subscription
    SET "aiTrialUsedAt" = statement_timestamp() AT TIME ZONE 'UTC'
    WHERE subscription.id = ${subscriptionId}
      AND subscription.status = 'TRIAL'
      AND subscription."expiresAt" > (statement_timestamp() AT TIME ZONE 'UTC')
      AND subscription."aiTrialUsedAt" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "AiDailyUsage" AS usage
        WHERE usage."userId" = subscription."userId"
          AND usage.used > 0
          AND usage.day BETWEEN
            (subscription."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${AI_RESET_TIME_ZONE})::date
            AND (subscription."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE ${AI_RESET_TIME_ZONE})::date
      )
  `;
}

async function hasPaidYearlySubscription(userId: string) {
  // A monthly renewal scheduled after a paid year can sort ahead of that year's subscription.
  const subscriptions = await prisma.subscription.findMany({
    where: {
      userId,
      ...activeSubscriptionWhere(),
      payment: { is: { userId, status: "CONFIRMED", amount: { gt: 0 } } },
    },
    select: {
      planId: true,
      status: true,
      startedAt: true,
      expiresAt: true,
      payment: { select: { planId: true, plan: { select: { slug: true, durationDays: true } } } },
    },
  });

  return subscriptions.some(({ planId, status, startedAt, expiresAt, payment }) => {
    if (status === "TRIAL" || !payment || payment.planId !== planId || !isYearlyPlan(payment.plan)) return false;
    const termDays = Math.round((expiresAt.getTime() - startedAt.getTime()) / 86_400_000);
    return termDays >= MIN_YEARLY_PLAN_DAYS;
  });
}

async function claimDailyRequest(userId: string, limit: number) {
  // A single conditional write enforces the limit across routes and app processes.
  const [usage] = await prisma.$queryRaw<{ claimed: boolean; resetsAt: Date }[]>`
      WITH today AS (
        SELECT (statement_timestamp() AT TIME ZONE ${AI_RESET_TIME_ZONE})::date AS day
      ), claim AS (
        INSERT INTO "AiDailyUsage" ("userId", "day", "used")
        SELECT ${userId}, day, 1 FROM today WHERE TRUE
        ON CONFLICT ("userId") DO UPDATE
        SET "day" = EXCLUDED."day",
            "used" = CASE WHEN "AiDailyUsage"."day" = EXCLUDED."day"
                         THEN "AiDailyUsage"."used" + 1 ELSE 1 END
        WHERE "AiDailyUsage"."day" < EXCLUDED."day"
           OR ("AiDailyUsage"."day" = EXCLUDED."day" AND "AiDailyUsage"."used" < ${limit})
        RETURNING 1
      )
      SELECT EXISTS (SELECT FROM claim) AS claimed,
             (day + 1)::timestamp AT TIME ZONE ${AI_RESET_TIME_ZONE} AS "resetsAt"
      FROM today
    `;
  return usage;
}

export async function claimAiRequest({ userId, language = "en" }: AiRequestOwner) {
  let quota: ExhaustedQuota;
  try {
    const subscription = await getActiveSubscription(userId);
    if (subscription?.plan.isTrial) {
      if (await claimTrialRequest(subscription.id)) return;
      quota = { period: "trial" };
    } else {
      const limit = subscription && await hasPaidYearlySubscription(userId)
        ? YEARLY_AI_DAILY_LIMIT
        : MONTHLY_AI_DAILY_LIMIT;
      const usage = await claimDailyRequest(userId, limit);
      if (usage.claimed) return;
      quota = { period: "day", limit, resetsAt: usage.resetsAt };
    }
  } catch (error) {
    throw new AiQuotaError(language, null, error);
  }
  throw new AiQuotaError(language, quota);
}

export function aiQuotaResponse(error: unknown) {
  if (!(error instanceof AiQuotaError)) return null;

  const { quota, language } = error;
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  let en = "AI usage could not be checked. Please try again.";
  let fa = "بررسی سهمیه هوش مصنوعی ممکن نشد. دوباره تلاش کنید.";
  let details: { code: string; limit?: number; resetsAt?: string } = { code: "AI_QUOTA_UNAVAILABLE" };

  if (quota?.period === "day") {
    en = `You've reached your limit of ${aiDailyLimitLabel(quota.limit, "en")}. Try again after midnight Tehran time.`;
    fa = `به سقف ${aiDailyLimitLabel(quota.limit, "fa")} رسیده‌اید. بعد از نیمه‌شب به وقت تهران دوباره امتحان کنید.`;
    headers.set("Retry-After", String(Math.max(1, Math.ceil((quota.resetsAt.getTime() - Date.now()) / 1000))));
    details = { code: "AI_DAILY_LIMIT_REACHED", limit: quota.limit, resetsAt: quota.resetsAt.toISOString() };
  } else if (quota?.period === "trial") {
    en = "You've used the AI request included in your trial. Upgrade to Pro to continue using AI.";
    fa = "تنها درخواست هوش مصنوعی دوره آزمایشی را استفاده کرده‌اید. برای ادامه استفاده، اشتراک Pro را فعال کنید.";
    details = { code: "AI_TRIAL_LIMIT_REACHED", limit: TRIAL_AI_LIMIT };
  }

  const message = language === "fa" ? fa : en;
  return NextResponse.json(
    {
      ok: false,
      success: false,
      error: message,
      message,
      messageFa: fa,
      ...details,
    },
    { status: quota ? 429 : 503, headers }
  );
}
