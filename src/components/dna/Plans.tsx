"use client";
import { useEffect, useState } from "react";
import type { Guidance } from "@/server/dna/path";
import type { Report } from "@/server/dna/report";
import { academyUrl } from "@/lib/academy/overview";
import { formatAmount } from "@/lib/premium";
import { Trend } from "./Trend";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Recommendation } from "./Recommendation";
export function Plans({
  id,
  r,
  fa,
  preview,
}: {
  id: string;
  r: Report;
  fa: boolean;
  preview?: Guidance;
}) {
  const [g, set] = useState(preview),
    [error, fail] = useState(false);
  const l = fa ? "fa" : "en",
    t = (en: string, ir: string) => (fa ? ir : en),
    m = (x: number) => formatAmount(x, "USD", fa);
  useEffect(() => {
    if (!preview)
      fetch("/api/assessment?id=" + encodeURIComponent(id))
        .then((res) => (res.ok ? res.json() : Promise.reject()))
        .then(set)
        .catch(() => fail(true));
  }, [id, preview]);
  const rec = r.recommendation;
  if (!rec) return null;
  if (!g)
    return (
      <p>
        {error
          ? t(
              "Plans unavailable. Your report is saved.",
              "پلن‌ها در دسترس نیستند. گزارش ذخیره شده است.",
            )
          : t("Loading options…", "در حال دریافت گزینه‌ها…")}
      </p>
    );
  const card =
    "rounded-2xl border border-slate-200 dark:border-slate-700 p-5 bg-white dark:bg-slate-900 space-y-3";
  const tool =
    "tool" in rec && rec.tool === "R"
      ? t("Risk Guardian", "کنترل ریسک")
      : "tool" in rec && rec.tool === "D"
        ? t("Journal checklists", "چک‌لیست ژورنال")
        : t("Trade review", "مرور معامله");
  return (
    <div className="space-y-4" data-testid="plans">
      {!preview && <Trend g={g} fa={fa} />}
      {g.current && (
        <section className={card}>
          <h3 className="font-bold">
            {t("Continue with ", "ادامه با ")}
            {g.current}
          </h3>
          {g.basic && (
            <p>
              {t(
                "Review Module 1 fundamentals first.",
                "ابتدا مبانی ماژول ۱ را مرور کن.",
              )}
            </p>
          )}
          {g.target && g.next?.lesson !== g.target && (
            <p>
              {t("Future lesson after prerequisites", "هدف بعد از پیش‌نیازها")}{" "}
              · {g.target}
            </p>
          )}
          <Button asChild>
            <Link
              href={academyUrl(g.next?.course, l, g.next ? "open" : undefined)}
            >
              {g.next
                ? g.next.lesson + " · " + g.next.title[l]
                : t("Continue learning", "ادامه مسیر یادگیری")}
            </Link>
          </Button>
          {g.tier === "COACH" && (
            <Link href="/journal" className="ms-3 text-blue-500">
              {t("Open journal", "باز کردن ژورنال")}
            </Link>
          )}
        </section>
      )}
      <section className={card}>
        {"reasons" in rec ? (
          <Recommendation value={rec} fa={fa} />
        ) : (
          <>
            <h3 className="text-xl font-bold">
              {g.current
                ? t("Compare access", "مقایسه امکانات")
                : rec.plan === "free"
                  ? t("Stay free", "ادامه رایگان")
                  : rec.plan === "FULL_PATH"
                    ? "Full Path"
                    : rec.plan === "COACH"
                      ? "Coach"
                      : t("Compare your options", "مقایسه گزینه‌ها")}
            </h3>
            <p className="text-sm leading-7">
              {rec.plan === "free"
                ? t(
                    "You asked for a report only. You can come back to it at any time.",
                    "فقط گزارش خواستی. هر زمان می‌توانی دوباره آن را ببینی.",
                  )
                : rec.plan === "FULL_PATH"
                  ? t(
                      "You asked for a complete technical course.",
                      "هدفت آموزش کامل تکنیکال است.",
                    )
                  : rec.plan === "COACH"
                    ? t(
                        "Your goal fits fundamentals in Module 1, journaling, risk tools and coaching.",
                        "مبانی ماژول ۱، ژورنال، مدیریت ریسک و کوچینگ با هدفت همخوانی دارد.",
                      )
                    : t(
                        "Choose based on your learning goals.",
                        "بر اساس هدف یادگیری‌ات انتخاب کن.",
                      )}
              {rec.compareTechnical &&
                " " +
                  t(
                    "Compare Full Path for guided practice in ",
                    "برای تمرین گام‌به‌گام در مسیر کامل، این مهارت را بررسی کن ",
                  ) +
                  (r.skill === "T1"
                    ? t("market structure", "ساختار بازار")
                    : r.skill === "T2"
                      ? t("price levels", "سطوح قیمت")
                      : t(
                          "candle patterns and breakouts",
                          "الگوهای کندل و شکست",
                        ))}
              {rec.tool && " " + t("Try ", "تمرین پیشنهادی با ") + tool}
            </p>
          </>
        )}
        {!preview && (
          <Button className="me-2" asChild>
            <Link href="/pricing#plans">
              {t("Compare Plans", "مقایسه پلن‌ها")}
            </Link>
          </Button>
        )}
        <Button variant={rec.plan === "free" ? "default" : "outline"} asChild>
          <a href={fa ? "/assessment?lang=fa" : "/assessment"}>
            {t("Stay free · My reports", "ادامه رایگان · گزارش‌هایم")}
          </a>
        </Button>
      </section>
      <div className="grid md:grid-cols-2 gap-4">
        {["COACH", "FULL_PATH"].map((tier) => (
          <section
            className={
              card +
              (!g.current && rec.plan === tier ? " ring-2 ring-blue-500" : "")
            }
            key={tier}
          >
            <h3 className="font-bold text-lg">
              {tier === "COACH" ? "Coach" : "Full Path"}
            </h3>
            <p className="text-sm">
              {tier === "COACH"
                ? t(
                    "Module 1, journal, risk tools and coaching",
                    "ماژول ۱، ژورنال، ابزار ریسک و کوچینگ",
                  )
                : t(
                    "Coach plus published technical analysis lessons",
                    "امکانات Coach همراه درس‌های منتشرشده تحلیل تکنیکال",
                  )}
            </p>
            {g.plans
              .filter((p) => p.tier === tier)
              .map((p) => (
                <div
                  key={p.slug}
                  className="flex flex-wrap gap-2 justify-between items-center border-t dark:border-slate-700 pt-3"
                >
                  <div>
                    <b>
                      {p.durationDays.toLocaleString(l)} {t("days", "روز")} ·{" "}
                      {m(p.price)}
                    </b>
                    {tier === "COACH" && p.durationDays === 180 && (
                      <span className="ms-2 text-xs font-bold text-blue-700 dark:text-blue-300">
                        {t("6-month option", "پیشنهاد شش‌ماهه")}
                      </span>
                    )}
                    <p className="text-sm">
                      {m(p.monthly)} {t("/ month equivalent", "معادل ماهانه")}
                      {p.savings > 0 && p.percent > 0 && (
                        <>
                          {" "}
                          · {t("Save ", "صرفه‌جویی ")}
                          {m(p.savings)} ({p.percent}%)
                        </>
                      )}
                    </p>
                  </div>
                  {g.tier !== "FULL_PATH" &&
                    (p.enabled && !preview ? (
                      <a
                        data-plan={p.slug}
                        className="text-blue-600 dark:text-blue-300 font-medium underline underline-offset-4"
                        href={
                          "/premium?days=" +
                          p.durationDays +
                          "&plan=" +
                          p.slug +
                          "#plans"
                        }
                        onClick={() =>
                          void fetch("/api/assessment", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              op: "click",
                              id,
                              slug: p.slug,
                            }),
                            keepalive: true,
                          })
                        }
                      >
                        {t("Review", "بررسی")}
                      </a>
                    ) : (
                      <span className="text-xs">
                        {preview
                          ? t("Preview", "پیش‌نمایش")
                          : t("Unavailable", "غیرفعال")}
                      </span>
                    ))}
                </div>
              ))}
          </section>
        ))}
      </div>
    </div>
  );
}
