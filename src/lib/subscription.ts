import { entitlement,personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { whopEnabled } from "@/lib/billing";
import {getUserEntitlements} from "@/server/entitlements"
import {allowed, type Key} from "@/lib/entitlements"
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { isAdminUser, requireUser } from "@/lib/server-auth";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";
import { getActiveSubscription } from "@/lib/active-subscription";

export { getActiveSubscription };

export type FeatureName =
  | "trades"
  | "screenshots"
  | "playbooks"
  | "checklists"
  | "aiAnalysis"
  | "advancedAnalytics"
  | "export";

const SUBSCRIPTION_REQUIRED_MESSAGE = "Your subscription is not active. Renew your plan to continue using the dashboard.";

export class SubscriptionAccessError extends Error {
  status: number;

  constructor(message: string, status = 403) {
    super(message);
    this.name = "SubscriptionAccessError";
    this.status = status;
  }
}

function getSubscriptionAccessMessageFa(message: string) {
  if (message === SUBSCRIPTION_REQUIRED_MESSAGE) {
    return "اشتراک شما فعال نیست. برای ادامهٔ استفاده از داشبورد، اشتراک خود را تمدید کنید.";
  }

  if (message === "Upgrade required to use this feature") {
    return "برای استفاده از این قابلیت باید پلن خود را ارتقا دهید.";
  }

  if (message === "AI analysis is not available on your current plan. View plans.") {
    return "تحلیل AI در پلن فعلی شما فعال نیست. برای دسترسی، پلن مناسب را انتخاب کنید.";
  }

  if (message === "Advanced analytics is not available on your current plan. View plans.") {
    return "تحلیل پیشرفته در پلن فعلی شما فعال نیست. برای دسترسی، پلن مناسب را انتخاب کنید.";
  }

  if (message === "Export is not available on your current plan. View plans.") {
    return "خروجی گرفتن در پلن فعلی شما فعال نیست. برای دسترسی، پلن مناسب را انتخاب کنید.";
  }

  const limitedFeatureMatch = message.match(
    /^You have reached your (.+) limit for the current plan\. View plans for unlimited access\.$/
  );

  if (limitedFeatureMatch) {
    const featureLabels: Record<string, string> = {
      trade: "معامله",
      screenshot: "اسکرین‌شات",
      playbook: "پلی‌بوک",
      checklist: "چک‌لیست",
    };
    const featureLabel = featureLabels[limitedFeatureMatch[1]] || limitedFeatureMatch[1];

    return `به سقف تعداد ${featureLabel} در پلن فعلی رسیده‌اید. برای دسترسی نامحدود، پلن مناسب را انتخاب کنید.`;
  }

  return message;
}

const ACTIVE_STATUSES = ["ACTIVE", "TRIAL", "MANUAL"];
const DEFAULT_TRIAL_DAYS = 10;

export type SubscriptionDashboardState = {
  planName: string;
  planSlug: string;
  status: string;
  daysRemaining: number;
  totalDays: number;
  percentRemaining: number;
  startedAt: string;
  expiresAt: string;
  isTrial: boolean;
  isPaid: boolean;
  isFree: boolean;
};

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function daysRemaining(expiresAt: Date, now = new Date()) {
  return Math.max(calendarDayNumber(expiresAt) - calendarDayNumber(now), 0);
}

function positiveInteger(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function calendarDayNumber(date: Date) {
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
}

function calendarDaysElapsedSince(startedAt: Date, now = new Date()) {
  return Math.max(calendarDayNumber(now) - calendarDayNumber(startedAt), 0);
}

function calendarDaysBetween(startedAt: Date, expiresAt: Date) {
  return Math.max(calendarDayNumber(expiresAt) - calendarDayNumber(startedAt), 1);
}

function trialDurationDays(subscription: { plan?: { durationDays?: number | null } | null }) {
  return positiveInteger(subscription.plan?.durationDays, DEFAULT_TRIAL_DAYS);
}

function trialDaysRemaining(subscription: {
  startedAt: Date;
  expiresAt: Date;
  plan?: { durationDays?: number | null } | null;
}) {
  const duration = trialDurationDays(subscription);
  const calendarRemaining = duration - calendarDaysElapsedSince(subscription.startedAt);

  return Math.max(Math.min(calendarRemaining, daysRemaining(subscription.expiresAt)), 0);
}

function isActiveTrialSubscription(subscription: {
  status?: string | null;
  expiresAt?: Date | null;
  plan?: { isTrial?: boolean | null } | null;
} | null) {
  return Boolean(
    subscription?.status === "TRIAL" &&
      subscription.plan?.isTrial &&
      subscription.expiresAt &&
      subscription.expiresAt > new Date()
  );
}

export function subscriptionAccessResponse(error: unknown) {
  return error instanceof SubscriptionAccessError ? accessDenied(error) : null;
}

function accessDenied(error: SubscriptionAccessError) {
  return NextResponse.json(
    {
      success: false,
      message: error.message,
      messageFa: getSubscriptionAccessMessageFa(error.message),
      upgradeRequired: true,
    },
    { status: error.status, headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function expireOldSubscriptions(userId?: string) {
  const now = new Date();
  const db = prisma as any;

  await db.subscription.updateMany({
    where: {
      ...(userId ? { userId } : {}),
      status: { in: ACTIVE_STATUSES },
      expiresAt: { lte: now },
    },
    data: {
      status: "EXPIRED",
    },
  });
}

export async function ensureSubscriptionForUser(userId: string) {
  const active = await getActiveSubscription(userId);
  if (active || whopEnabled() || personalSandbox(userId)) return active;

  const history = { userId, plan: { isFree: false } };
  const previous = await prisma.subscription.findFirst({ where: history, select: { id: true } });
  if (previous) return getActiveSubscription(userId);

  // Serialize first-time trial creation across concurrent page and API requests.
  return prisma.$transaction(async tx => {
    const users = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    if (!users.length) return null;

    const existing = await tx.subscription.findFirst({
      where: { userId, ...activeSubscriptionWhere() },
      include: { plan: true },
      orderBy: [{ plan: { isTrial: "asc" } }, { expiresAt: "desc" }],
    });
    if (existing) return existing;
    if (await tx.subscription.findFirst({ where: history, select: { id: true } })) return null;

    const plan = await tx.plan.findUnique({ where: { slug: "trial" } });
    if (!plan?.isTrial || !plan.isActive || plan.isFree) return null;

    const startedAt = new Date();
    return tx.subscription.create({
      data: {
        userId,
        planId: plan.id,
        status: "TRIAL",
        startedAt,
        expiresAt: addDays(startedAt, positiveInteger(plan.durationDays, DEFAULT_TRIAL_DAYS)),
      },
      include: { plan: true },
    });
  });
}

type ActiveSubscriptionRecord = NonNullable<Awaited<ReturnType<typeof ensureSubscriptionForUser>>>;

export function subscriptionRequiredResponse() {
  return accessDenied(new SubscriptionAccessError(SUBSCRIPTION_REQUIRED_MESSAGE));
}

export async function requireActiveSubscription() {
  const user = await requireUser();

  if (isAdminUser(user) && !personalSandbox(user.id)) {
    return null;
  }

  const subscription = await ensureSubscriptionForUser(user.id);

  if (!subscription) {
    throw new SubscriptionAccessError(SUBSCRIPTION_REQUIRED_MESSAGE);
  }

  return subscription;
}

export async function getUserPlanLimits(userId: string) {
  const db = prisma as any;
  const subscription = await ensureSubscriptionForUser(userId);
  const plan = subscription?.plan || null;
  const [user, tradesCount, screenshotsCount, legacyPlaybooksCount, strategiesCount, checklistsCount] =
    await Promise.all([
      db.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, role: true },
      }),
      db.trade.count({ where: { userId } }),
      db.tradeScreenshot.count({ where: { userId } }),
      db.playbook.count({ where: { userId } }),
      db.playbookStrategy.count({ where: { userId } }),
      db.tradeChecklist.count({ where: { trade: { userId } } }),
    ]);

  if (user && isAdminUser(user) && !personalSandbox(userId)) {
    return {
      subscription,
      plan,
      limits: {
        maxTrades: null,
        maxScreenshots: null,
        maxPlaybooks: null,
        maxChecklists: null,
        aiAnalysis: true,
        advancedAnalytics: true,
        exportEnabled: true,
      },
      usage: {
        tradesCount,
        screenshotsCount,
        playbooksCount: legacyPlaybooksCount + strategiesCount,
        checklistsCount,
      },
    };
  }

  const {rights}=await getUserEntitlements(userId,subscription)
  return {
    subscription,
    plan,
    limits: {
      maxTrades: plan?.tier || isActiveTrialSubscription(subscription) ? null : plan?.maxTrades ?? null,
      maxScreenshots: isActiveTrialSubscription(subscription) ? null : plan?.maxScreenshots ?? null,
      maxPlaybooks: plan?.tier || isActiveTrialSubscription(subscription) ? null : plan?.maxPlaybooks ?? null,
      maxChecklists: plan?.tier || isActiveTrialSubscription(subscription) ? null : plan?.maxChecklists ?? null,
      aiAnalysis: allowed(rights,"credits"),
      advancedAnalytics: allowed(rights,"analytics"),
      exportEnabled: allowed(rights,"export"),
    },
    usage: {
      tradesCount,
      screenshotsCount,
      playbooksCount: legacyPlaybooksCount + strategiesCount,
      checklistsCount,
    },
  };
}

export async function requireFeatureAccess(userId: string, featureName: FeatureName) {
  const db = prisma as any;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true },
  });

  if (isAdminUser(user) && !personalSandbox(user.id)) {
    return getUserPlanLimits(userId);
  }

  const access = await getUserPlanLimits(userId);
  const { limits, usage } = access;

  if (!access.plan) {
    throw new SubscriptionAccessError("Upgrade required to use this feature", 403);
  }

  if (featureName === "aiAnalysis" && !limits.aiAnalysis) {
    throw new SubscriptionAccessError("AI analysis is not available on your current plan. View plans.", 403);
  }

  if (featureName === "advancedAnalytics" && !limits.advancedAnalytics) {
    throw new SubscriptionAccessError("Advanced analytics is not available on your current plan. View plans.", 403);
  }

  if (featureName === "export" && !limits.exportEnabled) {
    throw new SubscriptionAccessError("Export is not available on your current plan. View plans.", 403);
  }

  const names:Record<FeatureName,Key>={trades:'journal',screenshots:'images',playbooks:'playbooks',checklists:'checklists',aiAnalysis:'credits',advancedAnalytics:'analytics',export:'export'}
  if(!allowed((await getUserEntitlements(userId,access.subscription)).rights,names[featureName]))throw new SubscriptionAccessError("Upgrade required to use this feature")
  const checks = {
    trades: {
      limit: limits.maxTrades,
      usage: usage.tradesCount,
      label: "trade",
    },
    screenshots: {
      limit: limits.maxScreenshots,
      usage: usage.screenshotsCount,
      label: "screenshot",
    },
    playbooks: {
      limit: limits.maxPlaybooks,
      usage: usage.playbooksCount,
      label: "playbook",
    },
    checklists: {
      limit: limits.maxChecklists,
      usage: usage.checklistsCount,
      label: "checklist",
    },
  } as const;

  if (featureName in checks) {
    const check = checks[featureName as keyof typeof checks];

    if (check.limit !== null && check.usage >= check.limit) {
      throw new SubscriptionAccessError(
        `You have reached your ${check.label} limit for the current plan. View plans for unlimited access.`,
        403
      );
    }
  }

  return access;
}

function buildSubscriptionBannerState(subscription: ActiveSubscriptionRecord) {
  const remaining =
    subscription.status === "TRIAL"
      ? trialDaysRemaining(subscription)
      : (entitlement(subscription.userId)?.summary.remainingDays ?? daysRemaining(subscription.expiresAt));

  if (subscription.status === "TRIAL") {
    return {
      tone: "trial",
      title: `Your trial plan has ${remaining} days remaining.`,
      titleFa: `دوره آزمایشی شما تا ${remaining} روز دیگر تمام می‌شود. برای حفظ دسترسی کامل پلن مناسب را انتخاب کنید.`,
      href: "/pricing",
      buttonText: "Upgrade plan",
      buttonTextFa: "ارتقا پلن",
    };
  }

  if (subscription.status === "ACTIVE" || subscription.status === "MANUAL") {
    const planName = subscription.plan.name || "Pro";
    const expiringSoon = remaining <= 7;

    if (!expiringSoon) {
      return null;
    }

    return {
      tone: "warning",
      title: `Your ${planName} plan expires in ${remaining} days. Renew now.`,
      titleFa: `پلن ${planName} شما تا ${remaining} روز دیگر منقضی می‌شود. همین حالا تمدید کنید.`,
      href: "/pricing",
      buttonText: "Renew",
      buttonTextFa: "تمدید",
    };
  }

  return null;
}

function buildSubscriptionDashboardState(
  subscription: ActiveSubscriptionRecord
): SubscriptionDashboardState {
  const isTrial = subscription.status === "TRIAL" || Boolean(subscription.plan.isTrial);
  const remaining = isTrial
    ? trialDaysRemaining(subscription)
    : (entitlement(subscription.userId)?.summary.remainingDays ?? daysRemaining(subscription.expiresAt));
  const totalDays = isTrial
    ? trialDurationDays(subscription)
    : calendarDaysBetween(subscription.startedAt, subscription.expiresAt);
  const percentRemaining = Math.max(
    Math.min(Math.round((remaining / Math.max(totalDays, 1)) * 100), 100),
    0
  );

  return {
    planName: subscription.plan.name,
    planSlug: subscription.plan.slug,
    status: subscription.status,
    daysRemaining: remaining,
    totalDays,
    percentRemaining,
    startedAt: subscription.startedAt.toISOString(),
    expiresAt: subscription.expiresAt.toISOString(),
    isTrial,
    isPaid:
      (subscription.status === "ACTIVE" || subscription.status === "MANUAL") &&
      !subscription.plan.isFree &&
      !subscription.plan.isTrial,
    isFree: Boolean(subscription.plan.isFree),
  };
}

export async function getSubscriptionBannerState(userId: string) {
  const subscription = await ensureSubscriptionForUser(userId);

  if (!subscription?.plan) {
    return null;
  }

  return buildSubscriptionBannerState(subscription);
}

export async function getSubscriptionDashboardState(
  userId: string
): Promise<SubscriptionDashboardState | null> {
  const subscription = await ensureSubscriptionForUser(userId);

  if (!subscription?.plan) {
    return null;
  }

  return buildSubscriptionDashboardState(subscription);
}

export async function getSubscriptionShellState(
  userId: string,
  existingSubscription?: ActiveSubscriptionRecord | null
) {
  const subscription = existingSubscription ?? await ensureSubscriptionForUser(userId);

  if (!subscription?.plan) {
    return {
      banner: null,
      subscription: null,
    };
  }

  return {
    banner: buildSubscriptionBannerState(subscription),
    subscription: buildSubscriptionDashboardState(subscription),
  };
}
