import {
  costHold,
  creditPrice,
  imageQuote,
  inputCeiling,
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
import { allowed, toolMap, type Rights } from "@/lib/entitlements";
import { classify, features, type Signals } from "./classifier";

export const policyVersion = "router-2026-12-18.3";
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
export function canUse(r: Rights, c: ReturnType<typeof classify>) {
  if (!c.level) return true;
  const key = toolMap[c.feature];
  if (!key || !allowed(r, "credits") || !allowed(r, key)) return false;
  // A chat request cannot inherit access to a more restricted feature from the assistant.
  const inferred = features[c.task];
  if (
    c.feature === "AI Assistant" &&
    inferred &&
    toolMap[inferred] &&
    !allowed(r, toolMap[inferred])
  )
    return false;
  if (c.images && !allowed(r, "zones")) return false;
  switch (c.task) {
    case "advancedMentor":
      return allowed(r, "mentor");
    case "monthlyReport":
      return allowed(r, "monthly");
    case "growthPlan":
      return allowed(r, "improvement");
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
export function route(q: RouteInput, a: Access) {
  const c = classify(q, a.config.complexity);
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
  const access = canUse(a.rights, c);
  const maxOutput = c.level ? q.maxOutput : 0;
  const cfg = a.config;
  const comparison = modelIds.map((model) => {
    const requiredCredits = !c.level
      ? 0
      : a.trial
        ? 1
        : creditPrice(a.priceBook ?? cfg, c.feature, model, band);
    const m = registered(model);
    const bytes = q.bytes?.(model) ?? Buffer.byteLength(q.prompt);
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
      if (!c.level) return null;
      if (!access) return "subscription";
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
  const candidates = comparison
    .slice(Math.max(0, c.floor - 1), c.level)
    .reverse();
  // When Luna is disabled the existing Sol service can still handle a simple task.
  if (c.level === 1 && candidates[0].blocked === "unavailable")
    candidates.push(comparison[1]);
  if (
    cfg.allowedModels?.[c.feature] &&
    c.level &&
    candidates.every((x) => x.blocked === "unavailable")
  ) {
    for (const option of comparison.slice(c.level))
      if (!candidates.includes(option)) candidates.push(option);
  }
  const qualified = candidates.filter((x) => !x.blocked);
  const chosen = c.level
    ? (qualified[0] ??
      candidates.find((x) => x.blocked !== "unavailable") ??
      candidates[0])
    : undefined;
  const target = c.level ? modelIds[c.level - 1] : "LOCAL";
  return {
    ...c,
    band,
    policyVersion,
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
    decision: chosen?.blocked ?? "allowed",
    fallback: qualified
      .slice(1)
      .filter((x) => x.requiredCredits <= (chosen?.requiredCredits ?? 0))
      .map((x) => x.model),
    reason:
      c.reason +
      (chosen && chosen.model !== target
        ? " · " + candidates[0].blocked + " at preferred tier"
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
    policyVersion,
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
  return (
    kind === "timeout" ||
    kind === "network" ||
    kind === "invalid" ||
    status === 404 ||
    status === 408 ||
    status === 429 ||
    (status != null && status >= 500 && status <= 599)
  );
}
