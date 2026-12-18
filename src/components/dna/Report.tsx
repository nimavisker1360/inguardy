"use client";
import { axes, type Axis } from "@/lib/dna";
import type { Report } from "@/server/dna/report";
import { CheckCircle2, Target } from "lucide-react";
const names = {
  K: ["Fundamentals", "مبانی"],
  T: ["Chart reading", "تکنیکال"],
  R: ["Risk", "ریسک"],
  E: ["Behavior", "رفتار"],
  D: ["Discipline", "انضباط"],
};
const weeks = {
  new: [
    ["Explore a demo chart", "با نمودار دمو آشنا شو"],
    ["Label open, high, low and close", "باز، سقف، کف و بسته را مشخص کن"],
    ["Calculate a practice loss limit", "سقف زیان یک تمرین را حساب کن"],
    ["Review five demo decisions", "پنج تصمیم دمو را مرور کن"],
  ],
  K: [
    ["Mark the OHLC of five candles", "چهار قیمت پنج کندل را بنویس"],
    ["Compare two timeframes", "دو تایم‌فریم را مقایسه کن"],
    ["Calculate five sample spreads", "پنج اسپرد نمونه حساب کن"],
    ["Explain balance versus equity", "تفاوت مانده و اکوئیتی را توضیح بده"],
  ],
  T: [
    ["Mark the last two highs and lows", "دو سقف و کف آخر را مشخص کن"],
    ["Compare three pairs of levels", "سه جفت سطح را مقایسه کن"],
    ["Separate wick crossings from closes", "عبور سایه را از بسته‌شدن جدا کن"],
    [
      "Replay five charts and log missed details",
      "پنج چارت را مرور و خطاها را ثبت کن",
    ],
  ],
  R: [
    [
      "Convert three sample limits to percentages",
      "سه سقف فرضی را به درصد تبدیل کن",
    ],
    [
      "Recalculate size for two stop distances",
      "حجم را برای دو فاصله حد ضرر حساب کن",
    ],
    [
      "Track the remaining demo loss budget",
      "باقی‌مانده بودجه زیان دمو را ثبت کن",
    ],
    ["Audit five practice calculations", "پنج محاسبه تمرینی را بازبینی کن"],
  ],
  D: [
    ["Log your reason for each entry", "دلیل هر ورود را ثبت کن"],
    ["Use a checklist before practice", "پیش از تمرین چک‌لیست را اجرا کن"],
    ["Review departures from your plan", "موارد تخطی از برنامه را مرور کن"],
    ["Compare weekly adherence rates", "نسبت پایبندی هفته‌ها را مقایسه کن"],
  ],
  E: [
    ["Note your impulse after a demo loss", "واکنشت بعد از زیان دمو را ثبت کن"],
    ["Pause and recheck your setup", "مکث کن و ستاپت را دوباره بررسی کن"],
    ["Log five skipped entries and why", "پنج ورود ردشده و علتشان را ثبت کن"],
    [
      "Review triggers for rushed decisions",
      "محرک‌های تصمیم عجولانه را مرور کن",
    ],
  ],
};
const panel =
  "rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 sm:p-7";
const levels: Record<string, string> = {
  Beginner: "مبتدی",
  Developing: "در حال رشد",
  Intermediate: "متوسط",
  Advanced: "پیشرفته",
  Expert: "خبره",
};
export function DnaReport({ r, fa }: { r: Report; fa: boolean }) {
  const l = fa ? 1 : 0,
    t = (a: string, b: string) => (fa ? b : a),
    n = (x: number) => Math.round(x).toLocaleString(fa ? "fa" : "en");
  const value = (k: Axis) => r.scores[k].value;
  const point = (i: number, x: number) => [
    170 + Math.sin((i * 2 * Math.PI) / 5) * x,
    143 - Math.cos((i * 2 * Math.PI) / 5) * x,
  ];
  const ring = (x: number) =>
    axes.map((k, i) => point(i, x).join(",")).join(" ");
  const title =
    r.title === "new"
      ? t("New to trading", "تازه‌کار")
      : r.title === "organized"
        ? t(
            "Signs of consistent analysis and execution",
            "نشانه‌هایی از تحلیل و اجرای منظم",
          )
        : r.title === "discipline"
          ? t("Building a routine", "نیاز به تمرین نظم")
          : t("Exploring your style", "در حال شناخت سبک");
  return (
    <div className="grid gap-5" data-testid="dna-report">
      <section className={panel + " grid gap-6 md:grid-cols-2 items-center"}>
        <div>
          <p className="text-blue-600 dark:text-blue-300 font-bold">
            {t("Trader DNA Report", "گزارش Trader DNA")}
          </p>
          <h2 className="mt-2 text-2xl font-bold">{title}</h2>
          <div className="flex gap-3 items-baseline my-4">
            <b className="text-5xl tracking-tight">
              {n(r.total ?? r.knowledge)}
              <span className="text-lg text-slate-400"> / {n(100)}</span>
            </b>
            <span className="font-medium">
              {r.level
                ? fa
                  ? levels[r.level]
                  : r.level
                : t("Knowledge only", "فقط شاخص دانش")}
            </span>
          </div>
          <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
            {r.total === null
              ? t(
                  "A full score needs two valid responses per behavior and discipline axis. See the available scores below.",
                  "برای امتیاز جامع، در هر یک از محورهای رفتار و انضباط دو پاسخ معتبر لازم است.",
                )
              : t(
                  "This level describes this assessment only. It does not predict returns or diagnose personality.",
                  "سطح فقط مربوط به این آزمون است و معیاری برای پیش‌بینی سود یا تشخیص شخصیت نیست.",
                )}
          </p>
          {r.total !== null && (
            <svg
              viewBox="0 0 340 280"
              className="max-w-sm mx-auto w-full"
              role="img"
              aria-label={t("Five skill scores", "امتیاز پنج مهارت")}
            >
              {[25, 50, 75, 100].map((x) => (
                <polygon
                  key={x}
                  points={ring(x)}
                  stroke="#64748b"
                  strokeOpacity=".4"
                  fill="none"
                />
              ))}
              {axes.map((k, i) => {
                const [x, y] = point(i, 100);
                return (
                  <line
                    key={k}
                    x1={170}
                    y1={143}
                    x2={x}
                    y2={y}
                    stroke="#64748b"
                    opacity=".35"
                  />
                );
              })}
              <polygon
                points={axes
                  .map((k, i) => point(i, value(k)!).join(","))
                  .join(" ")}
                fill="#3b82f6"
                fillOpacity=".25"
                stroke="#3b82f6"
                strokeWidth={2.5}
              />
              {axes.map((k, i) => {
                const [x, y] = point(i, value(k)!),
                  [tx, ty] = point(i, 126);
                return (
                  <g key={k}>
                    <circle cx={x} cy={y} r={4} fill="#60a5fa" />
                    <text
                      x={tx}
                      y={ty + 5}
                      textAnchor="middle"
                      fill="currentColor"
                      fontSize={12}
                    >
                      {names[k][l]}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
        <div>
          <table className="w-full text-sm text-start">
            <thead>
              <tr>
                {[
                  t("Axis", "محور"),
                  t("Valid", "معتبر"),
                  t("Score", "امتیاز"),
                ].map((s) => (
                  <th key={s} className="text-start py-3">
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {axes.map((k) => {
                const a = r.scores[k];
                return (
                  <tr
                    key={k}
                    className="border-t border-slate-200 dark:border-slate-700"
                  >
                    <td className="py-3">
                      {names[k][l]}
                      <small className="block text-slate-500 dark:text-slate-400">
                        {"ED".includes(k)
                          ? t("Self-report", "خوداظهاری")
                          : t("Knowledge", "دانش")}
                      </small>
                    </td>
                    <td>
                      {n(a.count)} / {n(a.size)}
                    </td>
                    <td className="font-semibold">
                      {a.value === null
                        ? t("Insufficient data", "داده کافی نیست")
                        : n(a.value) +
                          (a.count < a.size
                            ? t(" · provisional", " · موقت")
                            : "")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {r.discipline && (
            <p>
              {t(
                "Practicing a consistent routine may help.",
                "تمرین یک روال منظم می‌تواند مفید باشد.",
              )}
            </p>
          )}
          {r.signals.map((s) => (
            <p className="mt-2 text-sm" key={s}>
              {s === "revenge"
                ? t(
                    "Your answers suggest a possible urge to recover losses quickly.",
                    "پاسخ‌ها احتمال تمایل به جبران عجولانه را نشان می‌دهند.",
                  )
                : t(
                    "Some entries may be driven by fear of missing out.",
                    "ممکن است ترس از جا ماندن در بعضی ورودها نقش داشته باشد.",
                  )}
            </p>
          ))}
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        {[r.strengths, r.needs].map((keys, i) => (
          <section key={i} className={panel}>
            <h3 className="font-bold flex gap-2 items-center">
              {i ? (
                <Target className="text-blue-500" />
              ) : (
                <CheckCircle2 className="text-emerald-500" />
              )}
              {i
                ? t("Practice priorities", "اولویت‌های تمرین")
                : t("Strengths", "نقاط قوت")}
            </h3>
            {keys.length === 0 && (
              <p className="mt-3 text-sm">
                {t(
                  "No complete axis meets this threshold.",
                  "هیچ محور کاملی در این بازه نیست.",
                )}
              </p>
            )}
            {keys.map((k) => (
              <div className="mt-4 text-sm" key={k}>
                <b>
                  {names[k][l]} · {n(value(k)!)} / {n(100)}
                </b>
                <p className="mt-1">{weeks[k][0][l]}</p>
              </div>
            ))}
          </section>
        ))}
      </div>
      <section className={panel}>
        <h3 className="font-bold text-lg">
          {t("Four weeks of practice", "چهار هفته تمرین")}
        </h3>
        <ol className="grid gap-3 mt-4 sm:grid-cols-2 lg:grid-cols-4">
          {weeks[r.practice].map((week, i) => (
            <li
              key={i}
              className="rounded-xl bg-slate-50 dark:bg-slate-800 p-4 leading-6 text-sm"
            >
              <b className="block text-blue-600 dark:text-blue-300 mb-2">
                {t("Week ", "هفته ") + n(i + 1)}
              </b>
              {week[l]}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
