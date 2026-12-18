"use client";
import { useState, useMemo, useEffect } from "react";
import { useLanguage } from "@/lib/language-context";
import zones from "@/lib/time-zones.json";
import { displayTime, resolveZone, validZone, browserZone, type ClockSettings } from "@/lib/display-time";
import { savedClock, useClock } from "../LocalTime";
import { AIUsageIndicator } from "../AIUsageIndicator";

export function DateTimePreferences() {
  const { language } = useLanguage(),
    fa = language === "fa";
  const t = (en: string, ir: string) => (fa ? ir : en);
  const { pref } = useClock();
  const [draft, set] = useState<ClockSettings | null>(null);
  const [state, status] = useState<"saving" | "error" | "done" | "">("");
  const [now, tick] = useState(0);
  useEffect(() => {
    tick(Date.now());
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const { zone, mode, hourCycle, dateFormat, seconds } = draft ?? pref;
  const value = { zone, mode, hourCycle, dateFormat, seconds };
  function patch(change: Partial<ClockSettings>) {
    set({ ...value, ...change });
    status("");
  }
  const timeZone = resolveZone(value);
  const options = useMemo(() => {
    const names = ["en", "fa"].map((locale) => new Intl.DisplayNames(locale, { type: "region" }));
    const list = new Map<string, string>(Object.entries(zones));
    for (const id of ["UTC", browserZone(), ...(Intl.supportedValuesOf?.("timeZone")??[])])
      if (!list.has(id)) list.set(id, "");
    return Array.from(list)
      .filter(([z]) => validZone(z))
      .sort()
      .map(([z, iso]) => (
        <option key={z} value={z}>
          {[z.replaceAll("_", " "), ...names.map((n) => (iso ? n.of(iso) : ""))].join(" ")}
        </option>
      ));
  }, []);
  const valid = mode === "auto" || validZone(zone);
  const input =
    "mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900";
  const offset = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(now)
    .find((p) => p.type === "timeZoneName")
    ?.value.replace("GMT", "UTC");
  async function save() {
    status("saving");
    try {
      const r = await fetch("/api/account/time", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
      });
      if (!r.ok) throw Error();
      savedClock(await r.json());
      set(null);
      status("done");
    } catch {
      status("error");
    }
  }
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-800 shadow-sm dark:border-slate-800 dark:bg-[#0F172A] dark:text-slate-100">
      <h2 className="font-semibold">{t("Date & Time Preferences", "تنظیمات تاریخ و ساعت")}</h2>
      <fieldset disabled={state === "saving" || !pref.ready} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label>
          {t("Time zone", "منطقه زمانی")}
          <select
            className={input}
            value={mode}
            onChange={(e) =>
              patch(
                e.target.value === "auto" ? { mode: "auto", zone: null } : { mode: "manual", zone: timeZone },
              )
            }
          >
            <option value="auto">{t("Automatic timezone detection", "تشخیص خودکار دستگاه")}</option>
            <option value="manual">{t("Select timezone manually", "انتخاب دستی منطقه زمانی")}</option>
          </select>
        </label>
        {mode === "manual" && (
          <label>
            {t("Search by city or country", "جست‌وجوی شهر یا کشور")}
            <input
              type="search"
              dir="ltr"
              list="iana-zones"
              className={input}
              value={zone ?? ""}
              onChange={(e) => patch({ zone: e.target.value })}
              aria-invalid={!valid}
            />
            <datalist id="iana-zones">{options}</datalist>
            {!valid && (
              <span>
                {t("Choose an IANA time zone from the list.", "یک منطقه زمانی معتبر از فهرست انتخاب کنید.")}
              </span>
            )}
          </label>
        )}
        <label>
          {t("Time format", "قالب ساعت")}
          <select
            className={input}
            value={hourCycle}
            onChange={(e) => patch({ hourCycle: e.target.value as "12" | "24" })}
          >
            <option value="12">{t("12-hour", "۱۲ ساعته")}</option>
            <option value="24">{t("24-hour", "۲۴ ساعته")}</option>
          </select>
        </label>
        <label>
          {t("Date format", "قالب تاریخ")}
          <select
            className={input}
            value={dateFormat}
            onChange={(e) => patch({ dateFormat: e.target.value as ClockSettings["dateFormat"] })}
          >
            {["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={seconds} onChange={(e) => patch({ seconds: e.target.checked })} />
          {t("Show seconds", "نمایش ثانیه")}
        </label>
      </fieldset>
      {valid && now > 0 && (
        <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
          {t("Current local time", "زمان محلی")} ·{" "}
          <bdi dir="ltr">{displayTime(now, { ...value, timeZone }, "both", fa)}</bdi> ·{" "}
          <bdi dir="ltr">
            {timeZone} ({offset})
          </bdi>
          <AIUsageIndicator settings preview={{ ...value, timeZone }} />
        </div>
      )}
      <p className="text-xs">
        {t(
          "Display only. Broker clocks, sessions, backtests, risk and credit windows keep their own time zones.",
          "این تنظیم فقط برای نمایش است. زمان بروکر، جلسات، بک‌تست، ریسک و اعتبار تغییری نمی‌کند.",
        )}
      </p>
      <button
        className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50"
        disabled={!pref.ready || !valid || !draft || state === "saving"}
        onClick={save}
      >
        {t("Save preferences", "ذخیره تنظیمات")}
      </button>
      <span role="status" className="ms-3">
        {state === "done"
          ? t("Saved", "ذخیره شد")
          : state === "error"
            ? t("Could not save. Try again.", "ذخیره نشد. دوباره تلاش کنید.")
            : state === "saving"
              ? t("Saving…", "در حال ذخیره…")
              : ""}
      </span>
    </section>
  );
}
