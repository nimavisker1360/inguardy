const messages: Record<string, [string, string]> = {
  creating: [
    "Processing · Please wait before retrying.",
    "در حال پردازش · لطفاً پیش از تلاش مجدد صبر کنید.",
  ],
  partial_refund: [
    "Partially refunded · Check your receipt.",
    "بازپرداخت جزئی · رسید را بررسی کنید.",
  ],
  pending: [
    "Pending · Resume checkout or cancel this order.",
    "در انتظار پرداخت · ادامه دهید یا سفارش را لغو کنید.",
  ],
  processing: [
    "Processing · Wait for confirmation before retrying.",
    "در حال بررسی · تا تأیید پرداخت صبر کنید.",
  ],
  paid: ["Paid · View your receipt.", "پرداخت شد · رسید را ببینید."],
  declined: [
    "Declined · Try another test card.",
    "کارت رد شد · کارت آزمایشی دیگری انتخاب کنید.",
  ],
  failed: [
    "Payment failed · Retry checkout.",
    "پرداخت ناموفق · دوباره تلاش کنید.",
  ],
  insufficient: [
    "Insufficient funds · Use another test card.",
    "موجودی ناکافی · کارت آزمایشی دیگری انتخاب کنید.",
  ],
  cancelled: [
    "Cancelled · Start a new checkout when ready.",
    "لغو شد · می‌توانید سفارش جدید ثبت کنید.",
  ],
  expired: [
    "Expired · Choose a plan to start again.",
    "منقضی شد · پلن جدید انتخاب کنید.",
  ],
  refunded: [
    "Refunded · Access from this payment has ended.",
    "مبلغ بازگردانده شد · دسترسی این پرداخت پایان یافت.",
  ],
  partial: [
    "Partially refunded · Check the remaining term.",
    "بازپرداخت جزئی · مدت باقی‌مانده را بررسی کنید.",
  ],
  disputed: [
    "Disputed · Access is on hold. Contact support.",
    "پرداخت مورد اختلاف · برای پیگیری با پشتیبانی تماس بگیرید.",
  ],
  missing: [
    "Receipt unavailable · Check the account used at checkout.",
    "رسید پیدا نشد · حساب کاربری را بررسی کنید.",
  ],
};
export function paymentMessage(status: string, fa: boolean) {
  return messages[status]?.[fa ? 1 : 0] ?? status;
}
