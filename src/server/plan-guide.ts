import {
  effective,
  enabled as entitled,
  type Rights,
} from "@/lib/entitlements";
import {
  latest,
  canAccessFeature,
  getUserEntitlements,
} from "@/server/entitlements";
import { getActiveSubscription } from "@/lib/active-subscription";
import { runBalance } from "./ai-backtest/allowance";
import { audience } from "./academy/catalog";
import { settings as costSettings } from "./ai/meter";
import { priceRange } from "./ai/action-access";
import { growthDays } from "@/lib/growth";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import type { Plan } from "@prisma/client";
import { unstable_cache } from "next/cache";
import prisma from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/server-auth";
import { scope, selected, type Bank } from "@/lib/academy/placement";
import { snapshotSchema } from "@/lib/academy/production";
import { eligible } from "./academy/catalog";
import { policy, windowAt } from "./ai/daily-quota";
import { aiRules } from "./ai/feature-rules";
import {
  isYearlyPlan,
  MONTHLY_AI_DAILY_LIMIT,
  YEARLY_AI_DAILY_LIMIT,
} from "@/lib/ai-daily-limit";

import { marketConfig } from "./market/policy";
import { getMarketSettings } from "./market-intelligence/settings";
import { bank, enabled, slots } from "./dna/model";
import { upgradeEnabled } from "./payments/whop/upgrade";
import { validOffer } from "./payments/whop/catalog";
import type { Guide, Benefits } from "@/lib/plan-guide";
import { features, tiers } from "@/lib/billing";
import { savedSuggestion } from "@/lib/dna-recommendation";

// Cache only non-personal course metadata, never snapshots, answers or grants.
const courses = unstable_cache(
  async () => {
    const rows = await prisma.academyCourse.findMany({
      where: { slug: { in: [...scope] }, status: "PUBLISHED" },
      select: {
        slug: true,
        status: true,
        access: true,
        policy: true,
        placementPolicy: true,
        lessons: {
          where: {
            published: true,
            module: { published: true },
            liveVersionId: { not: null },
          },
          select: {
            id: true,
            moduleNumber: true,
            liveVersionId: true,
            completion: true,
            versions: {
              where: { active: true, state: "READY", durationMs: { gt: 0 } },
              select: { id: true, snapshot: true, durationMs: true },
            },
          },
        },
      },
    });
    return scope.map((slug) => {
      const row = rows.find((c) => c.slug === slug);
      const modules = new Set<number>();
      const ids: string[] = [];
      let videos = 0,
        quizzes = 0,
        durationMs = 0;
      for (const l of row?.lessons ?? []) {
        const v = l.versions.find((x) => x.id === l.liveVersionId);
        if (!v?.durationMs || !l.moduleNumber) continue;
        const snapshot = snapshotSchema.safeParse(v.snapshot);
        if (!snapshot.success) continue;
        modules.add(l.moduleNumber);
        ids.push(l.id);
        videos++;
        durationMs += v.durationMs;
        if (
          (l.completion ?? row?.policy) === "VIDEO_AND_QUIZ" &&
          snapshot.data.questions.length
        )
          quizzes++;
      }
      return {
        slug,
        ids,
        access: row?.access ?? [],
        status: row?.status ?? "DRAFT",
        placement: row?.placementPolicy !== "FIRST_ELIGIBLE",
        stats: { videos, modules: modules.size, durationMs, quizzes },
      };
    });
  },
  ["pricing-published-courses-v2"],
  { revalidate: 60 },
);

async function recommendation(): Promise<Guide["result"]> {
  const userId = await getCurrentUserId();
  if (!userId) return null;
  const attempt = await prisma.dnaAttempt.findFirst({
    where: { userId, kind: "initial_assessment", submittedAt: { not: null } },
    orderBy: { submittedAt: "desc" },
    select: { id: true, result: true },
  });
  if (!attempt) return null;
  const stored = (
    attempt.result as { recommendation?: { plan?: string } } | null
  )?.recommendation;
  return {
    id: attempt.id,
    tier: tiers.find((t) => t === stored?.plan) ?? null,
    suggestion: savedSuggestion(stored),
  };
}
// Use the purchased entitlement revision, never the currently selected quote.
export async function memberSummary(
  userId: string,
  current: NonNullable<Awaited<ReturnType<typeof getActiveSubscription>>>,
) {
  const [{ rights }, history, learning, who] = await Promise.all([
    getUserEntitlements(userId, current),
    marketConfig(),
    courses(),
    audience(prisma, userId),
  ]);
  const cap = Math.min(
    rights.runs.limit ?? Number.MAX_SAFE_INTEGER,
    history.plans[current.planId]?.runs ?? Infinity,
  );
  const ids = learning
    .filter((c) => eligible({ ...c, grants: [] }, who))
    .flatMap((c) => c.ids);
  const [runs, completed] = await Promise.all([
    entitled(rights, "runs") ? runBalance(prisma, userId, cap) : null,
    prisma.academyProgress.count({
      where: { userId, lessonId: { in: ids }, completedAt: { not: null } },
    }),
  ]);
  const available = Object.keys(rights).filter((k) =>
    entitled(rights, k as keyof Rights),
  );
  return {
    runs,
    features: available,
    learning: { completed, total: ids.length },
  };
}

export async function planGuide(rows: Plan[]): Promise<Guide> {
  const [learning, quota, history, market, placement, dna, result] =
    await Promise.all([
      courses(),
      policy(prisma),
      marketConfig(),
      getMarketSettings(),
      prisma.academyPlacementRevision.findFirst({
        where: { published: true, locale: "en" },
        orderBy: { revision: "desc" },
        select: { form: true },
      }),
      enabled() &&
        prisma.dnaRevision.findFirst({
          where: { bank, published: true },
          select: { id: true },
        }),
      enabled() ? recommendation() : null,
    ]);
  const uid = await getCurrentUserId();
  const sandbox = uid && personalSandbox(uid);
  const [{ policy: matrix }, cost, current, protectedFull] = await Promise.all([
    latest(sandbox ? "sandbox" : "production"),
    costSettings(),
    uid ? getActiveSubscription(uid) : null,
    uid && !sandbox
      ? prisma.subscription.findFirst({
          where: {
            userId: uid,
            status: { in: ["ACTIVE", "MANUAL"] },
            expiresAt: { gt: new Date() },
            plan: { tier: "FULL_PATH" },
          },
          select: { id: true },
        })
      : null,
  ]);
  const free = effective(matrix.FREE);
  const access = (r: Rights) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.mode]));
  const [foundation, technical] = learning;
  const questions = placement
    ? selected(placement.form as unknown as Bank).length
    : 0;
  const monthly =
    quota.mode === "monthly" ? (await windowAt(prisma, quota.zone)).days : 0;
  const plans: Record<string, Benefits> = {};
  for (const p of rows.filter(validOffer)) {
    const limits = history.plans[p.id] ?? {};
    const rights = effective(matrix[p.slug]);
    const ai = p.aiAnalysis && entitled(rights, "credits");
    const base =
      rights.credits.limit ??
      (ai
        ? isYearlyPlan(p)
          ? YEARLY_AI_DAILY_LIMIT
          : MONTHLY_AI_DAILY_LIMIT
        : 0);
    const allowed = (course: typeof foundation) =>
      course.stats.videos > 0 &&
      eligible(
        { ...course, grants: [] },
        {
          rights,
          admin: false,
          email: "",
          plans: [{ slug: p.slug, isTrial: false }],
        },
      );
    plans[p.slug] = {
      access: access(rights),
      credits: {
        enabled: ai,
        unlimited: ai && rights.credits.mode === "unlimited",
        zone: quota.zone,
        mode: monthly
          ? "monthly"
          : quota.mode === "rolling"
            ? "rolling"
            : "fixed",
        daily: monthly ? null : base,
        monthly: monthly ? monthly * base : null,
      },
      tools: ai ? aiRules.parse(p.aiRules) : {},
      runs: Math.min(
        rights.runs.limit ??
          (rights.runs.mode === "unlimited" ? Number.MAX_SAFE_INTEGER : 0),
        limits.runs ?? Infinity,
      ),
      historyDays: limits.days,
      candles: limits.candles,
      advanced:
        rights.backtest.mode === "advanced" && limits.advanced !== false,
      historyYears:
        rights.history.mode === "quota" ? rights.history.limit : undefined,
      jobs: limits.ai,
      concurrent: rights.parallel.limit ?? 0,
      draftsPerMinute: rights.drafts.limit ?? 0,
      trades: null,
      screenshots: p.maxScreenshots,
      checklists: null,
      analytics: entitled(rights, "analytics"),
      foundations: allowed(foundation),
      technical: allowed(technical),
      placement:
        entitled(rights, "placement") &&
        !!questions &&
        learning.some((c) => c.placement && allowed(c)),
    };
  }
  const radar =
    market.enabled &&
    market.radar &&
    market.access !== "admin" &&
    market.radarAccess !== "admin";
  return {
    activeTier: tiers.find((t) => t === current?.plan.tier),
    protectedFull: !!protectedFull || current?.plan.tier === "FULL_PATH",
    growthDays,
    costs: Object.fromEntries(features.map((f) => [f, cost.config.weights[f]])),
    costRanges: Object.fromEntries(features.map(f => [f, sandbox ? {min:1,max:1} : priceRange(f,cost.config)])),
    freeAccess: access(free),
    assessment: dna && entitled(free, "dna") ? slots.length : 0,
    placement: entitled(free, "placement") ? questions : 0,
    result:
      result && uid && (await canAccessFeature(uid, "recommendations"))
        ? result
        : null,
    upgrade: upgradeEnabled(),
    foundations: foundation.stats,
    technical: technical.stats,
    plans,
    radar: !radar
      ? "none"
      : market.access === "authenticated" &&
          market.radarAccess === "authenticated"
        ? "free"
        : "paid",
  };
}
