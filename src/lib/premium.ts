import { z } from "zod";
import { guideSchema } from "./plan-guide";
import { periods, tiers } from "./billing";

export function duration(value: string | null | undefined) {
  return periods.find((days) => String(days) === value) ?? 180;
}

// Intl currency style only accepts three-letter identifiers. Preserve the unit
// of a crypto receipt, including when its dollar value is unknown.
export function formatAmount(
  value: number | null,
  unit: string | null,
  fa = false,
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const code = unit?.trim().toUpperCase() ?? "";
  const locale = fa ? "fa-IR" : "en-US";
  const minimumFractionDigits = Number.isInteger(value) ? 0 : 2;
  if (/^[A-Z]{3}$/.test(code) && code !== "BTC" && code !== "ETH") {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits,
    }).format(value);
  }
  const amount = new Intl.NumberFormat(locale, {
    minimumFractionDigits,
    maximumFractionDigits: 12,
  }).format(value);
  return amount + " " + (/^[A-Z0-9._-]{1,20}$/.test(code) ? code : "—");
}

const instant = z.iso.datetime({ offset: true });
const amount = z.number().nonnegative();
const offer = z
  .object({
    slug: z.string(),
    name: z.string().min(1),
    tier: z.enum(tiers),
    durationDays: z.literal(periods),
    price: amount,
    monthly: amount,
    savings: amount,
    percent: amount,
    methods: z
      .array(z.string())
      .nullish()
      .transform((items) => items ?? []),
    popular: z.boolean(),
    enabled: z.boolean(),
    expires: instant.optional(),
    credit: amount.optional(),
    difference: amount.optional(),
  })
  .refine(
    (p) =>
      p.slug === p.tier + "_" + p.durationDays + "D" &&
      (p.credit === undefined || p.difference !== undefined),
  );
import { detailsSchema } from "./receipt-details";
const receipt = z.object({
  details: detailsSchema.optional(),
  id: z.string(),
  provider: z.string(),
  status: z.string(),
  amount: z.number().nullable(),
  currency: z
    .string()
    .nullish()
    .transform((s) => s ?? null),
  name: z.string(),
  date: instant,
});
const catalog = z.object({
  member: z
    .object({
      features: z.array(z.string()),
      runs: z
        .object({
          used: amount,
          limit: amount.nullable(),
          remaining: amount.nullable(),
          next: instant.nullable(),
        })
        .nullable(),
      learning: z.object({ completed: amount, total: amount }),
    })
    .nullish(),
  guide: guideSchema.optional(),
  enabled: z.boolean(),
  plans: z.array(offer),
  videos: z.number().int().nonnegative(),
  serverTime: instant.optional(),
  expired: z.union([instant, z.literal(false)]).nullish(),
  current: z
    .object({
      tier: z.enum(tiers).nullish(),
      plan: z.string().min(1),
      status: z.string(),
      start: instant,
      periodEnd: instant.optional(),
      remainingDays: z.number().int().nonnegative().optional(),
      renewals: z.number().int().nonnegative().optional(),
      end: instant,
    })
    .refine((s) => Date.parse(s.end) > Date.parse(s.start))
    .nullish(),
  scheduled: z.object({ name: z.string(), start: instant }).nullish(),
  receipts: z.array(receipt).nullish(),
  notices: z
    .array(z.object({ id: z.string(), kind: z.string(), dueAt: instant }))
    .nullish(),
});
export type BillingState = z.infer<typeof catalog>;
export function readBilling(raw: unknown, account: boolean): BillingState {
  if (z.object({ enabled: z.literal(false) }).safeParse(raw).success)
    return { enabled: false, plans: [], videos: 0 };
  const data = catalog.parse(raw);
  if (account && (!data.serverTime || data.current === undefined))
    throw Error("Missing account state");
  if (new Set(data.plans.map((p) => p.slug)).size !== data.plans.length)
    throw Error("Duplicate offer");
  return data;
}
export const checkoutSession = z
  .object({
    orderId: z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/),
    sessionId: z.string().regex(/^ch_[a-zA-Z0-9_-]{1,190}$/),
    purchaseUrl: z.string(),
  })
  .refine(
    (s) => s.purchaseUrl === "https://whop.com/checkout/" + s.sessionId + "/",
  );
