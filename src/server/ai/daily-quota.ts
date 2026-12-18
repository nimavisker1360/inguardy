import {
  action,
  admit,
  Blocked,
  budgetLock,
  closeExpired,
  newEventId,
  priceBook,
  settings,
  settle,
  type Meter,
} from "./meter";
import { spent, rollingReset } from "./credits";
import { defaults, type Language } from "./classifier";
import { canUse } from "./router";
import { chatText } from "./journal-language";
import { costHold, creditPrice, sol, type Action } from "@/lib/ai-cost";
import {
  entitlement,
  personalSandbox,
} from "@/server/payments/whop-sandbox/personal";
import { registry } from "@/server/payments/whop-sandbox/store";
import { getUserEntitlements, latest } from "@/server/entitlements";
import { toolMap, allowed } from "@/lib/entitlements";
import { aiRules, featureUsage } from "./feature-rules";
import { whopEnabled } from "@/lib/billing";
import type { Usage } from "@/lib/display-time";
import type { Prisma } from "@prisma/client";
import type { AiUsage } from "./openai-client";
import { NextResponse } from "next/server";
import {
  AI_RESET_TIME_ZONE,
  isYearlyPlan,
  MIN_YEARLY_PLAN_DAYS,
  MONTHLY_AI_DAILY_LIMIT,
  TRIAL_AI_LIMIT,
  YEARLY_AI_DAILY_LIMIT,
} from "@/lib/ai-daily-limit";
import prisma from "@/lib/prisma";
import { getActiveSubscription } from "@/lib/active-subscription";
import {
  activeSubscriptionWhere,
  getAdminEmails,
} from "@/lib/subscription-policy";

export type AiRequestOwner = {
  userId: string;
  feature?: string;
  meter?: Meter;
  scheduled?: boolean;
  language?: Language;
};

type ExhaustedQuota = Usage;

export class AiQuotaError extends Error {
  constructor(
    readonly language: Language,
    readonly quota: ExhaustedQuota | null,
    cause?: unknown,
  ) {
    super(quota ? "AI quota exhausted" : "Could not check AI quota", { cause });
    this.name = "AiQuotaError";
  }
}

async function claimTrialRequest(tx: Tx, subscriptionId: string, now: Date) {
  // Honor requests the previous app version records between migration and activation.
  return tx.$executeRaw`
    UPDATE "Subscription" AS subscription
    SET "aiTrialUsedAt" = ${now}::timestamptz AT TIME ZONE 'UTC'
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
      payment: {
        select: {
          planId: true,
          plan: { select: { slug: true, durationDays: true } },
        },
      },
    },
  });

  return subscriptions.some(
    ({ planId, status, startedAt, expiresAt, payment }) => {
      if (
        status === "TRIAL" ||
        !payment ||
        payment.planId !== planId ||
        !isYearlyPlan(payment.plan)
      )
        return false;
      const termDays = Math.round(
        (expiresAt.getTime() - startedAt.getTime()) / 86_400_000,
      );
      return termDays >= MIN_YEARLY_PLAN_DAYS;
    },
  );
}

async function claimDailyRequest(
  tx: Tx,
  userId: string,
  limit: number,
  day: Date,
  amount: number,
) {
  return tx.$executeRaw`
 INSERT INTO "AiDailyUsage" ("userId","day","used") VALUES (${userId},${day}::date,${amount}::int)
 ON CONFLICT ("userId") DO UPDATE SET "day"=EXCLUDED.day,used=CASE WHEN "AiDailyUsage".day=EXCLUDED.day THEN "AiDailyUsage".used+EXCLUDED.used ELSE EXCLUDED.used END
 WHERE "AiDailyUsage".day<EXCLUDED.day OR ("AiDailyUsage".day=EXCLUDED.day AND "AiDailyUsage".used<=${limit}-EXCLUDED.used)`;
}
type Tx = Prisma.TransactionClient;
export const defaultPolicy = {
  mode: "fixed",
  zone: AI_RESET_TIME_ZONE,
  revision: 0,
};
export async function policy(tx: Tx) {
  return (
    (await tx.aiQuotaPolicy.findFirst({ orderBy: { revision: "desc" } })) ??
    defaultPolicy
  );
}
export async function windowAt(tx: Tx, zone: string, offset = 0) {
  const [w] = await tx.$queryRaw<
    {
      now: Date;
      dayStart: Date;
      tomorrow: Date;
      monthStart: Date;
      nextMonth: Date;
      days: number;
      ledgerDay: Date;
    }[]
  >`
 WITH t AS (SELECT date_trunc('milliseconds',statement_timestamp()+${offset}::double precision * interval '1 millisecond') AS n),
 d AS (SELECT n, n AT TIME ZONE ${zone} AS local FROM t)
 SELECT n AS now, local::date::timestamp AT TIME ZONE ${zone} AS "dayStart",
 (local::date+1)::timestamp AT TIME ZONE ${zone} AS tomorrow,
 date_trunc('month',local) AT TIME ZONE ${zone} AS "monthStart",
 (date_trunc('month',local)+interval '1 month') AT TIME ZONE ${zone} AS "nextMonth",
 (date_trunc('month',local)+interval '1 month')::date-date_trunc('month',local)::date AS days,
 (n AT TIME ZONE ${AI_RESET_TIME_ZONE})::date AS "ledgerDay" FROM d`;
  return w;
}

async function inspect(
  userId: string,
  feature?: string,
  previewSlug?: string,
  meter?: Meter,
) {
  const sandbox = entitlement(userId);
  if (meter?.sandboxOwner !== undefined && meter.sandboxOwner !== (sandbox?.owner ?? null))
    throw new Blocked("scope-changed");
  const subscription = await getActiveSubscription(userId);
  const access = await getUserEntitlements(userId, subscription);
  if ((sandbox?.owner ?? null) !== personalSandbox(userId) || access.scope !== (sandbox ? "sandbox" : "production"))
    throw new Blocked("scope-changed");
  const sku =
    !subscription && !feature && previewSlug
      ? (await latest(access.scope)).policy[previewSlug]
      : undefined;
  const rights = sku ?? access.rights;
  const grant = rights.credits;
  const rules = subscription?.plan.aiAnalysis ? aiRules.parse(subscription.plan.aiRules) : {};
  const disabledActions = Object.entries(rules).filter(([, rule]) => !rule?.enabled).map(([name]) => name);
  const entitlementEnabled =
    allowed(rights, "credits") &&
    (!feature ||
      (Object.hasOwn(toolMap, feature) &&
        (meter?.tasks?.length ? meter.tasks : [defaults[feature as Action]]).every(task =>
          canUse(rights, {feature: feature as Action, task, level: 1, images: meter?.images ?? 0}, disabledActions))));
  if (feature && !entitlementEnabled) throw new Blocked("subscription");
  const overrideBase =
    !access.legacy && (subscription || sku)
      ? (grant.limit ?? (grant.mode === "unlimited" ? 1 : 0))
      : undefined;
  if (sandbox) {
    const db = registry()!,
      owner = sandbox.owner;
    const plan = subscription?.plan;
    const policyNow = await policy(prisma);
    const zones = new Set([
      policyNow.zone,
      ...Object.values(rules).flatMap((r) => (r ? [r.zone] : [])),
    ]);
    const offset = db.clock(owner, 0);
    const windows = new Map(
      await Promise.all(
        Array.from(
          zones,
          async (zone) => [zone, await windowAt(prisma, zone, offset)] as const,
        ),
      ),
    );
    return db.atomic(() => {
      db.recoverMock(owner);
      const now = db.clock(owner);
      if (
        personalSandbox(userId) !== owner ||
        db.current(owner, now)?.launch !== sandbox.term?.launch ||
        db.clock(owner, 0) !== offset
      )
        throw Error("Sandbox changed");
      function read(
        name?: string,
        rule?: NonNullable<(typeof rules)[keyof typeof rules]>,
      ): Usage {
        const zone = rule?.zone ?? policyNow.zone,
          w = windows.get(zone)!;
        const rolling = (rule?.mode ?? policyNow.mode) === "rolling";
        const daily = db.usage(
          owner,
          rolling ? now - 86400000 : +w.dayStart,
          now,
          name,
        );
        const monthly = db.usage(owner, +w.monthStart, now, name);
        const base =
          !entitlementEnabled || !plan?.aiAnalysis
            ? 0
            : overrideBase !== undefined
              ? overrideBase
              : isYearlyPlan(plan)
                ? YEARLY_AI_DAILY_LIMIT
                : MONTHLY_AI_DAILY_LIMIT;
        const month = rule
          ? !!rule.monthly &&
            (!rule.daily ||
              rule.monthly - monthly.used <= rule.daily - daily.used)
          : policyNow.mode === "monthly";
        const unlimited = rule
          ? rule.enabled && rule.unlimited
          : !!(
              entitlementEnabled &&
              plan?.aiAnalysis &&
              (grant.mode === "unlimited" || plan.aiUnlimited)
            );
        const limit = rule
          ? rule.enabled
            ? ((month ? rule.monthly : rule.daily) ?? 0)
            : 0
          : month
            ? base * w.days
            : base;
        const used = month ? monthly.used : daily.used;
        const reset = month
          ? w.nextMonth
          : rolling
            ? daily.first
              ? new Date(daily.first + 86400000)
              : null
            : w.tomorrow;
        return {
          simulated: true,
          used,
          usedToday: daily.used,
          usedThisMonth: monthly.used,
          limit,
          timezone: zone,
          period: month ? "monthly" : rolling ? "rolling" : "day",
          planName: plan?.name ?? "Sandbox",
          remaining: Math.max(0, limit - used),
          isUnlimited: unlimited,
          serverTime: new Date(now).toISOString(),
          resetAt: !unlimited && limit && reset ? reset.toISOString() : null,
          dailyLimit: rule ? rule.daily : month ? null : base,
          monthlyLimit: rule?.monthly,
          canUpgrade: !!base && !unlimited,
        };
      }
      let allowance = read();
      const overrides: Record<string, Usage> = {};
      for (const [name, rule] of Object.entries(rules))
        if (rule) overrides[name] = read(name, rule);
      if (!feature) Object.assign(allowance, { features: overrides, disabledActions });
      else if (overrides[feature]) allowance = overrides[feature];
      if (
        feature &&
        entitlementEnabled &&
        plan?.aiAnalysis &&
        (allowance.isUnlimited || allowance.remaining)
      ) {
        try {
          const id = db.reserveMock(
            owner,
            feature,
            now,
            meter?.key ?? newEventId(),
            meter?.temporary,
          );
          return { allowance, id: "sandbox." + id };
        } catch (error) {
          // Propagate out of atomic() so the provisional debit rolls back.
          if (
            error instanceof Error &&
            error.message === "UNIQUE constraint failed: mock_ai_action.owner, mock_ai_action.op"
          ) throw new Blocked("duplicate");
          throw error;
        }
      }
      return { allowance, id: null };
    });
  }
  // A display-only quote cannot enter the credit reservation branch.
  const simulated =
    !subscription && !feature && previewSlug
      ? await prisma.plan.findFirst({
          where: {
            slug: previewSlug,
            isTrial: false,
            isFree: false,
            tier: { not: null },
          },
        })
      : null;
  const plan = subscription?.plan ?? simulated;
  let enabled = !!plan?.aiAnalysis;
  if (!enabled && !plan) {
    const owner = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, email: true },
    });
    enabled =
      !!owner &&
      (owner.role === "ADMIN" ||
        getAdminEmails().includes(owner.email.trim().toLowerCase()));
  }
  const trial = !!plan?.isTrial;
  enabled = enabled && entitlementEnabled;
  const isUnlimited =
    enabled && !trial && (!!plan?.aiUnlimited || grant.mode === "unlimited");
  const yearly =
    enabled &&
    !trial &&
    !!(subscription || simulated) &&
    (plan?.tier ? isYearlyPlan(plan) : await hasPaidYearlySubscription(userId));
  const base = !enabled
    ? 0
    : overrideBase !== undefined
      ? overrideBase
      : trial
        ? TRIAL_AI_LIMIT
        : yearly
          ? YEARLY_AI_DAILY_LIMIT
          : MONTHLY_AI_DAILY_LIMIT;
  const planName = plan?.name ?? (enabled ? "Admin" : "No subscription");
  const canUpgrade =
    !feature &&
    !isUnlimited &&
    (
      await prisma.plan.findMany({
        where: {
          tier: whopEnabled() ? { not: null } : null,
          isActive: true,
          aiAnalysis: true,
          isTrial: false,
          isFree: false,
          priceUSDT: { gt: plan?.priceUSDT ?? 0 },
        },
        select: { aiUnlimited: true, slug: true, durationDays: true },
      })
    ).some(
      (p) =>
        p.aiUnlimited ||
        (isYearlyPlan(p) ? YEARLY_AI_DAILY_LIMIT : MONTHLY_AI_DAILY_LIMIT) >
          base,
    );
  return prisma.$transaction(
    async (tx) => {
      // Serialize each account across workers. A policy edit takes the corresponding exclusive lock.
      if (feature) {
        await budgetLock(tx);
        await closeExpired(tx);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1904756231)`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(1904756231,hashtext(${userId}))`;
      }
      const p = await policy(tx);
      const w = await windowAt(tx, p.zone);
      const current = await settings(tx);
      const book = await priceBook(tx, access.sku, subscription?.id, current);
      const model = meter?.model ?? (process.env.OPENAI_MODEL?.trim() || sol);
      const weight = trial || !feature ? 1 : creditPrice(book.config, feature as Action, model,meter?.band);
      const approved=action()?.approvedCredits;
      if(feature && approved!=null && weight>approved) throw new Blocked("price-changed");
      if (meter?.quotedCredits != null && meter.quotedCredits !== weight)
        throw new Blocked("price-changed");
      const period: Usage["period"] = trial
        ? "trial"
        : p.mode === "monthly"
          ? "monthly"
          : p.mode === "rolling"
            ? "rolling"
            : "day";
      const limit = period === "monthly" ? base * w.days : base;
      const ledger = await tx.aiDailyUsage.findUnique({ where: { userId } });
      const legacy = ledger && +ledger.day === +w.ledgerDay ? ledger.used : 0;
      const count = (from: Date) => spent(tx, userId, from);
      const usedToday = Math.max(
        p.zone === AI_RESET_TIME_ZONE ? legacy : 0,
        await count(w.dayStart),
      );
      const usedThisMonth = Math.max(usedToday, await count(w.monthStart));
      let used = usedToday,
        reset: Date | null = w.tomorrow;
      if (period === "trial" && subscription) {
        const [row] = await tx.$queryRaw<{ available: boolean }[]>`
 SELECT s.status='TRIAL' AND s."aiTrialUsedAt" IS NULL AND NOT EXISTS(
 SELECT 1 FROM "AiDailyUsage" u WHERE u."userId"=s."userId" AND u.used>0
 AND u.day BETWEEN (s."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${AI_RESET_TIME_ZONE})::date
 AND (s."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE ${AI_RESET_TIME_ZONE})::date
 ) AS available FROM "Subscription" s WHERE s.id=${subscription.id} AND s."userId"=${userId}`;
        used = row?.available ? 0 : TRIAL_AI_LIMIT;
        reset = null;
      } else if (period === "monthly") {
        used = usedThisMonth;
        reset = w.nextMonth;
      } else if (period === "rolling") {
        const from = new Date(+w.now - 86400000);
        used = await count(from);
        reset = await rollingReset(tx, userId, from, used, limit);
      }
      let allowance: Usage = {
        used,
        timezone: p.zone,
        period,
        planName,
        limit,
        dailyLimit: period === "day" || period === "rolling" ? base : null,
        usedToday,
        usedThisMonth,
        isUnlimited,
        remaining: Math.max(0, limit - used),
        resetAt: !isUnlimited && limit && reset ? reset.toISOString() : null,
        serverTime: w.now.toISOString(),
        canUpgrade,
      };
      const overrides: Record<string, Usage> = {};
      if (plan && enabled && !trial) {
        for (const [name, rule] of Object.entries(
          rules,
        )) {
          if (rule && (!feature || feature === name))
            overrides[name] = await featureUsage(
              tx,
              userId,
              name,
              rule,
              allowance,
            );
        }
      }
      if (!feature) Object.assign(allowance, { features: overrides, disabledActions });
      else if (overrides[feature]) allowance = overrides[feature];
      allowance.weights = trial ? undefined : book.config.weights;
      allowance.matrix = trial ? undefined : book.config.matrix;
      allowance.modelWeights = trial ? undefined : book.config.modelWeights;
      if (simulated)
        return { allowance: { ...allowance, simulated: true }, id: null };
      if (
        !enabled ||
        !feature ||
        !weight ||
        (!allowance.isUnlimited && allowance.remaining < weight)
      )
        return { allowance, id: null };
      if (trial && subscription) {
        if (!(await claimTrialRequest(tx, subscription.id, w.now)))
          return { allowance, id: null };
      } else {
        // Keep the original Tehran ledger compatible with older workers and rollback.
        if (
          !(await claimDailyRequest(
            tx,
            userId,
            !overrides[feature] &&
              period === "day" &&
              p.zone === AI_RESET_TIME_ZONE &&
              !isUnlimited
              ? limit
              : 2147483647,
            w.ledgerDay,
            weight,
          ))
        )
          return { allowance, id: null };
      }
      if (personalSandbox(userId)) throw new Blocked("scope-changed");
      const op = meter ?? {
        model,
        key: newEventId(),
        hold: costHold(model, 0, 8192),
        input:4096, output:8192, images:0,
        temporary: false,
      };
      await admit(tx, w, current.config, op, userId, feature);
      const id = newEventId();
      await tx.$executeRaw`INSERT INTO "AiUsageEvent"(id,"userId","createdAt","planName",feature,status,sku,"creditCost","operationKey","policyRevision","holdUsd",model,"ledgerDay","trialId")
      VALUES (${id},${userId},${w.now},${planName},${feature},'PENDING',${access.sku},${weight}::int,${op.key},${book.revision}::int,${op.hold}::numeric,${op.model},${w.ledgerDay}::date,${trial ? (subscription?.id ?? null) : null})`;
      return { allowance, id };
    },
    { timeout: 10000 },
  );
}
export async function readAiAllowance(userId: string, previewSlug?: string) {
  return (await inspect(userId, undefined, previewSlug)).allowance;
}
export async function claimAiRequest({
  userId,
  language = "en",
  feature = "Other",
  meter,
  scheduled,
}: AiRequestOwner) {
  try {
    if (scheduled) throw new Blocked("scheduled");
    const { id, allowance } = await inspect(userId, feature, undefined, meter);
    if (id) return id;
    throw new AiQuotaError(language, allowance);
  } catch (error) {
    if (error instanceof Blocked) {
      const ctx = action();
      if (ctx) ctx.blocked = error.message;
    }
    if (error instanceof AiQuotaError) throw error;
    throw new AiQuotaError(language, null, error);
  }
}
export async function finishAiRequest(
  id: string,
  success: boolean,
  usage?: AiUsage,
) {
  if (usage && !id.startsWith("sandbox."))
    await prisma.aiUsageEvent.updateMany({
      where: { id, status: "PENDING" },
      data: {
        input: usage.input,
        output: usage.output,
        cached: usage.cached,
        model: usage.model,
        estimatedUsd: usage.estimatedUsd,
      },
    });
  await settle(prisma, id, success);
}
export function aiQuotaResponse(error: unknown) {
  if (!(error instanceof AiQuotaError)) return null;

  const { quota, language } = error;
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (error.cause instanceof Blocked && error.cause.message === "duplicate")
    return Response.json(
      {
        code: "duplicate",
        error: chatText(language, "duplicate"),
      },
      { status: 409, headers },
    );
  let en = "AI usage could not be checked. Please try again.";
  let fa = "بررسی سهمیه هوش مصنوعی ممکن نشد. دوباره تلاش کنید.";
  let details: { code: string; limit?: number; resetsAt?: string } = {
    code: "AI_QUOTA_UNAVAILABLE",
  };

  if (quota && quota.period !== "trial") {
    en = "Insufficient AI credits for this request. Check your AI usage for the next reset.";
    fa = "اعتبار هوش مصنوعی برای این درخواست کافی نیست. زمان تمدید را در بخش مصرف ببینید.";
    if (quota.resetAt)
      headers.set(
        "Retry-After",
        String(
          Math.max(
            1,
            Math.ceil(
              (Date.parse(quota.resetAt) - Date.parse(quota.serverTime)) / 1000,
            ),
          ),
        ),
      );
    details = {
      code: "AI_DAILY_LIMIT_REACHED",
      limit: quota.limit,
      resetsAt: quota.resetAt ?? undefined,
    };
  } else if (quota?.period === "trial") {
    en =
      "You've used the AI request included in your trial. Choose a paid plan to continue using AI.";
    fa =
      "تنها درخواست هوش مصنوعی دوره آزمایشی را استفاده کرده‌اید. برای ادامه استفاده، اشتراک Pro را فعال کنید.";
    details = { code: "AI_TRIAL_LIMIT_REACHED", limit: TRIAL_AI_LIMIT };
  }

  const message = language === "fa" ? fa : language === "en" ? en :
    chatText(language, !quota ? "unavailable" : quota.period === "trial" ? "trial" : "limit");
  return NextResponse.json(
    {
      ok: false,
      success: false,
      error: message,
      message,
      messageFa: fa,
      ...details,
    },
    { status: quota ? 429 : 503, headers },
  );
}
