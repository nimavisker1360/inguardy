import { day } from "@/lib/billing";
export const prices = {
  COACH: { 30: 49, 90: 129, 180: 239, 365: 419 },
  FULL_PATH: { 30: 149, 90: 399, 180: 749, 365: 1299 },
} as const;
export function approvedPrice(tier: string | null, days: number) {
  if (tier !== "COACH" && tier !== "FULL_PATH") return null;
  return prices[tier][days as keyof typeof prices.COACH] ?? null;
}
export type CreditTerm = {
  launch: string;
  price: number;
  refund: number;
  started: number;
  expires: number;
};
export const windowMs = 30 * 60 * 1000;
// Accumulate on a common denominator and round once. Credit excludes tax.
export function prorate(terms: CreditTerm[], now: number) {
  const unit = BigInt(26280) * BigInt(day);
  let numerator = BigInt(0),
    credit = 0;
  const items = terms.map((t) => {
    const net = Math.max(0, Math.round(t.price * 100) - t.refund),
      length = t.expires - t.started;
    if (
      !Number.isSafeInteger(net) ||
      !Number.isSafeInteger(length) ||
      length <= 0 ||
      t.refund < 0
    )
      throw Error("Invalid credit basis");
    numerator +=
      (BigInt(net) *
        BigInt(Math.max(0, Math.min(length, t.expires - now))) *
        unit) /
      BigInt(length);
    const rounded = Number((numerator + unit / BigInt(2)) / unit),
      cents = rounded - credit;
    credit = rounded;
    return { launch: t.launch, cents, refund: t.refund };
  });
  return { credit, replaces: credit ? items.map((t) => t.launch) : [], items };
}
export function upgradeVariant(product: string, days: number, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0)
    throw Error("Invalid upgrade quote");
  return {
    product_id: product,
    billing_type: "one_time" as const,
    currency: "usd",
    initial_price: amount / 100,
    expiration_days: days,
    visibility: "hidden" as const,
    title: "Full Path upgrade · " + days + " days",
    stock: 1,
    unlimited_stock: false,
    force_create_new_plan: true,
  };
}
export function nextPeriod(
  paid: number,
  previousEnd: number | null,
  days: number,
) {
  const start = Math.max(paid, previousEnd ?? 0);
  return { start, end: start + days * day };
}
export function refundCursor(at: number, starts: number) {
  return Math.max(at, starts);
}
export function usdCents(m?: { currency: string; amount: string } | null) {
  if (m?.currency !== "usd" || !/^\d+(\.\d{1,2})?$/.test(m.amount)) return null;
  const n = Math.round(Number(m.amount) * 100);
  return Number.isSafeInteger(n) ? n : null;
}
