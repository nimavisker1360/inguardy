"use client";
import { useCallback, useEffect, useState } from "react";
import { useClock } from "@/components/LocalTime";
import { ShieldCheck, RotateCw } from "lucide-react";
import { paymentMessage } from "@/lib/sandbox-status";
import { Billing } from "@/components/subscription/Billing";
import Link from "next/link";
import { useLanguage } from "@/lib/language-context";
type Plan = { slug: string; tier: string; days: number; price: number };
import { ReceiptDetails } from "@/components/subscription/ReceiptDetails";
import type { Details } from "@/lib/receipt-details";
type Receipt = Plan & {
  details: Details;
  launch: string;
  source: string;
  credit: number;
  status: string;
  started: number | null;
  expires: number | null;
  updated: number;
  refund: number;
};
type Report = { plans: Plan[]; receipts: Receipt[] };
const api = "/api/account/whop-sandbox";
const title = (tier: string) =>
  tier === "COACH" ? "Inguardy Coach" : "Inguardy Full Path";
const panel =
  "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-7";
const btn =
  "flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50";
export default function PersonalSandbox({
  initialDays,
  selectedTier,
  assessment,
}: {
  initialDays: number;
  selectedTier?: string;
  assessment: boolean;
}) {
  const { format } = useClock();
  const date = (v: number | null) => (v ? format(v) : "—");
  const fa = useLanguage().language === "fa";
  const t = (en: string, ir: string) => (fa ? ir : en);
  const [report, setReport] = useState<Report>(),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [unavailable, setUnavailable] = useState(false),
    [busy, setBusy] = useState("");
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(api, { cache: "no-store" });
      if (!res.ok) throw Error();
      const data: Report = await res.json();
      if (!Array.isArray(data.plans) || !Array.isArray(data.receipts))
        throw Error();
      setReport(data);
      setUnavailable(false);
    } catch {
      setReport(undefined);
      setUnavailable(true);
      setStatus("");
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    window.addEventListener("sandbox-change", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("sandbox-change", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  async function run(slug?: string, cancel?: string) {
    if (busy || !report || (slug && !report.plans.some((p) => p.slug === slug)))
      return;
    setBusy(slug || "test");
    setError("");
    setStatus("");
    try {
      const r = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          cancel
            ? { action: "cancel", launch: cancel }
            : slug
              ? { action: "checkout", slug }
              : { action: "test" },
        ),
      });
      const result = await r.json();
      if (r.status === 409 && result.error === "plan_mismatch") {
        const plan = report.plans.find((p) => p.slug === result.slug);
        if (plan) {
          setError(
            t(
              `Whop is connected. ${title(plan.tier)} (${plan.days} days) doesn’t match the site settings. Choose another plan or duration.`,
              `اتصال به Whop برقرار است. تنظیمات پلن ${title(plan.tier)} برای ${plan.days} روز با سایت مطابقت ندارد. پلن یا مدت دیگری انتخاب کنید.`,
            ),
          );
          return;
        }
      }
      if (result.error === "checkout_busy") {
        setError(
          t(
            "Finish or cancel the open order in your test payments first.",
            "ابتدا سفارش قبلی را تکمیل یا لغو کنید.",
          ),
        );
        return;
      }
      if (!r.ok) throw Error();
      if (cancel) {
        await refresh();
        return;
      }
      if (!slug && result.ok) {
        setStatus(
          t(
            "Connected · 8 plans verified",
            "اتصال برقرار است · ۸ پلن تأیید شد",
          ),
        );
        return;
      }
      if (
        typeof result.url !== "string" ||
        !/^https:\/\/sandbox\.whop\.com\/checkout\/ch_[a-zA-Z0-9_-]+\/?$/.test(
          result.url,
        )
      )
        throw Error();
      window.location.assign(result.url);
    } catch {
      setError(
        slug
          ? t(
              "Couldn’t open test checkout. Please try again.",
              "صفحه پرداخت آزمایشی باز نشد. دوباره تلاش کنید.",
            )
          : t(
              "Couldn’t verify the Sandbox connection. Please try again.",
              "بررسی اتصال آزمایشی انجام نشد. دوباره تلاش کنید.",
            ),
      );
    } finally {
      setBusy("");
    }
  }
  const notice = (
    <aside className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100">
      <div className="flex-1 basis-72">
        <h2 className="flex items-center gap-2 text-sm font-bold tracking-wide">
          <ShieldCheck className="size-5 shrink-0" />
          {t("Whop Sandbox", "پرداخت آزمایشی — بدون برداشت پول واقعی")}
        </h2>
        <p className="mt-1 text-sm leading-6">
          {t(
            "Use test cards only. Confirmed payments unlock your test plan. AI responses and credits are simulated.",
            "فقط از کارت آزمایشی استفاده کنید. تأیید پرداخت دسترسی تست را فعال می‌کند. پاسخ و اعتبار هوش مصنوعی آزمایشی است.",
          )}
        </p>
        {unavailable || error ? (
          <p
            role="alert"
            className="mt-2 text-sm font-medium text-red-800 dark:text-red-300"
          >
            {unavailable
              ? t(
                  "Sandbox unavailable. No live checkout was opened.",
                  "پرداخت آزمایشی در دسترس نیست. صفحهٔ پرداخت واقعی باز نشد.",
                )
              : error}
          </p>
        ) : (
          <p
            role="status"
            className="text-sm font-semibold text-emerald-800 dark:text-emerald-300"
          >
            {status}
          </p>
        )}
      </div>
      <button
        type="button"
        className={btn}
        disabled={!!busy || (!report && !unavailable)}
        onClick={() => (unavailable ? void refresh() : void run())}
      >
        {unavailable
          ? t("Retry", "تلاش مجدد")
          : busy === "test"
            ? t("Testing…", "در حال بررسی…")
            : t("Test connection", "بررسی اتصال")}
      </button>
    </aside>
  );
  const history = (
    <section className={panel + " grid gap-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">
          {t("Your test payments", "پرداخت‌های آزمایشی شما")}
        </h2>
        <button
          className="flex items-center gap-2 text-sm font-semibold text-blue-600"
          onClick={() => {
            setError("");
            void refresh();
          }}
        >
          <RotateCw size={16} />
          {t("Refresh", "به‌روزرسانی")}
        </button>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t(
          "Results appear after Whop confirms a payment. Simulated dates are shown in your local time.",
          "نتایج پس از تأیید Whop با زمان محلی شما نمایش داده می‌شوند.",
        )}
      </p>
      {report && !report.receipts.length && (
        <p className="text-sm">
          {t("No confirmed results yet.", "هنوز پرداختی تأیید نشده است.")}
        </p>
      )}
      {report?.receipts.map((r, i) => (
        <div
          key={i}
          className="grid gap-2 border-t border-slate-200 pt-4 text-sm dark:border-slate-700 sm:grid-cols-2"
        >
          <div>
            <strong>
              {title(r.tier)} · {r.days} days
            </strong>
            <p className="capitalize">
              {paymentMessage(r.status, fa)}
              {r.refund > 0
                ? " · $" + (r.refund / 100).toFixed(2) + " refunded"
                : ""}
            </p>
            <p>
              {r.source === "Internal"
                ? t("Internal simulation", "شبیه‌سازی داخلی")
                : "Whop Sandbox"}{" "}
              ·{" "}
              {r.details.total === null
                ? "—"
                : "$" + r.details.total.toFixed(2)}{" "}
              · {date(r.details.actual)}
            </p>
            <ReceiptDetails data={r.details} />
            {r.credit > 0 && (
              <p>
                {t("Upgrade credit", "اعتبار ارتقا")} $
                {(r.credit / 100).toFixed(2)}
              </p>
            )}
            {["pending", "processing"].includes(r.status) && (
              <div className="mt-2 flex gap-4 text-blue-500">
                {r.status === "pending" && r.source !== "Internal" && (
                  <button
                    disabled={!!busy}
                    onClick={() => run(r.tier + "_" + r.days + "D")}
                  >
                    {t("Resume", "ادامه")}
                  </button>
                )}
                <button
                  disabled={!!busy}
                  onClick={() => run(undefined, r.launch)}
                >
                  {t("Cancel order", "لغو سفارش")}
                </button>
              </div>
            )}
            {["paid", "partial", "refunded", "disputed"].includes(r.status) &&
              r.started &&
              r.launch && (
                <Link
                  className="mt-2 inline-block font-semibold text-blue-600 dark:text-blue-300"
                  href={
                    "/premium?returned=1&launch=" + encodeURIComponent(r.launch)
                  }
                >
                  {t("View receipt on dashboard", "مشاهده رسید در داشبورد")}
                </Link>
              )}
          </div>
          <div>
            {r.status === "refunded" ? (
              t("Simulation revoked", "دسترسی لغو شد")
            ) : r.started && r.expires ? (
              <>
                <p>Start · {date(r.started)}</p>
                <p>End · {date(r.expires)}</p>
              </>
            ) : (
              t("No activation", "فعال نشده")
            )}
          </div>
        </div>
      ))}
    </section>
  );
  return (
    <Billing
      account
      assessment={assessment}
      initialDays={initialDays}
      selectedTier={selectedTier}
      sandbox={{
        notice,
        history,
        busy,
        available: (slug, price) =>
          !!report?.plans.some((p) => p.slug === slug && p.price === price),
        checkout: run,
      }}
    />
  );
}
