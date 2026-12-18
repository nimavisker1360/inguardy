import { z } from "zod";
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
export const costConfig = z.strictObject({
  weights: z.record(key, z.number().int().min(1).max(1000)),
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
export type CostPolicy = {
  revision: number;
  config: CostConfig;
  proposal: Record<string, number>;
  proposalActive: false;
  createdAt: Date;
  actor: string;
  reason: string;
};
export const sol = "gpt-6.2-sol";
export type Tokens = {
  input: number;
  cached: number;
  output: number;
  write30?: number;
  write12?: number;
  reasoningTokens?: number;
};
// Only internally priced model families are admitted. All rates are nano-USD/token.
const tariffs = [{
  matches: /^gpt-6\.2-sol(?:-\d{4}-\d\d-\d\d)?$/,
  input:2000, cached:100, write30:2500, write12:5000, output:10000,
  longAt:272000, longInput:2, longOutput:1.5,
}];
export const tariff = (model:string) => tariffs.find(t=>t.matches.test(model));
export function inputCeiling(bytes:number) {
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes * 2 + 4096 : Infinity;
}
export function budgetThreshold(cap:number,spent:number,levels:readonly number[]=[50,75,90,100]){
  return levels.reduce((max,p)=> spent*100>=cap*p ? Math.max(max,p) : max,0);
}
export function price(model: string, u: Tokens) {
  const rate=tariff(model);
  if(!rate) return null;
  const { input, cached, output, write30 = 0, write12 = 0 } = u;
  const ordinary = input - cached - write30 - write12;
  if (
    ![input, cached, output, write30, write12, ordinary].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return null;
  // Standard text rates verified 2026-12-17. Reads, writes and ordinary input are disjoint.
  const long = input > rate.longAt;
  const nano =
    (ordinary * rate.input + cached * rate.cached + write30 * rate.write30 + write12 * rate.write12) *
      (long ? rate.longInput : 1) +
    output * rate.output * (long ? rate.longOutput : 1);
  return Number.isSafeInteger(nano) ? nano / 1e9 : null;
}
export function costHold(model: string, bytes: number, maxOutput: number) {
  // Conservative admission ceiling for text + schema framing, 30m cache, no external tools.
  const n = inputCeiling(bytes);
  if(n > 922000 || !Number.isSafeInteger(maxOutput) || maxOutput <= 0) return null;
  return price(model, { input: n, write30: n, cached: 0, output: maxOutput });
}
export function metered(usage: unknown) {
  if (!usage || typeof usage !== "object") return;
  const u = usage as {
    input_tokens?: number;
    output_tokens?: number;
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
