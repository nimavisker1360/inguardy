import {
  costHold,
  creditPrice,
  imageQuote,
  inputCeiling,
  smartRouter,
  type Action,
  type CostConfig,
  type Band,
} from "@/lib/ai-cost";
import {
  astra,
  luna,
  sol,
  modelIds,
  pricingVersion,
  registered,
  type ModelId,
} from "@/lib/ai-models";
import { allowed, toolMap, type Key, type Rights } from "@/lib/entitlements";
import { classify, defaults, features, type Signals, type Task } from "./classifier";

export const policyVersion = smartRouter;
export function flags() {
  return {
    enabled: process.env.AI_ROUTER_ENABLED === "true",
    shadow: process.env.AI_ROUTER_SHADOW_MODE === "true",
    luna: process.env.AI_LUNA_ENABLED === "true",
    astra: process.env.AI_ASTRA_ENABLED === "true",
    vision: process.env.AI_VISION_ENABLED === "true",
  };
}
export type Access = {
  disabledActions?: readonly string[];
  rights: Rights;
  credits: number | null;
  priceBook?: Pick<CostConfig, "weights" | "modelWeights" | "matrix">;
  trial?: boolean;
  budget: number | null;
  config: CostConfig;
  available?: readonly ModelId[];
  paused?: boolean;
};
export type RouteInput = Signals & {
  maxOutput: number;
  bytes?: (id: ModelId) => number;
};
// Local tools still need the permissions of the surface that owns the data.
// Public subscription arithmetic never authorizes an assistant request.
export const localRequirements: Partial<Record<Task, Key[]>> = {
  winRate: ["assistant"], profitFactor: ["assistant"], drawdown: ["assistant"],
  riskReward: ["assistant"], tradingStatistics: ["assistant"],
  positionSize: ["risk"], riskGuardian: ["risk"], checklistValidation: ["checklists"],
  backtestEngine: ["backtest", "parallel", "runs"], indicators: ["replay"],
  quizScoring: ["foundationQuiz"], subscriptionMath: [],
};
type Check = { feature: Action; task: Task; level: number; images: number };
export function canUse(r: Rights, c: Check, disabled: readonly string[] = []) {
  if (!c.level)
    return localRequirements[c.task]?.every(k => allowed(r, k)) ?? false;
  if (disabled.includes(c.feature)) return false;
  const key = toolMap[c.feature];
  if (!key || !allowed(r, "credits") || !allowed(r, key)) return false;
  // A chat request cannot inherit access to a more restricted feature from the assistant.
  const inferred = features[c.task];
  const chat = c.feature === "AI Assistant" || c.feature === "Trade Chat";
  if (inferred && !chat && inferred !== c.feature &&
      defaults[c.feature] !== c.task) return false;
  if (
    chat && (c.feature !== "Trade Chat" || c.task !== defaults["Trade Chat"]) &&
    inferred &&
    (!toolMap[inferred] || !allowed(r, toolMap[inferred]) || disabled.includes(inferred))
  )
    return false;
  if (c.images && !allowed(r, "zones")) return false;
  switch (c.task) {
    case "advancedMentor":
      return allowed(r, "mentor");
    case "monthlyReport":
      return allowed(r, "monthly");
    case "growthPlan":
      // improvement grants the practice curriculum only. No model grant exists.
      return false;
    case "optimization":
      return allowed(r, "optimizer");
    case "playbookImprovement":
      return allowed(r, "strategy", "advanced");
    case "deepBehavior":
      return allowed(r, "behavior", "advanced");
    case "advancedLiquidity":
      return allowed(r, "radar", "advanced");
    case "strategyComparison":
      return allowed(r, "backtest", "advanced");
    default:
      return true;
  }
}
// Keep authorization independent of the routing rollout, even for fixed-model
// and shadow calls. The client cannot opt out with a generic chat hint.
export function authorizationTasks(q: Signals, task: Task): Task[] {
  if (q.feature && q.feature !== "AI Assistant" && q.feature !== "Trade Chat") return [task];
  const inferred = classify({ ...q, feature: "AI Assistant", task: undefined }, undefined, smartRouter).task;
  return inferred === task ? [task] : [task, inferred];
}
export function route(q: RouteInput, a: Access) {
  const version = a.config.routerPolicy ?? policyVersion;
  const c = classify(q, a.config.complexity, version);
  const band: Band =
    c.task === "multiTimeframe" || c.frames > 1
      ? "multiTimeframe"
      : c.task === "optimization"
        ? "optimization"
        : c.level === 3
          ? "advanced"
          : c.level === 2
            ? "standard"
            : "simple";
  const access = (!q.feature || c.level > 0 || (
    !!toolMap[q.feature] && allowed(a.rights, toolMap[q.feature]) && !a.disabledActions?.includes(q.feature)
  )) && (c.level ? authorizationTasks(q, c.task) : [c.task]).every(task => {
    // A simulation can supply a task without binding it to an endpoint.
    // Check both permissions independently in that case. Real chat endpoints
    // must still pass their own grant as well as the inferred task grant.
    const feature = q.feature ?? (task === c.task ? c.feature : features[task] ?? "AI Assistant");
    return canUse(a.rights, { ...c, task, feature }, a.disabledActions);
  });
  const maxOutput = c.level ? q.maxOutput : 0;
  const cfg = a.config;
  const comparison = modelIds.map((model) => {
    const requiredCredits = !c.level
      ? 0
      : a.trial
        ? 1
        : creditPrice(a.priceBook ?? cfg, c.feature, model, band);
    const m = registered(model);
    const bytes =
      q.bytes?.(model) ??
      Buffer.byteLength(q.prompt) +
        (version === smartRouter ? (q.historyBytes ?? 0) : 0);
    const input = Math.ceil(bytes / 3);
    const estimatedUsd =
      c.level === 0
        ? 0
        : c.images
          ? null
          : imageQuote(model, input, [], maxOutput);
    const hold =
      c.level === 0 ? 0 : c.images ? null : costHold(model, bytes, maxOutput);
    const ceiling = inputCeiling(bytes);
    function denial() {
      if (!access) return "subscription";
      if (!c.level) return null;
      if (cfg.paused || a.paused) return "paused";
      if (
        cfg.allowedModels?.[c.feature] &&
        !cfg.allowedModels[c.feature]?.includes(model)
      )
        return "unavailable";
      if (!m || (a.available && !a.available.includes(model)))
        return "unavailable";
      if (
        !Number.isSafeInteger(requiredCredits) ||
        requiredCredits <= 0 ||
        (a.credits !== null && a.credits < requiredCredits)
      )
        return "credits";
      if (!m.text || (q.structured && !m.structured) || (c.images && !m.image))
        return "unsupported";
      if (
        (cfg.maxInput != null && ceiling > cfg.maxInput) ||
        (cfg.maxOutput != null && maxOutput > cfg.maxOutput) ||
        (cfg.maxImages != null && c.images > cfg.maxImages) ||
        maxOutput > m.maxOutput ||
        ceiling + maxOutput > m.context
      )
        return "request-size";
      if (c.images) return "image-tokens-unverified";
      if (estimatedUsd === null || hold === null) return "unpriced";
      if (a.budget !== null && hold > a.budget) return "budget";
      return null;
    }
    const blocked = denial();
    return { model, input, estimatedUsd, hold, requiredCredits, blocked };
  });
  function legacyCandidates() {
    const chain = comparison.slice(Math.max(0, c.floor - 1), c.level).reverse();
    if (c.level === 1 && chain[0].blocked === "unavailable")
      chain.push(comparison[1]);
    if (
      cfg.allowedModels?.[c.feature] &&
      c.level &&
      chain.every((x) => x.blocked === "unavailable")
    ) {
      for (const option of comparison.slice(c.level))
        if (!chain.includes(option)) chain.push(option);
    }
    return chain;
  }
  const candidates = !c.level
    ? []
    : version === smartRouter
      ? comparison.slice(c.floor - 1)
      : legacyCandidates();
  const qualified = candidates.filter((x) => !x.blocked);
  if (version === smartRouter)
    qualified.sort((a, b) => a.estimatedUsd! - b.estimatedUsd!);
  const chosen = c.level
    ? (qualified[0] ??
      candidates.find((x) => x.blocked !== "unavailable") ??
      candidates[0])
    : undefined;
  const target = c.level ? modelIds[c.level - 1] : "LOCAL";
  return {
    ...c,
    band,
    policyVersion: version,
    pricingVersion,
    access,
    requiredCredits: chosen?.requiredCredits ?? 0,
    availableCredits: a.credits,
    availableBudget: a.budget,
    maxOutput,
    comparison,
    target,
    selected: chosen?.model ?? ("LOCAL" as const),
    estimatedInput: chosen?.input ?? 0,
    estimatedUsd: chosen ? chosen.estimatedUsd : 0,
    hold: chosen ? chosen.hold : 0,
    decision: !access ? "subscription" : chosen?.blocked ?? "allowed",
    // Do not retry a cheap request at a higher quoted cost.
    fallback: qualified
      .slice(1)
      .filter(
        (x) =>
          chosen &&
          x.requiredCredits <= chosen.requiredCredits &&
          (version !== smartRouter || x.estimatedUsd! <= chosen.estimatedUsd!),
      )
      .map((x) => x.model),
    reason:
      c.reason +
      (chosen && chosen.model !== target
        ? " · " +
          (candidates[0].blocked ?? "higher cost") +
          " at preferred tier"
        : ""),
  };
}
export type Decision = ReturnType<typeof route>;
export function activeModels(f = flags()) {
  return modelIds.filter(
    (m) => m === sol || (m === luna && f.luna) || (m === astra && f.astra),
  );
}
export function previewRoutes(
  q: RouteInput,
  a: Access,
  available = activeModels(),
) {
  const hypothetical = route(q, { ...a, available: undefined });
  const executable = route(q, { ...a, available });
  return { ...hypothetical, executable };
}
export function shadowRecord(
  d: ReturnType<typeof previewRoutes>,
  legacy: string,
) {
  // Allowlist only. No user, request, text, chart, content hash or provider payload.
  return {
    event: "ai-router-shadow",
    policyVersion: d.policyVersion,
    pricingVersion,
    task: d.task,
    feature: d.feature,
    score: d.score,
    selectionReason: d.reason.replace("long prompt", "long input"),
    decisionTimestamp: new Date().toISOString(),
    fallbackStatus:
      d.executable.decision !== "allowed"
        ? "blocked"
        : d.executable.selected === d.target
          ? "none"
          : "simulated",
    hypotheticalModel: d.decision === "allowed" ? d.selected : null,
    hypotheticalCredits: d.requiredCredits,
    executableModel:
      d.executable.decision === "allowed" ? d.executable.selected : null,
    executableDecision: d.executable.decision,
    executableCredits:
      d.executable.decision === "allowed" ? d.executable.requiredCredits : null,
    legacyModel: registered(legacy)?.id ?? null,
    executableEstimatedUsd:
      d.executable.decision === "allowed" ? d.executable.estimatedUsd : null,
    estimatedUsd: d.estimatedUsd,
    decision: d.decision,
  };
}
export function retryable(status: number | null, kind: string) {
  if (kind === "invalid") return false;
  return (
    kind === "timeout" ||
    kind === "network" ||
    status === 404 ||
    status === 408 ||
    status === 429 ||
    (status != null && status >= 500 && status <= 599)
  );
}
