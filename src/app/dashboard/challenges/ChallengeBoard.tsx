"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  CalendarCheck,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { useLanguage } from "@/lib/language-context";

type Props = {
  accounts: { id: string; name: string }[];
  joined?: string;
  rows: { alias: string; place: number; score: number; mine: boolean }[];
  week: string;
};

export function ChallengeBoard({ accounts, joined, rows, week }: Props) {
  const fa = useLanguage().language === "fa";
  const t = (en: string, faText: string) => (fa ? faText : en);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const me = rows.find((row) => row.mine);
  const end = new Date(Date.parse(week) + 6 * 86400000)
    .toISOString()
    .slice(0, 10);
  const panel =
    "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-7";
  return (
    <main
      className="mx-auto max-w-5xl space-y-6 text-slate-900 dark:text-white"
      dir={fa ? "rtl" : "ltr"}
    >
      <header className="grid gap-6 rounded-3xl bg-gradient-to-br from-[#10204b] via-[#173e91] to-blue-600 p-6 text-white sm:p-9 md:grid-cols-[1fr_auto]">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-teal-200">
            <ShieldCheck size={19} />
            {t("Verified MT5 challenge", "چالش تأییدشده متاتریدر ۵")}
          </div>
          <h1 className="my-3 text-3xl font-bold tracking-tight">
            {t("Weekly journal challenge", "چالش هفتگی ژورنال")}
          </h1>
          <p className="max-w-xl leading-7 text-blue-50">
            {t(
              "Earn one point per UTC day with a completed daily journal and a closing trade synced from your selected MT5 account. Extra trades earn no extra points.",
              "هر روز به وقت UTC با تکمیل ژورنال روزانه و ثبت معامله بسته‌شده از حساب متاتریدر ۵ انتخابی، یک امتیاز بگیر. معاملات بیشتر امتیاز اضافه ندارند.",
            )}
          </p>
          <p className="mt-5 flex items-center gap-2 text-sm">
            <CalendarCheck size={17} />
            <bdi dir="ltr">
              {week} – {end} UTC
            </bdi>
          </p>
        </div>
        <div className="self-center rounded-2xl border border-white/25 bg-white/10 p-5">
          <p className="text-sm">{t("Your score", "امتیاز شما")}</p>
          <p dir="ltr" className="my-2 text-4xl font-semibold tabular-nums">
            {me?.score ?? "–"}{" "}
            <span className="text-xl text-blue-100">/ 7</span>
          </p>
          <div className="flex gap-1">
            {Array.from({ length: 7 }, (_, i) => (
              <span
                key={i}
                className={
                  "h-2 w-5 rounded-full " +
                  (i < (me?.score ?? 0) ? "bg-teal-300" : "bg-white/25")
                }
              />
            ))}
          </div>
        </div>
      </header>
      <div className="grid items-start gap-5 md:grid-cols-[1fr_1.4fr]">
        <section className={panel}>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
            <CheckCircle2 className="text-teal-600" size={20} />
            {joined
              ? t("Your entry", "عضویت شما")
              : t("Join this week", "شرکت در این هفته")}
          </h2>
          <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
            {t(
              "Other members see only a random alias, rank and score. Joining includes earlier days this week. Participation ends on Monday at 00:00 UTC.",
              "اعضا فقط شناسه تصادفی، رتبه و امتیاز را می‌بینند. روزهای قبلی همین هفته هم حساب می‌شوند. عضویت دوشنبه ساعت صفر UTC پایان می‌یابد.",
            )}
          </p>
          {joined && !me && (
            <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">
              {t(
                "Your entry is hidden until MT5 reconnects.",
                "تا اتصال مجدد متاتریدر، نام شما در جدول نمایش داده نمی‌شود.",
              )}
            </p>
          )}
          {joined || accounts.length ? (
            <form
              className="mt-5 space-y-3"
              onSubmit={async (event) => {
                event.preventDefault();
                const accountId = new FormData(event.currentTarget).get(
                  "account",
                );
                setBusy(true);
                setError(false);
                try {
                  const r = await fetch("/api/dashboard/challenges", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(
                      joined
                        ? { action: "leave" }
                        : { action: "join", week, accountId },
                    ),
                  });
                  if (!r.ok) throw Error();
                  router.refresh();
                } catch {
                  setError(true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {joined ? (
                <p className="break-words font-semibold">
                  {accounts.find((a) => a.id === joined)?.name}
                </p>
              ) : (
                <label className="block text-sm font-semibold">
                  {t("Synced MT5 account", "حساب همگام‌شده")}
                  <select
                    required
                    name="account"
                    className="mt-2 block w-full min-w-0 rounded-xl border border-slate-300 bg-transparent p-3 dark:bg-slate-800"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                disabled={busy}
                className="w-full rounded-xl bg-blue-600 px-3 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy
                  ? "…"
                  : joined
                    ? t("Leave challenge", "خروج از چالش")
                    : t("Join with an alias", "شرکت با شناسه تصادفی")}
              </button>
            </form>
          ) : (
            <Link
              className="mt-5 block rounded-xl bg-blue-600 px-4 py-3 text-center font-semibold text-white"
              href="/dashboard/accounts/new"
            >
              {t("Connect and sync MT5", "اتصال و همگام‌سازی متاتریدر ۵")}
            </Link>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-600">
              {t(
                "Could not update your entry. Refresh and check your MT5 connection.",
                "تغییر ثبت نشد. صفحه را تازه و اتصال حساب را بررسی کن.",
              )}
            </p>
          )}
          <Link
            className="mt-5 block font-semibold text-blue-600 dark:text-blue-300"
            href="/dashboard/daily-journal"
          >
            {t("Open daily journal", "باز کردن ژورنال روزانه")}
          </Link>
        </section>
        <section className={panel}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xl font-bold">
              <Trophy size={22} className="text-amber-500" />
              {t("Leaderboard", "جدول رتبه‌بندی")}
            </h2>
            <button
              onClick={() => router.refresh()}
              className="rounded-full p-2 hover:bg-blue-500/10"
              aria-label={t("Refresh", "به‌روزرسانی")}
            >
              <RefreshCw size={18} />
            </button>
          </div>
          {!rows.length ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-300">
              {t(
                "No entries yet this week. Join to start the board.",
                "این هفته هنوز کسی شرکت نکرده است.",
              )}
            </p>
          ) : (
            <ol className="mt-4 divide-y divide-slate-200 dark:divide-slate-700">
              {rows.map((r) => (
                <li
                  key={r.alias}
                  className={
                    "flex flex-wrap items-center gap-3 px-2 py-4 text-sm " +
                    (r.mine ? "bg-blue-500/10 font-semibold" : "")
                  }
                >
                  <bdi className="w-8 font-bold text-blue-600 dark:text-blue-300">
                    #{r.place}
                  </bdi>
                  <span className="flex-1 font-mono">
                    {r.alias} {r.mine ? t("(you)", "(شما)") : ""}
                  </span>
                  <bdi dir="ltr">{r.score} / 7</bdi>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            {t(
              "Top 50 and your entry. Equal scores share a rank.",
              "۵۰ نفر اول و رتبه شما. امتیازهای برابر رتبه یکسان دارند.",
            )}
          </p>
        </section>
      </div>
    </main>
  );
}
