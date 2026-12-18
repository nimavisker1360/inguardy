import { createHash } from "node:crypto";
import { decodeBase58 } from "ethers";
import type { CheckoutAttempt, CheckoutOrder, Prisma } from "@prisma/client";
import { money, paymentId, reference, scalar, type Payload } from "./client";
import { provider, PaymentError, type Config } from "./config";

export const statuses = [
  "waiting",
  "confirming",
  "confirmed",
  "sending",
  "partially_paid",
  "finished",
  "expired",
  "failed",
  "refunded",
];
export type Attempt = CheckoutAttempt & { order: CheckoutOrder };
function addressValid(s: string) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return false;
  const raw = Buffer.from(decodeBase58(s).toString(16), "hex");
  const hash = (b: Buffer) => createHash("sha256").update(b).digest();
  return (
    raw.length === 25 &&
    raw[0] === 65 &&
    raw.subarray(21).equals(hash(hash(raw.subarray(0, 21))).subarray(0, 4))
  );
}
export function evidence(p: Payload) {
  const hash = scalar(p.payin_hash ?? p.payin_tx_hash ?? p.transaction_hash);
  const status = scalar(p.payment_status);
  return {
    providerStatus: /^[\w-]{1,64}$/.test(status) ? status : "unknown",
    txHash: /^[\da-f]{64}$/i.test(hash) ? hash : undefined,
    invoiceId: /^\d{1,64}$/.test(scalar(p.invoice_id))
      ? scalar(p.invoice_id)
      : undefined,
  };
}
function expiry(p: Payload) {
  for (const x of [
    p.expiration_date,
    p.valid_until,
    p.expiration_estimate_date,
  ]) {
    if (
      typeof x === "string" &&
      /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(x) &&
      Number.isFinite(Date.parse(x))
    )
      return new Date(x);
  }
  return null;
}
export function verify(
  a: Attempt,
  p: Payload,
  c: Config,
  now: Date,
  minimum?: Prisma.Decimal,
) {
  const status = evidence(p).providerStatus;
  const expected = money(p.pay_amount);
  const paid = p.actually_paid == null ? null : money(p.actually_paid);
  const network = scalar(p.network).toLowerCase();
  const address = scalar(p.pay_address);
  const expiresAt = a.expiresAt ?? expiry(p);
  const detected =
    ["confirming", "confirmed", "sending", "finished"].includes(status) ||
    !!paid?.gt(0);
  const detectedAt = a.detectedAt ?? (detected ? now : null);
  const values = {
    ...evidence(p),
    expected,
    paid: paid ?? a.paid,
    address,
    expiresAt,
    detectedAt,
  };
  function check() {
    if (
      a.provider !== provider ||
      a.environment !== c.environment ||
      !a.providerId ||
      paymentId(p.payment_id) !== a.providerId ||
      p.order_id !== reference(a)
    )
      return "identity";
    if (
      a.order.currency !== "usd" ||
      p.price_currency !== "usd" ||
      !money(p.price_amount).eq(a.order.total)
    )
      return "price";
    if (
      a.payCurrency !== "usdttrc20" ||
      p.pay_currency !== "usdttrc20" ||
      a.network !== "TRC20" ||
      (p.network != null && !["trx", "tron", "trc20"].includes(network)) ||
      p.payin_extra_id
    )
      return "network";
    if (
      !addressValid(address) ||
      (a.address && address !== a.address) ||
      address === process.env.USDT_WALLET_TRC20?.trim()
    )
      return "address";
    if (
      [p.is_fixed_rate, p.fixed_rate].some(
        (x) => x != null && x !== a.fixedRate,
      )
    )
      return "rate";
    if (
      expected.lte(0) ||
      expected.decimalPlaces() > 6 ||
      minimum?.gt(expected) ||
      (a.expected && !expected.eq(a.expected))
    )
      return "quote";
    if (!statuses.includes(status)) return "unknown_status";
    if (status === "refunded") return "refunded";
    if (status === "waiting" && paid?.gt(0)) return "unexpected_funds";
    if (paid?.gt(expected)) return "overpaid";
    if (status === "finished" && (!paid || !paid.eq(expected)))
      return "underpaid";
    if (
      detectedAt &&
      (["expired", "failed"].includes(a.status) ||
        ["expired", "failed"].includes(status) ||
        (expiresAt && detectedAt > expiresAt))
    )
      return "late";
    if (a.order.fulfilledBy && a.order.fulfilledBy !== a.id && detected)
      return "duplicate";
    if (
      a.review &&
      ![
        "awaiting_id",
        "retry",
        "unavailable",
        "rate_limit",
        "provider_error",
        "stuck",
      ].includes(a.review)
    )
      return a.review;
    return null;
  }
  const review = check();
  return { values, status, review };
}
export function reason(e: unknown) {
  return e instanceof PaymentError ? e.code : "invalid_response";
}
