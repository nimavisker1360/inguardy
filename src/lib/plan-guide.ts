import { toolMap } from "./entitlements";
import { z } from "zod";
import { suggestionSchema } from "./dna-recommendation";
import { features, tiers } from "./billing";
const count = z.number().int().nonnegative();
const course = z.object({
  videos: count,
  modules: count,
  durationMs: count,
  quizzes: count,
});
const quota = z.object({
  enabled: z.boolean(),
  unlimited: z.boolean(),
  daily: count.nullable(),
  monthly: count.nullable(),
  zone: z.string(),
  mode: z.enum(["fixed", "rolling", "monthly"]),
});
const benefits = z.object({
  access: z.record(z.string(), z.string()).optional(),
  credits: quota,
  tools: z.partialRecord(z.enum(features), quota),
  runs: count,
  historyYears: count.optional(),
  historyDays: count.optional(),
  candles: count.optional(),
  advanced: z.boolean().optional(),
  jobs: count.optional(),
  concurrent: count,
  draftsPerMinute: count,
  analytics: z.boolean(),
  trades: count.nullable(),
  screenshots: count.nullable(),
  checklists: count.nullable(),
  foundations: z.boolean(),
  technical: z.boolean(),
  placement: z.boolean(),
});
export const guideSchema = z.object({
  growthDays: count.optional(),
  costs: z.partialRecord(z.enum(features), count).optional(),
  costRanges: z.partialRecord(z.enum(features), z.object({min: count, max: count}).nullable()).optional(),
  activeTier: z.enum(tiers).optional(),
  protectedFull: z.boolean().optional(),
  freeAccess: z.record(z.string(), z.string()).optional(),
  assessment: count,
  placement: count,
  upgrade: z.boolean(),
  result: z
    .object({
      id: z.string(),
      tier: z.enum(tiers).nullable(),
      suggestion: suggestionSchema.optional(),
    })
    .nullable(),
  foundations: course,
  technical: course,
  radar: z.enum(["none", "free", "paid"]),
  plans: z.record(z.string(), benefits),
});
export type Guide = z.infer<typeof guideSchema>;
export type Benefits = z.infer<typeof benefits>;
export type Quota = z.infer<typeof quota>;
export type Tool = (typeof features)[number];
export function quotaFor(plan: Benefits, tool: Tool) {
  if (!plan.credits.enabled || plan.access?.[toolMap[tool]] === "disabled")
    return { ...plan.credits, enabled: false };
  return plan.tools[tool] ?? plan.credits;
}

export function learningTotals(g: Guide, p?: Benefits) {
  const result = { videos: 0, modules: 0, durationMs: 0, quizzes: 0 };
  for (const key of ["foundations", "technical"] as const) {
    if (!p?.[key]) continue;
    const c = g[key];
    result.videos += c.videos;
    result.modules += c.modules;
    result.durationMs += c.durationMs;
    if (
      p.access?.[key === "foundations" ? "foundationQuiz" : "technicalQuiz"] !==
      "disabled"
    )
      result.quizzes += c.quizzes;
  }
  return result;
}
