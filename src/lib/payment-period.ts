export const PAID_SUBSCRIPTION_STATUSES = ["ACTIVE", "MANUAL"] as const;

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
