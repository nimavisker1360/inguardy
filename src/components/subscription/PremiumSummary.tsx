import { ArrowRight, Clock3, GraduationCap } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/lib/language-context";

export function PremiumSummary({
  expired,
  assessment,
  active,
}: {
  expired: boolean;
  assessment: boolean;
  active: boolean;
}) {
  const fa = useLanguage().language === "fa";
  const t = (en: string, ir: string) => (fa ? ir : en);
  return (
    <section className="relative isolate overflow-hidden rounded-3xl bg-linear-to-br from-[#10285b] via-[#1745a2] to-[#236bf0] text-white shadow-sm">
      <svg
        aria-hidden="true"
        viewBox="0 0 600 200"
        preserveAspectRatio="none"
        fill="none"
        className="pointer-events-none absolute inset-y-0 end-0 -z-10 h-full w-full opacity-40 sm:w-3/5 sm:opacity-100 rtl:-scale-x-100"
      >
        <defs>
          <linearGradient id="waveColor" x1="0%" x2="100%" y1="0" y2="0">
            <stop stopColor="#80caff" stopOpacity="0" />
            <stop offset=".55" stopColor="#8ae8ff" stopOpacity=".45" />
            <stop offset="1" stopColor="#d3fbff" stopOpacity=".2" />
          </linearGradient>
        </defs>
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={`M0 ${185 - i * 3} C185 ${240 - i * 6} 216 ${-58 + i * 7} 342 ${52 + i * 5} S533 ${256 - i * 7} 640 ${32 - i * 3}`}
            stroke="url(#waveColor)"
            strokeWidth=".95"
          />
        ))}
      </svg>
      <div className="flex flex-col items-start justify-between gap-5 p-5 sm:flex-row sm:items-center sm:p-7">
        <div className="max-w-lg">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 text-xs font-semibold text-blue-100">
              <GraduationCap className="size-5" />
              {active
                ? t("Included with your plan", "همراه پلن شما")
                : t("Current plan", "پلن فعلی")}
            </span>
            {!active &&
              (expired ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950">
                  <Clock3 className="size-3.5" />
                  {t("Paid access expired", "اشتراک منقضی شده")}
                </span>
              ) : (
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                  {t("Free access", "دسترسی رایگان")}
                </span>
              ))}
          </div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-[1.65rem]">
            {assessment
              ? t("Trader DNA assessment", "آزمون Trader DNA")
              : t("Placement assessment", "آزمون تعیین سطح")}
          </h2>
          <p className="mt-1.5 max-w-md text-sm leading-6 text-blue-50">
            {t(
              "Take the free assessment to see your trading strengths and get a learning path tailored to you.",
              "با آزمون رایگان، نقاط قوت خود را بشناسید و مسیر آموزشی اختصاصی خود را دریافت کنید.",
            )}
          </p>
        </div>
        <Link
          className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-3 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-blue-800 shadow-sm transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-4 sm:w-auto"
          href={assessment ? "/assessment" : "/dashboard/academy?test=1"}
        >
          {t("Open assessment", "مشاهده آزمون")}
          <ArrowRight className="size-4 rtl:rotate-180" />
        </Link>
      </div>
    </section>
  );
}
