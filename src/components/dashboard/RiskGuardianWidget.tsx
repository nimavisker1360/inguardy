"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

type Summary = { evaluation: { level: string; score: number; metrics: { marginLevel: number | null } } | null; stale: boolean; notifications: { id: string; readAt: string | null }[] };
const tones: Record<string, string> = {
  SAFE: "text-emerald-700 dark:text-emerald-400",
  WARNING: "text-amber-700 dark:text-amber-400",
  HIGH_RISK: "text-orange-700 dark:text-orange-400",
  CRITICAL: "text-rose-700 dark:text-rose-400",
};

export function RiskGuardianWidget({ accountId }: { accountId: string | null | undefined }) {
  const { language } = useLanguage();
  const fa = language === "fa";
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!accountId) { setSummary(null); return; }
    const controller = new AbortController();
    setLoading(true); setSummary(null);
    fetch(`/api/risk-guardian/${encodeURIComponent(accountId)}`, { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() as Promise<Summary> : Promise.reject(new Error("Risk data unavailable")))
      .then(setSummary).catch(() => { if (!controller.signal.aborted) setSummary(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accountId]);
  const evaluation = summary?.evaluation;
  const margin = evaluation?.metrics.marginLevel;

  return (
    <section className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#111827] sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
          <ShieldAlert size={16} aria-hidden="true" />
        </span>
        <div>
          <h2 className="flex items-center gap-1.5 text-xs font-semibold leading-4 text-slate-950 dark:text-white">
            {fa ? "ریسک حساب" : "Account risk"}
            {summary?.notifications?.some(item => !item.readAt) && <>
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" aria-hidden="true" />
              <span className="sr-only">{fa ? "هشدارهای ریسک خوانده‌نشده" : "Unread risk alerts"}</span>
            </>}
          </h2>
          <p className="mt-0.5 text-xs leading-4 text-slate-500 dark:text-slate-400">
            {loading ? (fa ? "در حال بارگذاری…" : "Loading…")
              : !accountId ? (fa ? "حساب انتخاب نشده" : "Select an account")
              : !evaluation ? (fa ? "داده کافی نیست" : "Insufficient data")
              : summary.stale ? (fa ? "داده حساب قدیمی است" : "Account data is outdated")
              : <>
                <strong className={tones[evaluation.level]}>{evaluation.level.replace("_", " ")}</strong>
                <span className="mx-1.5">·</span>{fa ? "امتیاز" : "Score"} <bdi>{evaluation.score}/100</bdi>
                <span className="mx-1.5">·</span>{fa ? "مارجین" : "Margin"} <bdi>{margin == null ? "—" : `${margin.toFixed(0)}%`}</bdi>
              </>}
          </p>
        </div>
      </div>
      <Link
        href={accountId ? `/dashboard/risk-guardian?accountId=${encodeURIComponent(accountId)}` : "/dashboard/risk-guardian"}
        className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:text-violet-300 dark:hover:bg-violet-500/10"
      >
        {fa ? "جزئیات ریسک" : "View risk details"}
        <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
      </Link>
    </section>
  );
}
