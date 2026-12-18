import { actionKeys, bands, creditPrice, legacyRouter, type Action, type CostConfig } from "@/lib/ai-cost";
import { modelIds, registered, sol } from "@/lib/ai-models";
import type { Usage } from "@/lib/display-time";
import type { Rights } from "@/lib/entitlements";
import { defaults, matrix, type Task } from "./classifier";
import { activeModels, canUse, flags } from "./router";
import { readAiAllowance } from "./daily-quota";
import { getUserEntitlements } from "@/server/entitlements";
import { settings } from "./meter";

export async function checkAction(userId: string, feature: Action) {
  const [usage, { rights }, { config }] = await Promise.all([
    readAiAllowance(userId),
    getUserEntitlements(userId),
    settings(),
  ]);
  const access = actionAccess(usage, rights, config);
  const pool = usage.features?.[feature] ?? usage;
  const price = access.creditRanges[feature];
  return !!price && (pool.isUnlimited || pool.remaining >= price.min);
}

// The public guide quotes new purchases. Account views must pass the book
// pinned to the purchase. The final quote is checked again before reservation.
export function priceRange(feature: Action, config: CostConfig, usage?: Usage) {
  if (usage?.simulated) return { min: 1, max: 1 };
  if (config.paused || process.env.AI_KILL_SWITCH === "1") return null;
  const f = flags();
  const smart = f.enabled && !f.shadow;
  const fixed = registered(process.env.OPENAI_MODEL?.trim() || sol)?.id;
  const book = usage
    ? {
        weights: (usage.weights ?? config.weights) as CostConfig["weights"],
        matrix: usage.matrix,
        modelWeights: usage.modelWeights,
      }
    : config;
  const legacy = config.routerPolicy === legacyRouter;
  const floor = legacy && feature === "Create with AI" ? 1 : matrix[defaults[feature]];
  const prices = activeModels(f).flatMap((id) => {
    if (config.allowedModels?.[feature] && !config.allowedModels[feature]?.includes(id)) return [];
    const tier = modelIds.indexOf(id) + 1;
    if (smart ? tier < floor : fixed !== id) return [];
    if (usage?.period === "trial") return [1];
    if (!smart) return [creditPrice(book, feature, id)];
    const levels = bands.slice(floor - 1, legacy ? 3 : tier);
    if (tier === 3) levels.push("multiTimeframe");
    return levels.map((b) => creditPrice(book, feature, id, b));
  });
  return prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null;
}

export function actionAccess(usage: Usage, rights: Rights, config: CostConfig) {
  const f = flags();
  const ranges: NonNullable<Usage["creditRanges"]> = {};
  const permitted = (feature: Action) =>
    canUse(
      rights,
      {
        feature,
        task: defaults[feature],
        level: 1,
        images: 0,
      },
      usage.disabledActions,
    );
  for (const feature of actionKeys) {
    if (!permitted(feature)) continue;
    const pool = usage.features?.[feature] ?? usage;
    if (!pool.limit && !pool.isUnlimited) continue;
    const range = priceRange(feature, config, usage);
    if (range) ranges[feature] = range;
  }
  const assistant = usage.features?.["AI Assistant"] ?? usage;
  function blocked(feature: "AI Assistant" | "Trade Chat") {
    return (Object.keys(matrix) as Task[]).filter(
      (task) =>
        !canUse(
          rights,
          { feature, task, level: feature === "Trade Chat" ? 2 : matrix[task], images: 0 },
          usage.disabledActions,
        ),
    );
  }
  return {
    blockedChatTasks: { "AI Assistant": blocked("AI Assistant"), "Trade Chat": blocked("Trade Chat") },
    creditRanges: ranges,
    localJournal:
      f.enabled && !f.shadow && permitted("AI Assistant") && (assistant.limit > 0 || assistant.isUnlimited),
  };
}
