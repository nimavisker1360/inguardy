import { planNumber } from "@/lib/plan-comparison";
import type { Guide, Benefits } from "@/lib/plan-guide";
import { runCount, historyRange } from "@/lib/plan-comparison";
import { Plus } from "lucide-react";
import s from "./journey.module.css";
export function PlanFaq({
  fa,
  guide,
  coach,
  full,
  upgrade,
  methods,
  placement,
}: {
  fa: boolean;
  guide: Guide;
  coach: Benefits;
  full: Benefits;
  upgrade: boolean;
  methods: string;
  placement: number;
}) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const questions = [
    [
      t(
        "What is the difference between Coach and Full Path?",
        "تفاوت مربی و مسیر کامل چیست؟",
      ),
      [
        ["Coach", coach],
        ["Full Path", full],
      ]
        .map(([title, plan]) =>
          [
            title,
            runCount(plan as Benefits, fa),
            historyRange(plan as Benefits, fa),
          ]
            .filter(Boolean)
            .join(" · "),
        )
        .join(" / ") +
        " " +
        t(
          "These limits apply to simulations and the historical data window. See the comparison for tools and lessons included in this term.",
          "این اعداد سقف شبیه‌سازی و بازه داده تاریخی هستند. ابزارها و درس‌های این دوره در جدول مقایسه آمده‌اند.",
        ),
    ],
    [
      t("Can I take the assessment for free?", "آیا ارزیابی رایگان است؟"),
      t(
        "Yes. Sign in to save your results. You can also buy either plan without an assessment. Your answers never change the price.",
        "بله. برای ارزیابی Trader DNA و ذخیره نتیجه وارد شوید. خرید بدون ارزیابی هم ممکن است و پاسخ‌ها قیمت را تغییر نمی‌دهند.",
      ),
    ],
    [
      t("Do I need an MT5 account?", "آیا به حساب MT5 نیاز دارم؟"),
      t(
        "You can journal manually. Verified challenges require a successfully synced direct MT5 account.",
        "ثبت دستی امکان‌پذیر است. چالش‌های تأییدشده به اتصال مستقیم و همگام‌سازی موفق MT5 نیاز دارند.",
      ),
    ],
    [
      t("How do AI credits work?", "اعتبار هوش مصنوعی چگونه کار می‌کند؟"),
      t(
        "AI requests use your plan’s shared balance. Check the limits on your selected term for resets, tool allowances and backtest runs. Manual playbooks do not spend AI credits.",
        "درخواست‌ها از اعتبار مشترک استفاده می‌کنند. زمان بازنشانی، سقف هر ابزار و اجرای بک‌تست را در دوره انتخابی ببینید. ساخت دستی پلی‌بوک اعتبار مصرف نمی‌کند.",
      ),
    ],
    [
      t(
        "Can I upgrade from Coach to Full Path?",
        "آیا ارتقا از مربی به مسیر کامل امکان دارد؟",
      ),
      upgrade
        ? t(
            "Eligible accounts can review their remaining Coach credit and the amount due before checkout.",
            "حساب‌های واجد شرایط اعتبار باقیمانده مربی و مبلغ پرداختی را پیش از خرید می‌بینند.",
          )
        : t(
            "Mid-term upgrades are currently unavailable. You can choose Full Path when your Coach access ends.",
            "ارتقا در میانه دوره فعلاً فعال نیست. پس از پایان اعتبار مربی می‌توانید مسیر کامل را انتخاب کنید.",
          ),
    ],
    [
      t(
        "Will my subscription renew automatically?",
        "آیا اشتراک خودکار تمدید می‌شود؟",
      ),
      t(
        "No. Each purchase is a single payment. Renew manually from your subscription page.",
        "خیر. هر خرید یک‌باره است و از صفحه اشتراک به‌صورت دستی تمدید می‌شود.",
      ),
    ],
    [
      t(
        "What happens when my subscription expires?",
        "بعد از پایان اشتراک چه می‌شود؟",
      ),
      t(
        "A scheduled term starts on its activation date. Without another term, paid tools and lessons lock until you subscribe again.",
        "دوره رزروشده در تاریخ شروع خود فعال می‌شود. بدون دوره بعدی، دسترسی پولی به ابزارها و درس‌ها تا خرید بعدی قفل می‌شود.",
      ),
    ],
    [
      t(
        "Will I lose my trading journal after expiration?",
        "پس از انقضا ژورنال حذف می‌شود؟",
      ),
      t(
        "Expiration restricts access. It does not delete your journal entries. Sign in with the same account when renewing.",
        "انقضا دسترسی را محدود می‌کند و باعث حذف سوابق ژورنال نمی‌شود. برای تمدید با همان حساب وارد شوید.",
      ),
    ],
    [
      t(
        "How do the video lessons and quizzes work?",
        "ویدیوها و آزمون‌ها چگونه کار می‌کنند؟",
      ),
      (placement
        ? t(
            "The separate " +
              placement +
              "-question Placement Test helps find your starting lesson. ",
            "آزمون تعیین سطح آموزشی با " +
              planNumber(placement, fa) +
              " سؤال برای انتخاب نقطه شروع است. ",
          )
        : "") +
        t(
          "Watch each assigned video and pass its required quiz to unlock the next lesson.",
          "ویدیوی تعیین‌شده را تماشا کنید و آزمون لازم را بگذرانید تا درس بعدی باز شود.",
        ),
    ],
    ...(full.technical && full.access?.certificate !== "disabled"
      ? [
          [
            t("How do I receive my certificate?", "چطور گواهی دریافت کنم؟"),
            t(
              "With Full Path, complete the required technical lessons, finish or place out of Foundations and pass any required final exam. Open Certificate in Learning Path.",
              "در مسیر کامل، درس‌های فنی لازم را تمام کنید، مبانی را بگذرانید یا معاف شوید و در آزمون نهایی الزامی در صورت وجود قبول شوید. گواهی در مسیر یادگیری در دسترس است.",
            ),
          ],
        ]
      : []),
    ...(guide.protectedFull
      ? [
          [
            t("Why can’t I buy Coach?", "چرا امکان خرید مربی ندارم؟"),
            t(
              "You have active or scheduled Full Path access. You can renew Full Path here. Coach becomes available when that access ends.",
              "مسیر کامل شما فعال یا رزرو شده است. می‌توانید آن را تمدید کنید. پس از پایان این دسترسی، خرید مربی فعال می‌شود.",
            ),
          ],
        ]
      : []),
    [
      t(
        "Which payment methods are supported?",
        "چه روش‌های پرداختی پشتیبانی می‌شود؟",
      ),
      methods,
    ],
    [
      t(
        "Are taxes included in the displayed price?",
        "آیا قیمت شامل مالیات است؟",
      ),
      t(
        "Prices are shown before applicable taxes. Review the final amount in Whop before paying.",
        "قیمت‌ها پیش از مالیات احتمالی هستند. مبلغ نهایی را قبل از پرداخت در Whop بررسی کنید.",
      ),
    ],
  ];
  return (
    <section className={s.faq}>
      <h2>{t("Frequently Asked Questions", "پرسش‌های متداول")}</h2>
      {questions.map(([q, a]) => (
        <details key={q}>
          <summary>
            {q}
            <Plus size={18} aria-hidden />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </section>
  );
}
