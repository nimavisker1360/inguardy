import prisma from "@/lib/prisma";
import { type Action, type CostConfig } from "@/lib/ai-cost";
import { latest, getUserEntitlements } from "@/server/entitlements";
import { policy, readAiAllowance, windowAt } from "./daily-quota";
import { settings, totals } from "./meter";
import { classify } from "./classifier";
import { activeModels, previewRoutes, route, type RouteInput } from "./router";

type Balance = Awaited<ReturnType<typeof totals>>;
export function remainingBudget(
  cfg: CostConfig,
  feature: Action,
  total: Balance,
  mine?: Balance,
  part?: Balance,
) {
  const limits: number[] = [];
  function add(day?: number | null, month?: number | null, row?: Balance) {
    if (day != null) limits.push(day - (row ? row.today + row.heldDay : 0));
    if (month != null)
      limits.push(month - (row ? row.month + row.heldMonth : 0));
  }
  add(cfg.dayUsd, cfg.monthUsd, total);
  add(cfg.userDayUsd, cfg.userMonthUsd, mine);
  const cap = cfg.featureBudgets?.[feature];
  add(cap?.dayUsd, cap?.monthUsd, part);
  return limits.length ? Math.max(0, Math.min(...limits)) : null;
}
// Estimates never reserve. The authoritative check stays in claimAiRequest under budgetLock.
async function snapshot(q: RouteInput, userId?: string) {
  const [{ config }, p] = await Promise.all([settings(), policy(prisma)]);
  const { feature } = classify(q, config.complexity, config.routerPolicy);
  const w = await windowAt(prisma, p.zone);
  const [total, mine, part] = await Promise.all([
    totals(prisma, w),
    userId && (config.userDayUsd != null || config.userMonthUsd != null)
      ? totals(prisma, w, userId)
      : undefined,
    config.featureBudgets?.[feature]
      ? totals(prisma, w, undefined, feature)
      : undefined,
  ]);
  return {
    feature,
    config,
    budget: remainingBudget(config, feature, total, mine, part),
    paused: process.env.AI_KILL_SWITCH === "1",
  };
}
async function userAccess(q: RouteInput, userId: string) {
  const [{ rights }, usage, limits] = await Promise.all([
    getUserEntitlements(userId),
    readAiAllowance(userId),
    snapshot(q, userId),
  ]);
  const current = usage.features?.[limits.feature] ?? usage;
  return {
    ...limits,
    rights,
    disabledActions: usage.disabledActions,
    trial: usage.period === "trial",
    priceBook: {
      weights: (usage.weights ??
        limits.config.weights) as CostConfig["weights"],
      modelWeights: usage.modelWeights,
      matrix:usage.matrix,
    },
    credits: current.isUnlimited ? null : current.remaining,
  };
}
export async function decideForUser(q: RouteInput, userId: string) {
  return route(q, {
    ...(await userAccess(q, userId)),
    available: activeModels(),
  });
}
export async function previewForUser(q: RouteInput, userId: string) {
  return previewRoutes(q, await userAccess(q, userId));
}
export async function simulate(
  q: RouteInput,
  sku: string,
  credits?: number,
  budget?: number,
) {
  const [{ policy: book }, limits] = await Promise.all([
    latest("production"),
    snapshot(q),
  ]);
  const rights = book[sku];
  const max =
    rights.credits.mode === "unlimited" ? null : (rights.credits.limit ?? 0);
  return previewRoutes(q, {
    ...limits,
    rights,
    credits: credits == null ? max : Math.min(credits, max ?? Infinity),
    budget:
      budget == null
        ? limits.budget
        : Math.min(budget, limits.budget ?? Infinity),
  });
}
