import { z } from "zod";
import { modelIds, registered } from "./ai-models";
export const actions = {
  "AI Assistant": "AI Assistant",
  "Trade Review": "AI Trade Review",
  "Market Zones": "AI Chart Analysis",
  "Create with AI": "AI Strategy Generation",
  "AI Backtest": "AI Backtest Analysis",
  "Backtest Report": "AI Backtest Report",
  "Trade Chat": "Trade Chat",
  "AI Coach": "AI Coach",
  "Market Radar": "AI Market Scanner",
  "Discipline Coach": "Behavioral Analysis",
  "Weekly Report": "AI Weekly Report",
  "AI Trading Mentor": "AI Trading Mentor",
  "AI Monthly Report": "AI Monthly Report",
  "AI Personalized Plan": "AI Personalized Plan",
  Other: "Other",
} as const;
export type Action = keyof typeof actions;
export const actionKeys = Object.keys(actions) as Action[];
export const planned: Action[] = [
  "AI Trading Mentor",
  "AI Monthly Report",
  "AI Personalized Plan",
];
const key = z.enum(actionKeys as [Action, ...Action[]]);
const dollars = z.number().min(0).max(10000000).nullable();
const creditUnits = z.number().int().min(1).max(1000);
export const bands = ["simple","standard","advanced","multiTimeframe","optimization"] as const;
export type Band = typeof bands[number];
export const proposalRates = [1,2,5,8,10] as const;
const cutoff=z.number().int().min(1).max(100);
export const legacyRouter = "router-2026-12-18.3";
export const smartRouter = "router-2026-12-18.4";
export const routerPolicies = [smartRouter, legacyRouter] as const;
export type RouterPolicy = typeof routerPolicies[number];
export const costConfig = z.strictObject({
  routerPolicy: z.enum(routerPolicies).optional(),
  weights: z.record(key, creditUnits),
  modelWeights: z.partialRecord(key, z.partialRecord(z.enum(modelIds), creditUnits)).optional(),
  allowedModels:z.partialRecord(key,z.array(z.enum(modelIds)).min(1).max(3).refine(a=>new Set(a).size===a.length)).optional(),
  complexity:z.strictObject({standard:cutoff,advanced:cutoff}).refine(x=>x.standard<x.advanced).optional(),
  matrix:z.partialRecord(key,z.partialRecord(z.enum(modelIds),z.partialRecord(z.enum(bands),creditUnits))).optional(),
  expensive: z
    .array(key)
    .max(actionKeys.length)
    .refine((x) => new Set(x).size === x.length),
  expensiveDaily: z.number().int().min(0).max(1000000).nullable(),
  paused: z.boolean().optional(),
  maxInput: z.number().int().min(0).max(922000).nullish(),
  maxOutput: z.number().int().min(0).max(100000).nullish(),
  maxImages: z.number().int().min(0).max(100).nullish(),
  concurrent: z.number().int().min(0).max(10000).nullish(),
  perUserConcurrent: z.number().int().min(0).max(1000).nullish(),
  featureBudgets: z.partialRecord(key,z.strictObject({dayUsd:dollars,monthUsd:dollars})).optional(),
  thresholds: z.array(z.union([z.literal(50),z.literal(75),z.literal(90),z.literal(100)])).max(4)
    .refine(a=>new Set(a).size===a.length).optional(),
  dayUsd: dollars,
  monthUsd: dollars,
  userDayUsd: dollars.optional(),
  userMonthUsd: dollars.optional(),
});
export type CostConfig = z.infer<typeof costConfig>;
// Absolute credit prices, pinned to the purchase revision. Older books only have base weights.
export function creditPrice(
  book: Pick<CostConfig, "weights" | "modelWeights" | "matrix">,
  feature: Action,
  model: string,
  band?:Band,
) {
  const id = registered(model)?.id;
  if (!id || !Object.hasOwn(actions, feature)) throw Error("Unknown AI rate");
  return (band && book.matrix?.[feature]?.[id]?.[band]) ?? book.modelWeights?.[feature]?.[id] ?? book.weights[feature];
}
export type CostPolicy = {
  revision: number;
  config: CostConfig;
  proposal: Record<string, number>;
  proposalActive: false;
  createdAt: Date;
  actor: string;
  reason: string;
};
import { tariff, pricingVersion } from "./ai-models";
export { sol, tariff } from "./ai-models";
export type Tokens = {
  input: number;
  cached: number;
  output: number;
  write30?: number;
  write12?: number;
  reasoningTokens?: number;
};
export function inputCeiling(bytes:number) {
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes * 2 + 4096 : Infinity;
}
export function budgetThreshold(cap:number,spent:number,levels:readonly number[]=[50,75,90,100]){
  return levels.reduce((max,p)=> spent*100>=cap*p ? Math.max(max,p) : max,0);
}
export function price(model: string, u: Tokens, version:string=pricingVersion) {
  const rate=tariff(model,version);
  if(!rate) return null;
  const { input, cached, output, write30 = 0, write12 = 0 } = u;
  const ordinary = input - cached - write30 - write12;
  if (
    ![input, cached, output, write30, write12, ordinary].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return null;
  // Billable image tokens are already included in input. Never add them again at settlement.
  const long = input > rate.longAt;
  const nano =
    (ordinary * rate.input + cached * rate.cached + write30 * rate.write30 + write12 * rate.write12) *
      (long ? rate.longInput : 1) +
    output * rate.output * (long ? rate.longOutput : 1);
  return Number.isSafeInteger(nano) ? nano / 1e9 : null;
}
// A separate text + image quote needs a verified billable token count per image.
export function imageQuote(model:string,textTokens:number,images:readonly (number|null)[],output:number) {
  if (!Number.isSafeInteger(textTokens) || textTokens < 0 || images.some(n=>n==null || !Number.isSafeInteger(n) || n<=0)) return null;
  const input=images.reduce<number>((total,n)=>total+n!,textTokens);
  return price(model,{input,cached:0,output});
}
export function costHold(model: string, bytes: number, maxOutput: number) {
  // Conservative admission ceiling for text + schema framing, 30m cache, no external tools.
  const n = inputCeiling(bytes);
  if(n > 922000 || !Number.isSafeInteger(maxOutput) || maxOutput <= 0 || maxOutput > 128000) return null;
  return price(model, { input: n, write30: n, cached: 0, output: maxOutput });
}
export function metered(usage: unknown) {
  if (!usage || typeof usage !== "object") return;
  const u = usage as {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
    input_tokens_details?: {
      cached_tokens?: number;
      cache_write_tokens?: number;
      cache_write_tokens_details?: {
        ttl_30m_tokens?: number;
        ttl_12h_tokens?: number;
      };
    };
    output_tokens_details?: { reasoning_tokens?: number };
  };
  const d = u.input_tokens_details;
  for (const part of [d, d?.cache_write_tokens_details, u.output_tokens_details]) {
    if (part != null && (typeof part !== "object" || Array.isArray(part))) return;
  }
  const write12 = d?.cache_write_tokens_details?.ttl_12h_tokens ?? 0;
  const write30 =
    d?.cache_write_tokens_details?.ttl_30m_tokens ??
    (d?.cache_write_tokens ?? 0) - write12;
  const result = {
    input: u.input_tokens!,
    output: u.output_tokens!,
    cached: d?.cached_tokens ?? 0,
    write30,
    write12,
    reasoningTokens: u.output_tokens_details?.reasoning_tokens ?? 0,
  };
  if (
    (u.total_tokens !== undefined && u.total_tokens !== result.input + result.output) ||
    result.reasoningTokens > result.output ||
    result.cached + write30 + write12 > result.input ||
    (d?.cache_write_tokens != null && d.cache_write_tokens !== write30 + write12) ||
    !Object.values(result).every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647,
    )
  )
    return;
  return result;
}
export function margin(revenue: number, cost: number) {
  return revenue > 0 ? (1 - cost / revenue) * 100 : null;
}
