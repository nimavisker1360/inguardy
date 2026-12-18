import { approvedPrice } from "../whop-core";
import { WhopClient, type Whop } from "@whop/sdk";
import type { Plan } from "@prisma/client";
import prisma from "@/lib/prisma";
import { periods, tiers, pricing, type Offer } from "@/lib/billing";
export const account = "biz_W57pgGnoTb2lLj";
export const provider = "whop";
export const environment = "production";
export function client(idempotencyKey?: string) {
  const token = process.env.WHOP_API_KEY;
  if (!token) throw Error("Whop unavailable");
  return new WhopClient({
    token,
    apiVersionDate: "2026-11-13-1",
    idempotencyKey,
    maxRetries: 1,
    timeoutInSeconds: 12,
  });
}
export function validOffer(p: Plan) {
  return (
    tiers.some((t) => t === p.tier) &&
    periods.some((d) => p.durationDays === d) &&
    p.slug === p.tier + "_" + p.durationDays + "D" &&
    p.priceUSDT.gt(0) &&
    !!p.whopProduct &&
    !!p.whopVariant
  );
}
export function mismatch(p: Plan, v: Whop.Plan) {
  if (
    !validOffer(p) ||
    v.id !== p.whopVariant ||
    v.account?.id !== account ||
    v.product?.id !== p.whopProduct
  )
    return "Account, product or variant mismatch";
  if (
    v.billing_type !== "one_time" ||
    v.renewal_price ||
    v.billing_period ||
    v.trial_period_days ||
    v.split_pay_required_payments ||
    v.expiration_days !== p.durationDays
  )
    return "Billing type or expiration mismatch";
  if (
    v.visibility !== "visible" ||
    v.release_method !== "buy_now" ||
    (!v.unlimited_stock && !v.stock) ||
    v.allow_multiple_quantity
  )
    return "Unavailable, archived or multiple quantities";
  if (
    Number(p.priceUSDT) !== approvedPrice(p.tier, p.durationDays) ||
    v.currency !== "usd" ||
    !p.priceUSDT.eq(v.initial_price) ||
    v.initial_price_due?.currency !== "usd" ||
    !p.priceUSDT.eq(v.initial_price_due.amount)
  )
    return "Whop price: " + v.initial_price + " " + v.currency;
  return null;
}
export async function verifyOffer(p: Plan, c = client()) {
  const products = [];
  for await (const product of await c.products.list({
    account_id: account,
    first: 100,
  }))
    if (
      product.id === p.whopProduct &&
      product.account?.id === account &&
      product.visibility === "visible"
    )
      products.push(product);
  if (products.length !== 1)
    return { syncError: "Product missing or inactive", methods: [] };
  const matches = [];
  for await (const v of await c.plans.list({ account_id: account, first: 100 }))
    if (
      v.product?.id === p.whopProduct &&
      v.expiration_days === p.durationDays &&
      v.visibility === "visible"
    )
      matches.push(v.id);
  if (matches.length !== 1 || matches[0] !== p.whopVariant)
    return {
      syncError: "Variant missing, duplicate or wrong expiration",
      methods: [],
    };
  const v = await c.plans.retrieve({ id: matches[0] });
  const config = v.effective_payment_method_configuration;
  const methods = (config?.enabled ?? []).filter(
    (x) => !config?.disabled?.includes(x),
  );
  return { syncError: mismatch(p, v), methods };
}
export async function syncOne(plan: Plan) {
  const result = await verifyOffer(plan).catch(() => ({
    syncError: "Could not verify Whop catalog",
    methods: [],
  }));
  const updated = await prisma.plan.updateMany({
    where: { id: plan.id, updatedAt: plan.updatedAt },
    data: { ...result, syncAt: new Date() },
  });
  return updated.count === 1 && !result.syncError;
}
export async function syncCatalog() {
  const plans = await prisma.plan.findMany({ where: { tier: { not: null } } });
  let count = 0;
  for (const plan of plans) if (await syncOne(plan)) count++;
  return count;
}
export function offerRows() {
  return prisma.plan.findMany({
    where: { tier: { not: null } },
    orderBy: [{ displayOrder: "asc" }, { durationDays: "asc" }],
  });
}
export async function offers(rows?: Plan[]): Promise<Offer[]> {
  const plans = rows ?? await offerRows();
  return plans.filter(validOffer).map((p) => ({
    slug: p.slug,
    name: p.name,
    tier: p.tier!,
    durationDays: p.durationDays,
    price: Number(p.priceUSDT),
    methods: p.methods,
    popular: p.popular,
    enabled:
      !!p.syncAt &&
      !p.syncError &&
      p.isActive &&
      Number(p.priceUSDT) === approvedPrice(p.tier, p.durationDays),
    ...pricing(
      Number(p.priceUSDT),
      p.durationDays,
      Number(
        plans.find((x) => x.tier === p.tier && x.durationDays === 30)
          ?.priceUSDT ?? 0,
      ),
    ),
  }));
}
