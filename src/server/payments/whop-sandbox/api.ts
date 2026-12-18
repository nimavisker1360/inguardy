import { upgradeVariant } from "../whop-core";
import { randomUUID } from "node:crypto";
import type { Whop } from "@whop/sdk";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { periods, tiers } from "@/lib/billing";
import catalog from "./catalog.json";

export const options = tiers.flatMap((tier) =>
  periods.map((days) => ({
    tier,
    days,
    slug: tier + "_" + days + "D",
    product: catalog[tier].product,
    variant: catalog[tier].plans[days],
  })),
);
export type Quote = (typeof options)[number] & { price: number };
export class SandboxError extends Error {}
export class SandboxPlanMismatch extends SandboxError {
  constructor(public readonly slug: string) {
    super("Sandbox plan mismatch for " + slug);
  }
}
export function configuration() {
  const e = process.env,
    key = e.WHOP_SANDBOX_API_KEY?.trim(),
    company = e.WHOP_SANDBOX_COMPANY_ID?.trim(),
    secret = e.WHOP_SANDBOX_WEBHOOK_SECRET?.trim();
  if (
    e.WHOP_SANDBOX_ENABLED !== "true" ||
    !key ||
    !secret ||
    !company ||
    !/^biz_[a-zA-Z0-9]+$/.test(company) ||
    key === secret ||
    [e.WHOP_API_KEY, e.WHOP_WEBHOOK_SECRET].some(
      (x) => x && [key, secret].includes(x.trim()),
    )
  )
    return null;
  return { company, key, secret };
}
export function settings() {
  const s = configuration();
  if (!s) throw new SandboxError("Sandbox configuration unavailable");
  return s;
}
export function message(e: unknown) {
  return e instanceof SandboxError ? e.message : "Sandbox request unavailable";
}
const api = "https://sandbox-api.whop.com/api/v1/";
async function request<T>(
  path: string,
  body?: object,
  id?: string,
): Promise<T> {
  const { key } = settings();
  const res = await fetch(api + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: "Bearer " + key,
      "Api-Version-Date": "2026-11-13-1",
      "Content-Type": "application/json",
      ...(id ? { "Idempotency-Key": id } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    if (res.status === 403 && body) {
      const data = await res.json().catch(() => null);
      if (
        String(data?.error?.message).includes("checkout_configuration:create")
      )
        throw new SandboxError("Missing checkout_configuration:create");
    }
    throw new SandboxError("Sandbox API returned HTTP " + res.status);
  }
  return res.json();
}
export async function verify(q: Quote) {
  const v = await request<Whop.Plan>("plans/" + q.variant);
  const methods = v.effective_payment_method_configuration;
  if (
    v.account?.id !== settings().company ||
    v.product?.id !== q.product ||
    v.id !== q.variant ||
    v.currency !== "usd" ||
    v.initial_price !== q.price ||
    v.initial_price_due?.currency !== "usd" ||
    Number(v.initial_price_due.amount) !== q.price ||
    v.billing_type !== "one_time" ||
    v.expiration_days !== q.days ||
    v.renewal_price ||
    v.billing_period ||
    v.trial_period_days ||
    v.allow_multiple_quantity ||
    v.release_method !== "buy_now" ||
    v.visibility === "archived" ||
    (!v.unlimited_stock && !v.stock) ||
    !methods?.enabled?.includes("card") ||
    methods.disabled?.includes("card") ||
    v.purchase_url?.replace(/\/$/, "") !==
      "https://sandbox.whop.com/checkout/" + q.variant
  )
    throw new SandboxPlanMismatch(q.slug);
}
export async function checkConnection(quotes: Quote[]) {
  const missing = options.find((o) => !quotes.some((q) => q.slug === o.slug));
  if (missing) throw new SandboxPlanMismatch(missing.slug);
  await request("payments?first=1&account_id=" + settings().company);
  await Promise.all(quotes.map(verify));
}
export async function createSession(
  q: Quote,
  origin: "admin" | "personal" = "admin",
  reservation?: { id: string; credit: number },
) {
  await verify(q);
  const credit = reservation?.credit ?? 0;
  const price = (Math.round(q.price * 100) - credit) / 100;
  if (
    !Number.isSafeInteger(credit) ||
    credit < 0 ||
    price <= 0 ||
    (credit && q.tier !== "FULL_PATH")
  )
    throw new SandboxError("Invalid upgrade");
  const id = reservation?.id ?? randomUUID(),
    account_id = settings().company;
  const c = await request<Whop.CheckoutConfiguration>(
    "checkout_configurations",
    {
      account_id,
      ...(credit
        ? {
            variant: {
              ...upgradeVariant(q.product, q.days, Math.round(price * 100)),
              description: "SANDBOX MODE — NO REAL MONEY",
            },
          }
        : { variant_id: q.variant }),
      mode: "payment",
      payment_method_configuration: {
        enabled: ["card"],
        disabled: [],
        include_platform_defaults: false,
      },
      metadata: { inguardy_sandbox: id },
      redirect_url:
        getConfiguredSiteUrl() +
        (origin === "personal"
          ? "/premium?days=" + q.days + "&returned=1&launch=" + id
          : "/admin/payments/whop-sandbox?returned=1"),
    },
    id,
  );
  const v = c.variant;
  if (
    !/^ch_[a-zA-Z0-9_-]+$/.test(c.id) ||
    c.account_id !== account_id ||
    (c.metadata?.inguardy_sandbox != null &&
      c.metadata.inguardy_sandbox !== id) ||
    !v ||
    (credit ? !/^plan_[a-zA-Z0-9]+$/.test(v.id) : v.id !== q.variant) ||
    v.billing_type !== "one_time" ||
    v.currency !== "usd" ||
    v.initial_price !== price ||
    v.expiration_days !== q.days ||
    c.purchase_url?.replace(/\/$/, "") !==
      "https://sandbox.whop.com/checkout/" + c.id
  )
    throw new SandboxError("Untrusted Sandbox checkout response");
  if (credit) {
    const inline = await request<Whop.Plan>("plans/" + v.id);
    if (
      inline.account?.id !== account_id ||
      inline.product?.id !== q.product ||
      inline.id !== v.id ||
      inline.currency !== "usd" ||
      inline.initial_price !== price ||
      inline.expiration_days !== q.days ||
      inline.billing_type !== "one_time" ||
      inline.visibility !== "hidden"
    )
      throw new SandboxError("Untrusted Sandbox upgrade");
  }
  return { id, session: c.id, url: c.purchase_url, variant: v.id };
}
export async function receipt(id: string) {
  if (!/^pay_[a-zA-Z0-9_-]{1,150}$/.test(id))
    throw new SandboxError("Invalid payment reference");
  return request<Whop.Payment>("payments/" + id);
}
