import { planNumber } from "@/lib/plan-comparison";
import {
  Activity,
  CalendarRange,
  CirclePlay,
  Clock3,
  GraduationCap,
  Layers3,
  Sparkles,
} from "lucide-react";
import { learningTotals, type Benefits, type Guide } from "@/lib/plan-guide";
import {
  allowance,
  historyRange,
  runCount,
  studyTime,
} from "@/lib/plan-comparison";
import s from "./journey.module.css";

export function PlanHighlights({
  guide,
  plan,
  fa,
}: {
  guide: Guide;
  plan?: Benefits;
  fa: boolean;
}) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const stats = learningTotals(guide, plan);
  const empty = "—";
  const rows = [
    [
      Sparkles,
      plan?.credits.monthly != null
        ? t("Monthly AI Credits", "اعتبار ماهانه هوش مصنوعی")
        : t("Daily AI Credits", "اعتبار روزانه هوش مصنوعی"),
      plan?.credits.enabled ? allowance(plan.credits, fa) : empty,
    ],
    [
      Activity,
      t("Backtest Runs", "اجرای بک‌تست"),
      plan ? runCount(plan, fa) || empty : empty,
    ],
    [
      CalendarRange,
      t("Historical Data Range", "بازه داده‌های تاریخی"),
      plan ? historyRange(plan, fa) || empty : empty,
    ],
    [
      CirclePlay,
      t("Published Video Lessons", "درس ویدیویی منتشرشده"),
      stats.videos || empty,
    ],
    [Layers3, t("Learning Modules", "ماژول آموزشی"), stats.modules || empty],
    [GraduationCap, t("Quizzes", "آزمون تعاملی"), stats.quizzes || empty],
    [
      Clock3,
      t("Learning Duration", "زمان آموزش"),
      stats.durationMs ? studyTime(stats.durationMs, fa) : empty,
    ],
  ] as const;
  return (
    <section className={s.highlights}>
      <h4>{t("Plan Highlights", "خلاصه پلن")}</h4>
      <dl>
        {rows.map(([Icon, label, value]) => (
          <div key={label}>
            <dt>
              <Icon size={15} aria-hidden />
              {label}
            </dt>
            <dd>
              {value === empty ? (
                <>
                  <span aria-hidden>—</span>
                  <span className="sr-only">{t("Not included", "ندارد")}</span>
                </>
              ) : (
                <bdi>
                  {typeof value === "number" ? planNumber(value, fa) : value}
                </bdi>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {plan?.credits.enabled && (
        <p className="mt-3 text-xs leading-5">
          {t(
            "Credits are shared across AI tools.",
            "اعتبار بین ابزارهای هوش مصنوعی مشترک است.",
          )}
        </p>
      )}
      {plan?.historyYears && (
        <p className="mt-1 text-xs leading-5">
          {t(
            "History varies by symbol, timeframe and source. Gaps are possible.",
            "پوشش واقعی به نماد، تایم‌فریم و منبع بستگی دارد و ممکن است ناقص باشد.",
          )}
        </p>
      )}
    </section>
  );
}
