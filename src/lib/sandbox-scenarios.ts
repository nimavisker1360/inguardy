export const scenarios = [
  "Successful Payment",
  "Declined Payment",
  "Cancelled Payment",
  "Expired Checkout",
  "Delayed Webhook",
  "Duplicate Webhook",
  "Full Refund",
  "Partial Refund",
  "Subscription Expiration",
  "Plan Upgrade",
  "Early Renewal",
  "Payment Dispute",
  "Insufficient Funds",
  "Payment Retry",
  "Concurrent Checkout",
] as const;
export const adjustments = [
  "Full Refund",
  "Partial Refund",
  "Payment Dispute",
  "Dispute Won",
  "Dispute Lost",
  "Duplicate Refund",
] as const;
export type Scenario =
  (typeof scenarios)[number] | (typeof adjustments)[number];
export const suite = [
  ...scenarios,
  "Refund future renewal",
  "Refund after upgrade",
  "Refund expired term",
  "Duplicate Refund",
  "Dispute Won",
  "Dispute Lost",
  "Credit reset chain",
  "Replay upgrade ×10",
  "Failed upgrade",
  "Expiry gap",
] as const;
export type TestName = (typeof suite)[number];

export const chains = [
  "Full Refund → Duplicate Refund",
  "Payment Dispute → Dispute Won",
  "Payment Dispute → Dispute Lost",
] as const;
export const missingRefund =
  "This payment must be refunded before a duplicate refund can be simulated.";
export const ignoredRefund =
  "Duplicate refund ignored. No additional changes were made.";
export type Manual = Scenario | (typeof chains)[number];
export const targeted = (x: string) =>
  x === "Duplicate Webhook" ||
  adjustments.some((a) => a === x) ||
  chains.some((a) => a === x);
export function unavailable(
  x: string,
  p?: {
    status: string;
    refund: number;
    hasRefund: number;
    hasSuccess: number;
    resolution: string | null;
    started: number | null;
    payment: string | null;
    paid: number;
  },
) {
  if (!targeted(x)) return "";
  if (!p?.started || !p.payment) return "Choose a confirmed payment first.";
  if (x === "Duplicate Refund")
    return !p.refund
      ? missingRefund
      : !p.hasRefund
        ? "No processed refund event exists for this payment."
        : !["partial", "refunded"].includes(p.status)
          ? "Resolve the dispute first."
          : "";
  if (x === "Duplicate Webhook")
    return p.hasSuccess && ["paid", "partial"].includes(p.status)
      ? ""
      : "Select a paid transaction with a confirmed webhook.";
  if (x === "Dispute Won" || x === "Dispute Lost")
    return p.status === "disputed" && !p.resolution
      ? ""
      : "An unresolved dispute is required.";
  if (p.status === "refunded" || p.paid <= p.refund)
    return "No remaining refundable amount.";
  if (!["partial", "paid"].includes(p.status))
    return "Resolve the dispute before further changes.";
  if (x.startsWith("Payment Dispute") && p.resolution)
    return "This dispute has already been resolved.";
  if (x === "Partial Refund" && (p.refund > 0 || p.paid < 2))
    return "Use Refund Remaining Amount.";
  return "";
}
export type Snapshot = {
  status: string;
  refunded: number;
  credit: number;
  start: number | null;
  expires: number | null;
  periodEnd: number | null;
  end: number | null;
  remaining: number;
  scheduled: number;
  resolution: string | null;
};
export type Comparison = {
  before: Snapshot;
  after: Snapshot;
  payment: string;
  scenario: string;
  preview: boolean;
};
