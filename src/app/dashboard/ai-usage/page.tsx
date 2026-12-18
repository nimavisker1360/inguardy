"use client";
import { useEffect, useState } from "react";
import { Activity, Clock3, RefreshCw } from "lucide-react";
import { actions, type Action } from "@/lib/ai-cost";
import { useLanguage } from "@/lib/language-context";
import { LocalTime } from "@/components/LocalTime";
import type { Usage } from "@/lib/display-time";
type Data = {
  usage: Usage;
  rates: { feature: Action; credits: number }[];
  history: {
    feature: Action;
    createdAt: string;
    status: string;
    credits: number;
  }[];
};
const panel =
  "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:bg-slate-900 dark:border-slate-700";
export default function UsagePage() {
  const { language } = useLanguage(),
    fa = language === "fa",
    t = (en: string, ir: string) => (fa ? ir : en);
  const [data, set] = useState<Data>(),
    [seq, reload] = useState(0),
    [error, fail] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => reload((v) => v + 1);
    window.addEventListener("focus", refresh);
    fetch("/api/ai/usage?history=1", {
      cache: "no-store",
      signal: abort.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d: Data = await r.json();
        if (abort.signal.aborted) return;
        set(d);
        fail(false);
        timer = setTimeout(
          refresh,
          Math.max(
            3000,
            Math.min(
              60000,
              d.usage.resetAt
                ? Date.parse(d.usage.resetAt) -
                    Date.parse(d.usage.serverTime) +
                    1000
                : 60000,
            ),
          ),
        );
      })
      .catch(() => {
        if (!abort.signal.aborted) fail(true);
      });
    return () => {
      abort.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [seq]);
  const d = data?.usage;
  return (
    <main
      className="mx-auto max-w-6xl space-y-5 p-4 text-slate-900 dark:text-white"
      dir={fa ? "rtl" : "ltr"}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">
          {t("AI Usage", "مصرف هوش مصنوعی")}
        </h1>
        <button
          className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm"
          onClick={() => reload(seq + 1)}
        >
          <RefreshCw size={15} />
          {t("Refresh", "به‌روزرسانی")}
        </button>
      </header>
      {error ? (
        <p role="alert">
          {t(
            "Unable to load your usage. Try refreshing.",
            "دریافت اطلاعات ممکن نشد. دوباره تلاش کنید.",
          )}
        </p>
      ) : !data || !d ? (
        <p>{t("Loading…", "در حال دریافت…")}</p>
      ) : (
        <>
          <section className="grid gap-5 rounded-2xl bg-slate-950 p-6 text-white md:grid-cols-3">
            <div>
              <div className="flex items-center gap-2 text-sm text-teal-200">
                <Activity size={16} />
                {t("Credits remaining", "اعتبار باقی‌مانده")}
              </div>
              <div className="mt-2 text-4xl font-semibold tabular-nums">
                {d.isUnlimited ? "∞" : d.remaining}
              </div>
              <p className="mt-2 text-xs text-slate-300">
                {d.simulated ? "Sandbox · " : ""}
                {d.planName}
              </p>
            </div>
            <div>
              <div className="text-sm text-slate-300">
                {d.period === "monthly"
                  ? t("Monthly allowance", "سهمیه ماهانه")
                  : d.period === "trial"
                    ? t("Entire trial", "کل دوره آزمایشی")
                    : t("Daily allowance", "سهمیه روزانه")}
              </div>
              <p className="mt-2 text-4xl font-semibold">
                {d.isUnlimited ? "∞" : d.limit}
              </p>
              <p className="mt-2 text-xs text-slate-300">
                {t("Used or reserved", "مصرف یا رزرو شده")} · {d.used ?? 0}
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <Clock3 size={15} />
                {t("Next reset", "تمدید بعدی")}
              </div>
              <div className="mt-3 font-semibold">
                {d.resetAt ? (
                  <LocalTime value={d.resetAt} />
                ) : (
                  t("No scheduled reset", "بدون تمدید زمان‌بندی‌شده")
                )}
              </div>
              <p className="mt-2 text-xs text-slate-300">
                {t("Policy zone", "منطقهٔ محاسبه")} · {d.timezone}
              </p>
            </div>
          </section>
          <p className="text-sm">
            {t(
              "Pending credits are released on failure. Manual playbooks and checklists use zero credits.",
              "اعتبار رزروشده در صورت خطا آزاد می‌شود. پلی‌بوک و چک‌لیست دستی رایگان‌اند.",
            )}
          </p>
          <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
            <section className={panel}>
              <h2 className="mb-3 text-lg font-semibold">
                {t("Usage history", "تاریخچهٔ مصرف")} · {data.history.length}
              </h2>
              {!data.history.length && (
                <p className="py-8 text-sm opacity-70">
                  {t(
                    "Your last 50 AI actions will appear here.",
                    "۵۰ اقدام اخیر در این بخش نمایش داده می‌شود.",
                  )}
                </p>
              )}
              {data.history.map((h, i) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-3 text-sm dark:border-slate-700"
                  key={i}
                >
                  <div>
                    {actions[h.feature] ?? h.feature}
                    <div className="text-xs opacity-70">
                      <LocalTime value={h.createdAt} />
                    </div>
                  </div>
                  <span className="tabular-nums">
                    {h.status === "SUCCESS"
                      ? t("Used", "مصرف‌شده")
                      : h.status === "PENDING"
                        ? t("Reserved", "رزرو")
                        : t("Failed", "ناموفق")}{" "}
                    · {h.credits}
                  </span>
                </div>
              ))}
            </section>
            <section className={panel}>
              <h2 className="mb-3 text-lg font-semibold">
                {t("Credits per action", "اعتبار هر اقدام")}
              </h2>
              {data.rates.map((x) => {
                const range = data.usage.creditRanges?.[x.feature];
                return (
                  <div
                    key={x.feature}
                    className="flex justify-between gap-3 border-t border-slate-200 py-3 text-sm dark:border-slate-700"
                  >
                    <span>{actions[x.feature]}</span>
                    <b dir="ltr">
                      {range
                        ? range.min === range.max
                          ? range.min
                          : range.min + "–" + range.max
                        : x.credits}
                    </b>
                  </div>
                );
              })}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
