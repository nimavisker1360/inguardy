import { Prisma, type CheckoutAttempt } from "@prisma/client";
import { parse, isLosslessNumber } from "lossless-json";
import { setTimeout as sleep } from "node:timers/promises";
import { PaymentError, type Config } from "./config";

export type Payload = Record<string, unknown>;
export function object(x: unknown): Payload {
  if (!x || typeof x !== "object" || Array.isArray(x) || isLosslessNumber(x))
    throw new PaymentError("invalid_response");
  return x as Payload;
}
export function scalar(x: unknown) {
  return typeof x === "string" || isLosslessNumber(x) ? String(x) : "";
}
export function paymentId(x: unknown) {
  const id = scalar(x);
  if (!/^\d{1,64}$/.test(id)) throw new PaymentError("invalid_id");
  return id;
}
export function money(x: unknown) {
  const s = scalar(x);
  if (!/^\d{1,18}(\.\d{1,18})?([eE][+-]?\d{1,2})?$/.test(s))
    throw new PaymentError("invalid_amount");
  const value = new Prisma.Decimal(s);
  if (value.decimalPlaces() > 18 || value.gte("1e18"))
    throw new PaymentError("invalid_amount");
  return value;
}
export const reference = (a: Pick<CheckoutAttempt, "id" | "orderId">) =>
  a.orderId + "_" + a.id;
let cooldown = 0;
let nextCreation = 0;
async function api(c: Config, path: string, body?: string): Promise<Payload> {
  for (let i = 0; i < 2; i++) {
    if (Date.now() < cooldown) throw new PaymentError("rate_limit", 429);
    try {
      const res = await fetch(c.base + path, {
        method: body ? "POST" : "GET",
        headers: { "x-api-key": c.apiKey, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
        redirect: "error",
      });
      if (res.status === 429) {
        cooldown =
          Date.now() +
          1000 *
            Math.min(
              300,
              Math.max(10, Number(res.headers.get("retry-after")) || 30),
            );
        throw new PaymentError("rate_limit", 429);
      }
      if (!res.ok) throw new PaymentError("provider_error", res.status);
      return object(parse(await res.text()));
    } catch (error) {
      if (body || i || (error instanceof PaymentError && error.status < 500))
        throw error instanceof PaymentError
          ? error
          : new PaymentError("unavailable", 503);
      await sleep(300);
    }
  }
  throw new PaymentError("unavailable", 503);
}
export async function preflight(c: Config, total: Prisma.Decimal) {
  if ((await api(c, "/status")).message !== "OK")
    throw new PaymentError("unavailable", 503);
  for (const url of ["/currencies?fixed_rate=" + c.fixed, "/merchant/coins"]) {
    const data = await api(c, url);
    const coins = data.currencies ?? data.selectedCurrencies;
    if (
      !Array.isArray(coins) ||
      !coins.some(
        (x) =>
          String(x?.code ?? x?.currency ?? x).toLowerCase() === "usdttrc20",
      )
    )
      throw new PaymentError("unsupported", 422);
  }
  const min = await api(
    c,
    "/min-amount?currency_from=usdttrc20&fiat_equivalent=usd&is_fixed_rate=" +
      c.fixed,
  );
  if (
    min.currency_from !== "usdttrc20" ||
    money(min.fiat_equivalent).lte(0) ||
    money(min.fiat_equivalent).gt(total) ||
    money(min.min_amount).lte(0)
  )
    throw new PaymentError("minimum", 422);
  return money(min.min_amount);
}
export function createRemote(
  c: Config,
  a: CheckoutAttempt,
  total: Prisma.Decimal,
) {
  const options = {
    price_currency: "usd",
    pay_currency: "usdttrc20",
    order_id: reference(a),
    order_description: "Inguardy Subscription",
    ipn_callback_url: c.callback,
    is_fixed_rate: a.fixedRate,
    ...(c.environment === "sandbox" ? { case: "success" } : {}),
  };
  // Serialize the validated decimal as a JSON number without converting to binary float.
  const slot = Math.max(Date.now(), nextCreation);
  nextCreation = slot + 350;
  return sleep(slot - Date.now()).then(() =>
    api(
      c,
      "/payment",
      '{"price_amount":' +
        total.toFixed(2) +
        "," +
        JSON.stringify(options).slice(1),
    ),
  );
}
export function lookup(c: Config, id: string) {
  return api(c, "/payment/" + paymentId(id));
}

// Merchant readiness is read-only. Never create a payment to test credentials.
export async function checkMerchant(c: Config, usd: Prisma.Decimal) {
  const minimum = await preflight(c, usd);
  const quote = await api(
    c,
    "/estimate?amount=" +
      usd.toFixed(2) +
      "&currency_from=usd&currency_to=usdttrc20",
  );
  if (
    quote.currency_from !== "usd" ||
    quote.currency_to !== "usdttrc20" ||
    !money(quote.amount_from).eq(usd) ||
    money(quote.estimated_amount).lt(minimum)
  )
    throw new PaymentError("invalid_estimate");
  return {
    minimumUSDT: minimum.toFixed(),
    estimateUSDT: money(quote.estimated_amount).toFixed(),
    priceUSD: usd.toFixed(2),
  };
}
