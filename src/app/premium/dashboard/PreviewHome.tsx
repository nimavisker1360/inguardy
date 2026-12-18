"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DashboardHome } from "@/components/dashboard/DashboardHome";
import { LocalTime } from "@/components/LocalTime";
import { useLanguage } from "@/lib/language-context";
import type { DashboardTheme } from "@/lib/dashboard-theme";
import type { DashboardOverviewStats } from "@/components/dashboard/types";
import type { SubscriptionDashboardState } from "@/lib/subscription";

export function PreviewHome({
  profile,
  theme,
  stats,
  currency,
  subscription,
  scheduled,
  children,
}: {
  profile: {
    userId: string;
    userName: string | null;
    userEmail: string;
    userImage: string | null;
  };
  theme: DashboardTheme;
  stats: DashboardOverviewStats;
  currency: string;
  subscription: SubscriptionDashboardState;
  scheduled?: { name: string; start: string };
  children: ReactNode;
}) {
  const { language } = useLanguage();
  const fa = language === "fa";
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) router.refresh();
    };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [router]);
  function previewLink(event: MouseEvent<HTMLDivElement>) {
    const link =
      event.target instanceof Element ? event.target.closest("a") : null;
    if (!link || link.origin !== location.origin) return;
    if (["/dashboard/home", "/dashboard/academy"].includes(link.pathname))
      return;
    if (/^\/(dashboard|journal|economic-calendar)(\/|$)/.test(link.pathname)) {
      event.preventDefault();
      event.stopPropagation();
      dialog.current?.showModal();
    }
  }
  return (
    <div onClickCapture={previewLink}>
      <DashboardShell
        {...profile}
        initialTheme={theme}
        topContent={
          <aside className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            <ShieldCheck className="size-5 shrink-0" />
            <div className="min-w-0 flex-1 basis-56">
              <strong>Sandbox · {subscription.planName}</strong>
              <p>
                {fa
                  ? "اشتراک و اعتبار هوش مصنوعی شبیه‌سازی شده‌اند. مبلغی برداشت نشده است."
                  : "Simulated subscription and AI credits. No real charge."}
              </p>
              {scheduled && (
                <p>
                  {fa ? "پلن بعدی" : "Scheduled plan"} · {scheduled.name} ·{" "}
                  <LocalTime value={scheduled.start} />
                </p>
              )}
            </div>
            <Link
              className="font-semibold underline underline-offset-4"
              href="/premium"
            >
              {fa ? "مشاهده اشتراک" : "View subscription"}
            </Link>
          </aside>
        }
      >
        {children}
        <DashboardHome
          language={fa ? "fa" : "en"}
          userName={profile.userName}
          stats={stats}
          activeCurrency={currency}
          journalCompleted={false}
          subscription={subscription}
        />
        <dialog
          ref={dialog}
          aria-labelledby="sandbox-feature"
          className="fixed inset-0 m-auto max-w-sm rounded-2xl bg-white p-6 text-slate-900 shadow-lg backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-white"
        >
          <h2 id="sandbox-feature" className="font-bold">
            {fa ? "پیش‌نمایش اشتراک" : "Subscription preview"}
          </h2>
          <p className="my-4 text-sm">
            {fa
              ? "این بخش به اشتراک واقعی نیاز دارد. پرداخت آزمایشی فقط نمای حساب را تغییر می‌دهد."
              : "This tool requires a real subscription. Sandbox payments only preview your account after checkout."}
          </p>
          <button
            type="button"
            className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white"
            onClick={() => dialog.current?.close()}
          >
            {fa ? "بازگشت" : "Back to dashboard"}
          </button>
        </dialog>
      </DashboardShell>
    </div>
  );
}
