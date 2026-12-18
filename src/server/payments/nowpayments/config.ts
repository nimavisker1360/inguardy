import { getConfiguredSiteUrl } from "@/lib/deployment-url";

export const provider = "NOWPAYMENTS";
export const ipnPath = "/api/payments/nowpayments/ipn";
export class PaymentError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}

export function configuration() {
  const e = process.env;
  const environment = e.NOWPAYMENTS_ENV || "sandbox";
  const apiKey = e.NOWPAYMENTS_API_KEY?.trim();
  const secret = e.NOWPAYMENTS_IPN_SECRET?.trim();
  if (
    !apiKey ||
    !secret ||
    apiKey === secret ||
    !["sandbox", "production"].includes(environment)
  )
    return null;
  const sandbox = environment === "sandbox";
  // Never forward private credentials to an arbitrary URL or across environments.
  const base = sandbox
    ? "https://api-sandbox.nowpayments.io/v1"
    : "https://api.nowpayments.io/v1";
  const configuredBase = e.NOWPAYMENTS_API_BASE_URL?.trim().replace(/\/+$/, "");
  if (configuredBase && configuredBase !== base) return null;
  try {
    const site = new URL(getConfiguredSiteUrl());
    const live = (u: URL) => /^(www\.)?inguardy\.com\.?$/i.test(u.hostname);
    if (sandbox && (process.env.NODE_ENV === "production" || live(site)))
      return null;
    if (
      !sandbox &&
      (process.env.NODE_ENV !== "production" ||
        !live(site) ||
        site.protocol !== "https:")
    )
      return null;
    const callback =
      e.NOWPAYMENTS_IPN_CALLBACK_URL?.trim() || site.origin + ipnPath;
    const validCallback = (() => {
      try {
        const u = new URL(callback);
        return (
          u.protocol === "https:" &&
          callback === u.origin + ipnPath &&
          (sandbox ? !live(u) : u.origin === site.origin)
        );
      } catch {
        return false;
      }
    })();
    const fixed = e.NOWPAYMENTS_FIXED_RATE ?? "true";
    const enabled =
      e.NOWPAYMENTS_ENABLED === "true" &&
      validCallback &&
      (e.NOWPAYMENTS_PAY_CURRENCY ?? "usdttrc20") === "usdttrc20" &&
      (e.NOWPAYMENTS_PRICE_CURRENCY ?? "usd") === "usd" &&
      ["true", "false"].includes(fixed);
    return {
      environment,
      apiKey,
      secret,
      enabled,
      callback,
      fixed: fixed === "true",
      base,
    };
  } catch {
    return null;
  }
}
export type Config = NonNullable<ReturnType<typeof configuration>>;
