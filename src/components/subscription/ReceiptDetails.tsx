"use client";
import type { Details } from "@/lib/receipt-details";
import { LocalTime } from "@/components/LocalTime";
import { useLanguage } from "@/lib/language-context";

export function ReceiptDetails({
  data: d,
  open = false,
}: {
  data: Details;
  open?: boolean;
}) {
  const fa = useLanguage().language === "fa";
  const t = (a: string, b: string) => (fa ? b : a);
  const price = (n: number | null) =>
    n === null
      ? "—"
      : (d.currency === "USD" ? "$" : "") +
        n.toFixed(2) +
        (d.currency === "USD" ? "" : " " + d.currency);
  const amounts = [
    [t("Original Price", "قیمت اصلی"), price(d.original)],
    [t("Discount", "تخفیف"), price(d.discount)],
    [t("Upgrade Credit", "اعتبار ارتقا"), price(d.credit)],
    [t("Subtotal", "جمع جزء"), price(d.subtotal)],
    [
      d.inclusive ? t("Tax included", "مالیات لحاظ‌شده") : t("Tax", "مالیات"),
      price(d.tax),
    ],
    [t("Total Paid", "کل پرداختی"), price(d.total)],
    [t("Payment Currency", "ارز پرداخت"), d.currency],
    ...(d.local
      ? [
          [
            t(
              "Local amount · before buyer fees",
              "مبلغ محلی پیش از کارمزد خریدار",
            ),
            d.local.amount + " " + d.local.currency,
          ],
        ]
      : []),
    [t("Refunded Amount", "مبلغ برگشتی"), price(d.refund)],
    [
      t("Remaining Refundable Amount", "مانده قابل بازپرداخت"),
      price(d.refundable),
    ],
  ];
  const dates: [string, number | null][] = [
    [t("Actual payment date", "تاریخ واقعی پرداخت"), d.actual],
    ...(d.simulated !== undefined
      ? [
          [
            t("Simulated purchase date", "تاریخ خرید شبیه‌سازی‌شده"),
            d.simulated,
          ] as [string, number | null],
        ]
      : []),
    [t("Access starts", "شروع دسترسی"), d.start],
    [t("Purchased period ends", "پایان دوره خریداری‌شده"), d.expires],
    [t("Current period end", "پایان دوره جاری"), d.periodEnd],
    [t("Total access expiration", "پایان کل دسترسی"), d.end],
    [t("Webhook received at", "دریافت وب‌هوک پرداخت"), d.received],
  ];
  return (
    <details
      open={open}
      data-testid="receipt-breakdown"
      className="col-span-full my-2 w-full min-w-0 rounded-xl border border-slate-400/30 p-3 text-sm"
    >
      <summary className="cursor-pointer font-semibold">
        {t("View Receipt", "نمایش رسید")} · <bdi>{price(d.total)}</bdi>
      </summary>
      <dl className="mt-3 grid gap-x-5 gap-y-2 text-xs leading-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
        {amounts.map(([key, v]) => (
          <div
            key={key}
            className="flex flex-wrap justify-between gap-x-2 border-b border-slate-400/20"
          >
            <dt>{key}</dt>
            <dd className="font-semibold tabular-nums" dir="ltr">
              {v}
            </dd>
          </div>
        ))}
        {dates.map(([key, v]) => (
          <div key={key} className="border-b border-slate-400/20">
            <dt>{key}</dt>
            <dd className="font-medium">
              {v === null ? "—" : <LocalTime value={v} />}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs opacity-80">
        {t(
          "— means unavailable. Whop totals exclude separate buyer fees.",
          "خط تیره یعنی داده در دسترس نیست. کارمزد جداگانه خریدار در مبلغ Whop نیست.",
        )}
      </p>
    </details>
  );
}
