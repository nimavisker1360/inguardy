export const periods = [30, 90, 180, 365] as const;
export const tiers = ["COACH", "FULL_PATH"] as const;
export type Tier = (typeof tiers)[number];
export function whopEnabled() {
  return process.env.WHOP_ENABLED === "true";
}
export function requestedTerm(plan?: string | null, days?: string | null) {
  for (const tier of tiers) for (const term of periods)
    if (plan === tier + "_" + term + "D") return { tier, days: term };
  return { tier: undefined, days: periods.find(d => String(d) === days) };
}
export const day = 86400000;
export function pricing(price: number, days: number, base: number) {
  const months = days === 365 ? 12 : days / 30;
  const savings = Math.max(0, Math.round((base * months - price) * 100) / 100);
  return {
    monthly: price / months,
    savings,
    percent: base ? Math.round((100 * savings) / (base * months)) : 0,
  };
}
export type Offer = {
  slug: string;
  name: string;
  tier: string;
  durationDays: number;
  price: number;
  methods: string[];
  popular: boolean;
  enabled: boolean;
  monthly: number;
  savings: number;
  percent: number;
  credit?: number;
  difference?: number;
  expires?: string;
};
export const features = [
  "AI Coach",
  "Trade Review",
  "AI Assistant",
  "Trade Chat",
  "Create with AI",
  "AI Backtest",
  "Backtest Report",
  "Market Radar",
  "Market Zones",
  "Weekly Report",
  "Discipline Coach",
  "Other",
] as const;
