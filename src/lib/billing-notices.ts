const events: Record<string, [string, string]> = {
  paid: ["Payment successful", "پرداخت موفق"],
  activated: ["Subscription activated", "اشتراک فعال شد"],
  renewed: ["Subscription renewed", "اشتراک تمدید شد"],
  upgraded: ["Plan upgraded", "پلن ارتقا یافت"],
  failed: ["Payment failed", "پرداخت ناموفق"],
  refunded: ["Payment refunded", "مبلغ برگشت داده شد"],
  partial_refund: ["Partial refund", "بازپرداخت جزئی"],
  expired: ["Subscription expired", "اشتراک منقضی شد"],
  "7": ["Your subscription expires in 7 days", "۷ روز تا پایان اشتراک"],
  "3": ["Your subscription expires in 3 days", "۳ روز تا پایان اشتراک"],
  "1": ["Your subscription expires tomorrow", "اشتراک فردا به پایان می‌رسد"],
};
export function noticeText(kind: string, fa = false) {
  return events[kind]?.[fa ? 1 : 0] ?? kind;
}
