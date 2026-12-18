"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BrainCircuit, Check, RotateCcw, Timer } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

export function TiltCheck() {
  const fa = useLanguage().language === "fa";
  const t = (en: string, faText: string) => (fa ? faText : en);
  const questions = [
    [
      t(
        "Am I trying to win back a loss right away?",
        "آیا می‌خواهم فوراً ضرر قبلی را جبران کنم؟",
      ),
      t(
        "Write down what happened before the last exit.",
        "اتفاق‌های پیش از آخرین خروج را بنویس.",
      ),
    ],
    [
      t(
        "Am I rushing because I might miss a move?",
        "آیا ترس جا ماندن باعث عجله‌ام شده؟",
      ),
      t(
        "Review your entry checklist away from the chart.",
        "دور از نمودار چک‌لیست ورود را مرور کن.",
      ),
    ],
    [
      t(
        "Am I tempted to ignore a rule or a limit?",
        "آیا وسوسه شده‌ام قانون یا محدودیتی را نادیده بگیرم؟",
      ),
      t(
        "Revisit the limits in Risk Guardian.",
        "محدودیت‌هایت را در نگهبان ریسک بررسی کن.",
      ),
    ],
    [
      t(
        "Is frustration or fatigue affecting my focus?",
        "آیا خستگی یا عصبانیت روی تمرکزم اثر دارد؟",
      ),
      t(
        "Step away from the screen and record how you feel.",
        "از صفحه فاصله بگیر و حالت را یادداشت کن.",
      ),
    ],
  ];
  const [answers, setAnswers] = useState<(boolean | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const [result, setResult] = useState(false);
  const [until, setUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!until) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(left);
      if (!left) setUntil(0);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [until]);
  const count = answers.filter(Boolean).length;
  const blue =
    "rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-40";
  return (
    <main
      dir={fa ? "rtl" : "ltr"}
      className="mx-auto max-w-3xl space-y-5 text-slate-950 dark:text-slate-50"
    >
      <header className="rounded-3xl bg-gradient-to-br from-[#0c2448] to-[#175572] p-7 text-white">
        <div className="flex items-center gap-3">
          <BrainCircuit className="text-teal-200" size={32} />
          <h1 className="text-3xl font-bold">
            {t("Tilt Check", "بررسی هیجان")}
          </h1>
        </div>
        <p className="mt-3 leading-7 text-slate-100">
          {t(
            "Check for emotional pressure before your next decision. Your answers stay on this page and never change your account limits.",
            "قبل از تصمیم بعدی فشار هیجانی را بررسی کن. پاسخ‌ها فقط در همین صفحه می‌مانند و تغییری در محدودیت حساب ایجاد نمی‌کنند.",
          )}
        </p>
      </header>
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 dark:border-slate-700 dark:bg-slate-900">
        {!result ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!answers.includes(null)) setResult(true);
            }}
          >
            <div className="mb-5 flex gap-2">
              {answers.map((a, i) => (
                <span
                  key={i}
                  className={
                    "h-1.5 flex-1 rounded-full " +
                    (a === null
                      ? "bg-slate-200 dark:bg-slate-700"
                      : "bg-teal-500")
                  }
                />
              ))}
            </div>
            {questions.map(([q], i) => (
              <fieldset key={i} className="mb-6">
                <legend className="mb-3 font-medium">{q}</legend>
                <div className="flex gap-3">
                  {[false, true].map((value) => (
                    <label
                      key={String(value)}
                      className={
                        "inline-flex min-w-24 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold has-[:focus-visible]:ring-2 " +
                        (answers[i] === value
                          ? "border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                          : "border-slate-300 dark:border-slate-700")
                      }
                    >
                      <input
                        className="sr-only"
                        type="radio"
                        name={"answer-" + i}
                        required
                        checked={answers[i] === value}
                        onChange={() =>
                          setAnswers(
                            answers.map((a, j) => (i === j ? value : a)),
                          )
                        }
                      />
                      {answers[i] === value && <Check size={16} />}
                      {value ? t("Yes", "بله") : t("No", "خیر")}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <button className={blue} disabled={answers.includes(null)}>
              {t("Review my answers", "مشاهده نتیجه")}
            </button>
          </form>
        ) : (
          <div className="space-y-5">
            <h2 role="status" className="text-2xl font-bold">
              {count
                ? t("Pause and reset", "مکث و بازبینی")
                : t(
                    "No pressure signals selected",
                    "نشانه‌ای از فشار انتخاب نشد",
                  )}
            </h2>
            <p>
              {t("Pressure signals", "نشانه‌های فشار")} · {count} /{" "}
              {questions.length}
            </p>
            {count > 0 ? (
              <>
                <ul className="list-disc space-y-2 ps-5">
                  {questions.map(([, tip], i) =>
                    answers[i] ? <li key={i}>{tip}</li> : null,
                  )}
                </ul>
                <button
                  className={blue + " inline-flex items-center gap-2"}
                  disabled={!!until}
                  onClick={() => setUntil(Date.now() + 300000)}
                >
                  <Timer size={18} />
                  {until ? (
                    <bdi dir="ltr">
                      {Math.floor(seconds / 60)}:
                      {String(seconds % 60).padStart(2, "0")}
                    </bdi>
                  ) : (
                    t("Take a five-minute break", "شروع استراحت پنج‌دقیقه‌ای")
                  )}
                </button>
              </>
            ) : (
              <p>
                {t(
                  "Keep your checklist and risk limits in view. This check does not evaluate a trade.",
                  "چک‌لیست و محدودیت‌های خود را مرور کن. این بررسی معامله را ارزیابی نمی‌کند.",
                )}
              </p>
            )}
            <button
              onClick={() => {
                setUntil(0);
                setAnswers([null, null, null, null]);
                setResult(false);
              }}
              className="flex items-center gap-2 font-semibold"
            >
              <RotateCcw size={16} />
              {t("Check again", "بررسی دوباره")}
            </button>
          </div>
        )}
      </section>
      <nav className="flex flex-wrap gap-5 font-semibold text-blue-700 dark:text-blue-300">
        <Link href="/dashboard/risk-guardian">
          {t("Risk Guardian", "نگهبان ریسک")}
        </Link>
        <Link href="/dashboard/daily-journal">
          {t("Daily journal", "ژورنال روزانه")}
        </Link>
        <Link href="/journal/checklists">{t("Checklists", "چک‌لیست‌ها")}</Link>
      </nav>
    </main>
  );
}
