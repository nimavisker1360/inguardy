"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/lib/language-context";
import { Button } from "@/components/ui/button";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { labels } from "@/app/premium/crypto-billing";
const api = "/api/admin/payments/nowpayments";
type Row = Record<string, string | null> & { id: string };
type Report = {
  enabled: boolean;
  environment?: string;
  rows: Row[];
  more: boolean;
  review: number;
  groups: { status: string; _count: number }[];
  revenue: { currency: string; _sum: { total: string }; _count: number }[];
};
type Detail = {
  id: string;
  address?: string;
  providerId?: string;
  failure?: string;
  expiresAt?: string;
  invoiceId?: string;
  order: { subscriptionId?: string; noticeStatus?: string };
  events: {
    id: string;
    kind: string;
    detail?: string;
    actorId?: string;
    createdAt: string;
  }[];
};
const fields: Record<string, [string, string]> = {
  id: ["Attempt", "تلاش"],
  orderId: ["Order", "سفارش"],
  paymentId: ["Payment", "پرداخت"],
  customer: ["Customer", "مشتری"],
  email: ["Email", "ایمیل"],
  plan: ["Plan", "پلن"],
  days: ["Days", "روز"],
  original: ["Original", "قیمت اولیه"],
  discount: ["Discount", "تخفیف"],
  total: ["Total", "جمع"],
  currency: ["Currency", "ارز"],
  expected: ["Expected", "مورد انتظار"],
  paid: ["Paid", "پرداخت شده"],
  coin: ["Token", "توکن"],
  network: ["Network", "شبکه"],
  provider: ["Provider", "درگاه"],
  environment: ["Environment", "محیط"],
  status: ["Status", "وضعیت"],
  review: ["Review", "بررسی"],
  created: ["Created", "ایجاد"],
  completion: ["Activated", "فعال‌سازی"],
  transaction: ["Transaction", "تراکنش"],
  from: ["From UTC", "از UTC"],
  to: ["To UTC", "تا UTC"],
  user: ["Name or ID", "نام یا شناسه"],
};
const states = [
  "finished",
  "waiting",
  "confirming",
  "confirmed",
  "sending",
  "failed",
  "expired",
  "partially_paid",
  "refunded",
  "review",
  "uncertain",
  "creating",
  "processing",
];
export default function Payments() {
  const { language } = useLanguage(),
    fa = language === "fa",
    t = (a: string, b: string) => (fa ? b : a);
  const label = (k: string) => (fields[k] ?? labels[k])?.[fa ? 1 : 0] ?? k;
  const [params, setParams] = useState(""),
    [page, setPage] = useState(0),
    [report, setReport] = useState<Report>(),
    [detail, setDetail] = useState<Detail>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const url = api + "?page=" + page + "&" + params;
  const load = useCallback(async () => {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw Error();
    setReport(await response.json());
  }, [url]);
  useEffect(() => {
    load().catch(() => setMessage("error"));
  }, [load]);
  async function inspect(id: string, action?: string, providerId?: string) {
    setBusy(true);
    setMessage("");
    try {
      if (action) {
        const res = await fetch(api, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id,
            action,
            providerId: providerId || undefined,
          }),
        });
        if (!res.ok) throw Error();
        setMessage((await res.json()).checked === false ? "pending" : "done");
        await load();
      }
      const res = await fetch(api + "?id=" + encodeURIComponent(id), {
        cache: "no-store",
      });
      if (!res.ok) throw Error();
      setDetail(await res.json());
    } catch {
      setMessage("error");
    } finally {
      setBusy(false);
    }
  }
  const count = (s: string) =>
    report?.groups.find((g) => g.status === s)?._count ?? 0;
  return (
    <div dir={fa ? "rtl" : "ltr"} className="space-y-4 text-sm min-w-0">
      <div className="flex gap-3 items-center flex-wrap">
        <Link className="underline" href="/admin/payments">
          {t("Direct payments", "پرداخت مستقیم")}
        </Link>
        <h1 className="font-semibold text-lg">
          NOWPayments · {report?.environment} ·{" "}
          {report?.enabled ? t("Enabled", "فعال") : t("Disabled", "غیرفعال")}
        </h1>
      </div>
      <AdminCard>
        <form
          className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            if (data.get("provider") === "direct") {
              location.assign("/admin/payments");
              return;
            }
            setPage(0);
            setParams(
              new URLSearchParams(
                data as unknown as Record<string, string>,
              ).toString(),
            );
            setDetail(undefined);
          }}
        >
          {["from", "to", "user", "email", "plan", "currency"].map((k) => (
            <label key={k}>
              {label(k)}
              <input
                name={k}
                type={["from", "to"].includes(k) ? "date" : "text"}
                placeholder={k === "currency" ? "usdttrc20" : ""}
                className={inputClass}
              />
            </label>
          ))}
          {Object.entries({
            provider: ["NOWPayments", "direct"],
            status: ["", ...states],
            environment: ["", "sandbox", "production"],
          }).map(([key, items]) => (
            <label key={key}>
              {label(key)}
              <select className={inputClass} name={key}>
                {items.map((s) => (
                  <option key={s} value={s}>
                    {label(s) || "—"}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            <input name="review" type="checkbox" />{" "}
            {t("Needs review", "نیازمند بررسی")}
          </label>
          <Button>{t("Apply filters", "اعمال فیلتر")}</Button>
          <a className="underline" href={url + "&csv=1"}>
            {t(
              "Export CSV from this page (max 1,000)",
              "خروجی CSV از این صفحه (تا ۱۰۰۰)",
            )}
          </a>
        </form>
      </AdminCard>
      {message && (
        <p role="status">
          {message === "done"
            ? t("Recorded", "ثبت شد")
            : message === "pending"
              ? t("Check pending", "در انتظار استعلام")
              : t("Request failed", "درخواست ناموفق")}
        </p>
      )}
      {report && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {[
              "finished",
              "waiting",
              "failed",
              "expired",
              "partially_paid",
              "refunded",
              "review",
              "revenue",
            ].map((s) => (
              <div key={s} className="rounded-lg border p-3">
                {s === "revenue"
                  ? t("Verified revenue", "درآمد تأییدشده")
                  : s === "waiting"
                    ? t("Pending", "در انتظار")
                    : s === "review"
                      ? t("Needs review", "نیازمند بررسی")
                      : label(s)}
                <strong className="block text-lg">
                  {s === "revenue"
                    ? report.revenue
                        .map(
                          (r) => r._sum.total + " " + r.currency.toUpperCase(),
                        )
                        .join(" · ") || "0"
                    : s === "review"
                      ? report.review
                      : s === "waiting"
                        ? [
                            "waiting",
                            "confirming",
                            "confirmed",
                            "sending",
                            "creating",
                            "processing",
                            "uncertain",
                          ].reduce((a, x) => a + count(x), 0)
                        : count(s)}
                </strong>
              </div>
            ))}
          </div>
          {detail && (
            <AdminCard>
              <div className="space-y-3 [overflow-wrap:anywhere]">
                <b>
                  {detail.id} · {detail.providerId} · {detail.invoiceId}
                </b>
                <p>
                  {detail.address} · {detail.expiresAt} · {detail.failure} ·{" "}
                  {detail.order.subscriptionId} · {detail.order.noticeStatus}
                </p>
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void inspect(
                      detail.id,
                      "recheck",
                      String(new FormData(e.currentTarget).get("id") || ""),
                    );
                  }}
                >
                  {!detail.providerId && (
                    <input
                      name="id"
                      className={inputClass}
                      placeholder={t(
                        "Merchant payment ID",
                        "شناسه پرداخت درگاه",
                      )}
                    />
                  )}
                  <Button disabled={busy}>
                    {t("Recheck with NOWPayments", "استعلام از درگاه")}
                  </Button>
                  <Button
                    variant="outline"
                    type="button"
                    disabled={busy}
                    onClick={() => inspect(detail.id, "review")}
                  >
                    {t("Record review", "ثبت بررسی")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setDetail(undefined)}
                  >
                    {t("Close", "بستن")}
                  </Button>
                </form>
                <ol className="max-h-60 overflow-auto">
                  {detail.events.map((e) => (
                    <li className="border-t py-2" key={e.id}>
                      {e.createdAt} · {e.kind} · {e.detail} {e.actorId}
                    </li>
                  ))}
                </ol>
              </div>
            </AdminCard>
          )}
          <div className="max-w-full overflow-auto rounded-lg border">
            <table className="w-full whitespace-nowrap text-start">
              <thead>
                <tr>
                  {Object.keys(report.rows[0] ?? {}).map((k) => (
                    <th className="text-start p-3" key={k}>
                      {label(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr className="border-t" key={r.id}>
                    {Object.entries(r).map(([k, v]) => (
                      <td key={k} className="p-3">
                        {k === "id" ? (
                          <button
                            className="underline text-blue-500"
                            disabled={busy}
                            onClick={() => inspect(r.id)}
                          >
                            {v}
                          </button>
                        ) : k === "status" ? (
                          label(v ?? "")
                        ) : (
                          (v ?? "—")
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!report.rows.length && (
              <p className="p-4">{t("No payments", "پرداختی یافت نشد")}</p>
            )}
          </div>
          <div className="flex gap-2">
            <Button disabled={!page} onClick={() => setPage(page - 1)}>
              {t("Previous", "قبلی")}
            </Button>
            <Button disabled={!report.more} onClick={() => setPage(page + 1)}>
              {t("Next", "بعدی")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
