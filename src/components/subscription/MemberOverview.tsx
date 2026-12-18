import Link from "next/link";
import {
  CalendarDays,
  Check,
  ArrowRight,
  ChartNoAxesCombined,
  GraduationCap,
  Sparkles,
} from "lucide-react";
import { day } from "@/lib/billing";
import type { BillingState } from "@/lib/premium";
import { LocalTime } from "../LocalTime";
import { AIUsageIndicator, refreshCredits } from "../AIUsageIndicator";
import { BillingBoundary } from "./BillingBoundary";
import s from "./journey.module.css";

export function MemberOverview({
  data,
  left,
  fa,
}: {
  data: BillingState;
  left: number;
  fa: boolean;
}) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const { current, member } = data;
  if (!current) return null;
  const { learning, runs } = member ?? {};
  const features = [
    ["journal", "Smart Trading Journal", "ژورنال هوشمند"],
    ["sync", "MT5 Synchronization", "اتصال MT5"],
    ["coach", "AI Trading Coach", "مربی هوشمند"],
    ["risk", "Risk Guardian", "محافظ ریسک"],
    ["tilt", "Tilt Check", "کنترل هیجان"],
    ["playbooks", "Playbooks", "پلی‌بوک"],
    ["checklists", "Checklists", "چک‌لیست"],
    ["analytics", "Performance Analytics", "تحلیل عملکرد"],
    ["backtest", "AI Backtesting", "بک‌تست هوشمند"],
    ["challenges", "Challenges", "چالش‌ها"],
    ["improvement", "Personalized Growth Plan", "برنامه رشد شخصی"],
    ["foundations", "Foundations of Trading", "مبانی معامله‌گری"],
    ["technical", "Technical Analysis", "تحلیل تکنیکال"],
    ["certificate", "Completion Certificate", "گواهی پایان دوره"],
    ["path", "Learning Path", "مسیر یادگیری"],
  ].filter(([key]) => member?.features.includes(key));
  return (
    <section className={s.member} aria-labelledby="active-plan">
      <div className={s.identity}>
        <div>
          <p>
            {t("Current Plan", "پلن فعلی")}{" "}
            <span>
              {left
                ? current.status === "SANDBOX"
                  ? t("Active · Sandbox", "فعال · آزمایشی")
                  : t("Active", "فعال")
                : t("Expired", "منقضی")}
            </span>
          </p>
          <h2 id="active-plan">{current.plan}</h2>
          <p>
            {t("Activated", "شروع")} · <LocalTime value={current.start} />
          </p>
        </div>
        <div>
          <p>{t("Remaining Days", "روزهای باقی‌مانده")}</p>
          <strong>{Math.ceil(left / day)}</strong>
        </div>
        <div>
          <p>
            <CalendarDays size={16} aria-hidden />{" "}
            {t("Expiration Date", "تاریخ انقضا")}
          </p>
          <strong>
            <LocalTime value={current.end} />
          </strong>
          {!!current.renewals && current.periodEnd && (
            <p>
              {t("Current term ends", "پایان دوره جاری")} ·{" "}
              <LocalTime value={current.periodEnd} /> · {current.renewals}{" "}
              {t("scheduled renewals", "تمدید رزرو شده")}
            </p>
          )}
        </div>
      </div>
      {!current.tier && (
        <p>
          {current.status === "TRIAL"
            ? t(
                "Trial access follows your existing plan.",
                "دسترسی آزمایشی طبق پلن فعلی شماست.",
              )
            : t(
                "Legacy plan · A new purchase starts after this term.",
                "پلن قدیمی · خرید جدید پس از این دوره شروع می‌شود.",
              )}
        </p>
      )}
      <div className={s.usage}>
        <div>
          <h3>
            <Sparkles size={18} aria-hidden />
            {t("AI Credits", "اعتبار هوش مصنوعی")}
          </h3>
          <BillingBoundary area="credits" onRetry={refreshCredits}>
            <AIUsageIndicator settings showBalance />
          </BillingBoundary>
        </div>
        <div>
          <h3>
            <ChartNoAxesCombined size={18} aria-hidden />
            {t("Backtest Usage", "مصرف بک‌تست")}
          </h3>
          {runs ? (
            <>
              <bdi dir="ltr">
                {runs.used} / {runs.limit ?? "∞"}
              </bdi>{" "}
              {t("runs used", "اجرای مصرف‌شده")}
              {!!runs.limit && (
                <progress
                  aria-label={t("Runs used", "مصرف اجرا")}
                  value={runs.used}
                  max={runs.limit}
                />
              )}
              <p>{t("Rolling 24 hours", "۲۴ ساعت شناور")}</p>
              {runs.next && (
                <p>
                  {t("Next slot", "ظرفیت بعدی")} ·{" "}
                  <LocalTime value={runs.next} />
                </p>
              )}
            </>
          ) : (
            "—"
          )}
        </div>
        <div>
          <h3>
            <GraduationCap size={18} aria-hidden />
            {t("Learning Progress", "پیشرفت آموزشی")}
          </h3>
          {learning?.total ? (
            <>
              <bdi dir="ltr">
                {learning.completed} / {learning.total}
              </bdi>{" "}
              {t("video lessons completed", "درس ویدیویی تکمیل‌شده")}
              <progress
                aria-label={t("Lessons completed", "درس‌های تکمیل‌شده")}
                max={learning.total}
                value={learning.completed}
              />
              <Link href="/dashboard/academy">
                {t("Learning path", "مسیر آموزشی")}{" "}
                <ArrowRight className="rtl:rotate-180" size={15} />
              </Link>
            </>
          ) : (
            "—"
          )}
        </div>
      </div>
      {!!features.length && (
        <details>
          <summary>{t("Included Features", "امکانات پلن")}</summary>
          <ul>
            {features.map(([key, en, ir]) => (
              <li key={key}>
                <Check size={15} />
                {t(en, ir)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {current.tier && (
        <p>
          {t(
            "Usage above reflects your current access. The offers below show limits for a new term.",
            "مصرف بالا مربوط به دسترسی فعلی شماست. سقف‌های پیشنهادهای پایین برای دوره جدید است.",
          )}
        </p>
      )}
      <nav>
        <a href="#plans">
          {t("Renewal Options", "گزینه‌های تمدید")}{" "}
          <ArrowRight size={16} className="rtl:rotate-180" />
        </a>
        <a href="#history">{t("Billing History", "سوابق پرداخت")}</a>
      </nav>
    </section>
  );
}
