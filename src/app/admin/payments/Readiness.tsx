"use client";
import { useState } from "react";
import type { readiness } from "@/server/payments/whop/readiness";
import { LocalTime } from "@/components/LocalTime";
import { useLanguage } from "@/lib/language-context";
export default function Readiness() {
  const [report, show] = useState<Awaited<ReturnType<typeof readiness>>>();
  const [loading, busy] = useState(false),
    [error, fail] = useState(false);
  const fa = useLanguage().language === "fa";
  async function inspect() {
    busy(true);
    fail(false);
    show(undefined);
    try {
      const r = await fetch("/api/admin/payments/readiness", {
        method: "POST",
        cache: "no-store",
      });
      if (!r.ok) throw Error();
      show(await r.json());
    } catch {
      fail(true);
    } finally {
      busy(false);
    }
  }
  return (
    <details className="mb-4 min-w-0 rounded-xl border border-slate-400/30 p-4 text-sm">
      <summary className="cursor-pointer font-bold">
        Production Readiness ·{" "}
        {report?.ready ? "READY FOR PRODUCTION" : "NOT READY FOR PRODUCTION"}
      </summary>
      <div className="my-3 flex flex-wrap items-center gap-3">
        <button
          className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
          disabled={loading}
          onClick={inspect}
        >
          {loading ? "…" : fa ? "بررسی آمادگی" : "Run readiness check"}
        </button>
        {fa
          ? "بررسی فقط‌خواندنی حساب و ۲۵ آزمون ایزوله. تنظیمات تغییری نمی‌کند."
          : "Read-only account checks and 25 isolated tests. No payment or configuration changes."}
      </div>
      {error && (
        <p role="alert">
          {fa
            ? "بررسی کامل نشد. یک دقیقه بعد تلاش کنید."
            : "Check incomplete. Retry in one minute."}
        </p>
      )}
      {report && (
        <>
          <p className="mb-2">
            <LocalTime value={report.at} /> · WHOP_ENABLED{" "}
            {report.enabled ? "ON" : "OFF"}
          </p>
          <div className="mb-3 flex flex-wrap gap-2" dir="ltr">
            {report.sources.map((source) => (
              <span
                key={source}
                className="rounded-lg border border-slate-400/30 px-2 py-1"
              >
                {source} ·{" "}
                {report.checks.filter((c) => c.source === source).length}
              </span>
            ))}
          </div>
          <p className="mb-2 text-xs">
            {fa
              ? "منبع اصلی هر کنترل جداست. شواهد تکمیلی به معنی موفقیت پرداخت واقعی نیست."
              : "Counts use primary evidence. Supporting checks do not prove a live payment."}
            {report.labAt && (
              <>
                {" "}
                ·{" "}
                {fa
                  ? "آزمون جداگانهٔ این نسخه"
                  : "Isolated run for this build"}{" "}
                <LocalTime value={report.labAt} />
              </>
            )}
          </p>
          {report.checks.map((c) => (
            <div
              key={c.name}
              className="grid gap-2 border-t border-slate-400/30 py-3 md:grid-cols-[minmax(0,1fr)_8rem_minmax(0,2fr)]"
            >
              <strong>{c.name}</strong>
              <span
                className={
                  c.status === "PASS"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : c.status === "FAIL"
                      ? "text-red-600 dark:text-red-300"
                      : "text-amber-700 dark:text-amber-300"
                }
              >
                {c.status}
              </span>
              <div className="min-w-0 break-words" dir="ltr">
                <strong className="block text-xs">{c.source}</strong>
                {c.supporting.length > 0 && (
                  <small className="block">
                    {fa ? "شواهد تکمیلی" : "Supporting evidence"} ·{" "}
                    {c.supporting.join(" · ")}
                  </small>
                )}
                <span>{c.note}</span>
              </div>
            </div>
          ))}
        </>
      )}
    </details>
  );
}
