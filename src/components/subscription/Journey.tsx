import { planNumber } from "@/lib/plan-comparison";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Fingerprint,
  ChartNoAxesCombined,
  Layers3,
  ShieldCheck,
  Clock3,
} from "lucide-react";
import { LocalTime } from "../LocalTime";
import { assessmentLength } from "@/lib/assessment-format";
import { day, periods } from "@/lib/billing";
import { PlanHighlights } from "./PlanHighlights";
import { quotaFor, type Benefits, type Guide } from "@/lib/plan-guide";
import { formatAmount, type BillingState } from "@/lib/premium";
import { ComparePlans } from "./ComparePlans";
import { Recommendation } from "@/components/dna/Recommendation";
import { PlanFaq } from "./PlanFaq";
import s from "./journey.module.css";

type Plan = BillingState["plans"][number];
type Props = {
  fa: boolean;
  data: BillingState;
  days: number;
  account: boolean;
  busy: boolean;
  locked: boolean;
  test?: { busy: string; available: (slug: string, price: number) => boolean };
  selected?: string;
  choose: (days: number) => void;
  buy: (slug: string) => void;
};
function Art({ kind }: { kind: "free" | "coach" | "full" }) {
  const Icon =
    kind === "free"
      ? Fingerprint
      : kind === "coach"
        ? ChartNoAxesCombined
        : Layers3;
  return (
    <span className={s.icon} aria-hidden>
      <Icon size={24} strokeWidth={1.85} />
    </span>
  );
}

export function Journey({
  data,
  fa,
  days,
  choose,
  buy,
  account,
  test,
  busy,
  locked,
  selected,
}: Props) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const money = (value: number) => formatAmount(value, "USD", fa);
  const g = data.guide;
  const [compareOpen, setCompareOpen] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (location.hash === "#plans" || selected)
      focus.current?.scrollIntoView({ block: "start" });
  }, [selected]);
  const current = data.current;
  const plans = data.plans.filter((p) => p.durationDays === days);
  const coach = plans.find((p) => p.tier === "COACH"),
    full = plans.find((p) => p.tier === "FULL_PATH");
  if (!g || !coach || !full)
    return (
      <p role="alert">
        {t(
          "Plan details are unavailable. Please refresh.",
          "جزئیات پلن‌ها در دسترس نیست. صفحه را تازه کنید.",
        )}
      </p>
    );
  const methods = coach.methods.filter((m) => full.methods.includes(m));
  const names = [
    methods.includes("card") &&
      t("Credit or debit card", "کارت اعتباری یا نقدی"),
    methods.includes("apple_pay") && "Apple Pay",
    methods.includes("google_pay") && "Google Pay",
    methods.includes("crypto") && t("Crypto", "رمزارز"),
  ]
    .filter(Boolean)
    .join(t(", ", "، "));
  const methodsText = test
    ? t("Whop Sandbox · Test cards only", "محیط آزمایشی Whop · فقط کارت تست")
    : (names
        ? t(
            "Depending on eligibility, options may include ",
            "بسته به شرایط، روش‌های ممکن عبارت‌اند از ",
          ) +
          names +
          ". "
        : "") +
      t(
        "Whop shows eligible methods for your device and region.",
        "Whop روش‌های مجاز دستگاه و منطقه شما را هنگام پرداخت نمایش می‌دهد.",
      );

  const tier = current?.tier ?? g.activeTier;
  const protectedFull = !test && (g.protectedFull || tier === "FULL_PATH");
  const result = g.result;
  const canRecommend =
    !(protectedFull && result?.tier === "COACH") &&
    !(tier === "COACH" && !g.upgrade && result?.tier === "FULL_PATH");
  const rec = plans.find((p) => canRecommend && p.tier === result?.tier);
  const assessmentHref = g.assessment
    ? "/assessment" +
      (result ? "?id=" + encodeURIComponent(result.id) : "") +
      (fa ? (result ? "&" : "?") + "lang=fa" : "")
    : "/dashboard/academy?test=1";
  const assessLabel = result
    ? t("View My Results", "مشاهده نتیجه من")
    : t("Take Free Assessment", "شروع ارزیابی رایگان");
  const freeRows = [
    g?.freeAccess?.dna !== "disabled" &&
      t("Free Trader DNA Assessment", "ارزیابی رایگان Trader DNA"),
    g?.freeAccess?.profile !== "disabled" &&
      t("Personalized Trader Profile", "پروفایل اختصاصی معامله‌گر"),
    g?.freeAccess?.profile !== "disabled" &&
      t("Trading Strengths & Weaknesses", "نقاط قوت و ضعف معاملاتی"),
    g?.freeAccess?.recommendations !== "disabled" &&
      t("Recommended Learning Direction", "مسیر پیشنهادی یادگیری"),
    g?.freeAccess?.recommendations !== "disabled" &&
      t("Personalized Plan Recommendation", "پیشنهاد پلن متناسب با هدف شما"),
  ];
  const renderRows = (rows: (string | false | undefined)[]) => (
    <ul className={s.list}>
      {rows.map(
        (item) =>
          item && (
            <li key={item}>
              <Check size={16} aria-hidden />
              {item}
            </li>
          ),
      )}
    </ul>
  );
  const linkArrow = (
    <ArrowRight aria-hidden size={17} className="rtl:rotate-180" />
  );
  function paid(p: Plan, plan: Benefits, guide: Guide) {
    const isFull = p.tier === "FULL_PATH",
      same = tier === p.tier,
      down = protectedFull && !isFull;
    const upgrade = p.credit !== undefined || (isFull && tier === "COACH");
    const blocked =
      down || (!test && upgrade && (!guide.upgrade || (account && !p.enabled)));
    const disabled = test
      ? p.difference === 0 || !test.available(p.slug, p.price)
      : !p.enabled;
    const label = test
      ? test.busy === p.slug
        ? t("Preparing checkout…", "آماده‌سازی…")
        : t("Open test checkout", "پرداخت آزمایشی")
      : busy
        ? t("Preparing checkout…", "آماده‌سازی…")
        : account && disabled
          ? upgrade
            ? t("Upgrade unavailable", "ارتقا غیرفعال است")
            : t("Unavailable", "غیرفعال")
          : same
            ? t("Renew Subscription", "تمدید اشتراک")
            : upgrade
              ? t("Upgrade to Full Path", "ارتقا به مسیر کامل")
              : current && !current.tier && current.status !== "TRIAL"
                ? t("Schedule plan", "رزرو پلن")
                : isFull
                  ? t("Unlock Full Path", "فعال‌سازی مسیر کامل")
                  : t("Start With Coach", "دریافت مربی اینگاردی");
    const term = planNumber(days, fa) + t(" days of access", " روز دسترسی");

    const has = (...keys: string[]) =>
      keys.every((k) => !!plan.access?.[k] && plan.access[k] !== "disabled");
    const title = isFull
      ? has("mentor")
        ? t("Your Personal AI Trading Mentor", "منتور هوشمند شخصی شما")
        : t("Personalized Learning & Growth", "آموزش و رشد شخصی‌سازی‌شده")
      : t("Trade With Discipline", "منظم معامله کن");
    const intro = isFull
      ? t(
          "Build your skills with guided practice and structured lessons.",
          "مهارت‌هایت را با تمرین هدایت‌شده و درس‌های منظم تقویت کن.",
        )
      : t(
          "Journal your trades, review risk and build consistency.",
          "معاملاتت را ثبت کن، ریسک را بسنج و ثبات بساز.",
        );
    const popular =
      !result && !protectedFull && !isFull && days === 180 && p.popular;
    return (
      <article
        className={s.card}
        data-kind={isFull ? "full" : "coach"}
        data-selected={!blocked && p.tier === selected}
        key={p.tier}
      >
        <div className={s.intro}>
          {rec?.tier === p.tier && (
            <span className={s.popular}>
              {result?.suggestion?.uncertain
                ? t("Possible fit", "گزینه احتمالی")
                : t("Recommended for You", "پیشنهاد برای شما")}
            </span>
          )}
          {popular && (
            <span className={s.popular}>{t("Most Popular", "محبوب‌ترین")}</span>
          )}
          <h3>
            <Art kind={isFull ? "full" : "coach"} />
            {p.name}
          </h3>
          <h4>{title}</h4>
          <p>{intro}</p>
        </div>
        <div className={s.price} key={days}>
          <div>
            <bdi>{money(p.price)}</bdi>
            <span>
              {t("total", "مجموع")} · {term}
            </span>
          </div>
          <p>
            <bdi>{money(p.monthly)}</bdi>
            {t("/month equivalent", " معادل ماهانه")}
          </p>
          {p.savings > 0 && p.percent > 0 && (
            <strong>
              {t("Save ", "صرفه‌جویی ")}
              <bdi>{money(p.savings)}</bdi> ({planNumber(p.percent, fa)}
              {fa ? "٪" : "%"})
            </strong>
          )}
        </div>
        <div className={s.action}>
          {blocked ? (
            <div className={s.blocked}>
              {down
                ? t("Included in Full Path", "در مسیر کامل گنجانده شده")
                : t("Available after Coach expires", "پس از پایان دوره مربی")}
            </div>
          ) : account ? (
            <button
              disabled={locked || disabled}
              data-checkout={test ? undefined : p.slug}
              data-test-checkout={test ? p.slug : undefined}
              onClick={() => buy(p.slug)}
            >
              {label}
              {!disabled && linkArrow}
            </button>
          ) : (
            <Link
              href={
                "/premium?days=" +
                days +
                "&plan=" +
                p.slug +
                (fa ? "&lang=fa" : "")
              }
            >
              {label}
              {linkArrow}
            </Link>
          )}

          <p>
            {blocked
              ? down
                ? t(
                    "Your Full Path access is protected.",
                    "دسترسی مسیر کامل شما حفظ می‌شود.",
                  )
                : t(
                    "Mid-term upgrades are unavailable.",
                    "ارتقای میان‌دوره‌ای فعال نیست.",
                  )
              : test
                ? t("Sandbox · Test cards only", "آزمایشی · فقط کارت تست")
                : t(
                    "One-time payment · No automatic renewal",
                    "پرداخت یک‌باره · بدون تمدید خودکار",
                  )}
          </p>
        </div>
        <div className={s.features}>
          <PlanHighlights guide={guide} plan={plan} fa={fa} />
          {account && !blocked && (
            <div className={s.quote}>
              {same && <b>{t("Renewal", "تمدید")} · </b>}
              {upgrade && disabled && !test ? (
                t(
                  "Prorated checkout is not available yet.",
                  "پرداخت مابه‌التفاوت فعال نیست.",
                )
              ) : (
                <>
                  {upgrade && (
                    <p>
                      {t("Unused credit", "اعتبار باقی‌مانده")} · Coach{" "}
                      <bdi>{money(p.credit!)}</bdi>
                    </p>
                  )}
                  <b>
                    <span>{t("Due before tax", "پرداختی پیش از مالیات")}</span>{" "}
                    · <bdi>{money(p.difference ?? p.price)} USD</bdi>
                  </b>
                  {upgrade && p.difference === 0 && (
                    <p>
                      {t(
                        "Select a longer term to apply all your credit.",
                        "برای استفاده از کل اعتبار دوره طولانی‌تری انتخاب کنید.",
                      )}
                    </p>
                  )}
                  {upgrade && (
                    <p>
                      {t(
                        "Confirmed upgrades replace paid Coach periods. Tax may apply.",
                        "با تأیید ارتقا، دوره‌های پرداخت‌شده مربی جایگزین می‌شوند. مالیات احتمالی در درگاه محاسبه می‌شود.",
                      )}
                    </p>
                  )}
                  {p.expires && (
                    <p>
                      {t("Estimated access", "دوره تخمینی")} ·{" "}
                      <LocalTime
                        value={new Date(
                          Date.parse(p.expires) - days * day,
                        ).toISOString()}
                      />{" "}
                      – <LocalTime value={p.expires} />
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {isFull ? (
            <>
              <b>
                {t("Everything in Coach, plus", "همه امکانات مربی به همراه")}
              </b>
              {renderRows([
                has("mentor") &&
                  t("Personalized AI Trading Mentor", "منتور شخصی هوش مصنوعی"),
                has("optimizer") &&
                  t(
                    "Advanced Strategy Optimizer",
                    "بهینه‌ساز پیشرفته استراتژی",
                  ),
                has("improvement") &&
                  !!guide.growthDays &&
                  t(
                    "Personalized " + guide.growthDays + "-Day Growth Plan",
                    "برنامه رشد شخصی " +
                      planNumber(guide.growthDays, true) +
                      " روزه",
                  ),
                plan.access?.behavior === "advanced" &&
                  guide.costRanges?.["Discipline Coach"] !== null && quotaFor(plan, "Discipline Coach").enabled &&
                  t("Advanced Behavioral Analysis", "تحلیل رفتاری پیشرفته"),
                guide.radar !== "none" &&
                  plan.access?.radar === "advanced" &&
                  t("Advanced Market Intelligence", "تحلیل پیشرفته بازار"),
                plan.advanced &&
                  t(
                    "Strategy Comparison & Walk-forward Testing",
                    "مقایسه استراتژی و آزمون پیش‌رونده",
                  ),
                plan.technical &&
                  t(
                    "Complete Technical Trading Course",
                    "دوره کامل تحلیل تکنیکال",
                  ),
                plan.technical &&
                  has("technicalQuiz") &&
                  guide.technical.quizzes > 0 &&
                  t("Interactive Quizzes", "آزمون‌های تعاملی"),
                plan.technical &&
                  plan.foundations &&
                  has("certificate") &&
                  t("Completion Certificate", "گواهی پایان دوره"),
                plan.technical &&
                  has("path") &&
                  t("Personalized Learning Path", "مسیر یادگیری شخصی"),
              ])}
            </>
          ) : (
            renderRows([
              has("journal", "trades") &&
                t("Smart Trading Journal", "ژورنال هوشمند معاملات"),
              has("sync") && t("MT5 Synchronization", "همگام‌سازی MT5"),
              guide.costRanges?.["AI Coach"] !== null && quotaFor(plan, "AI Coach").enabled &&
                t("AI Trading Coach", "مربی هوشمند معامله‌گری"),
              has("risk", "tilt") &&
                t("Risk Guardian & Tilt Check", "محافظ ریسک و کنترل هیجان"),
              plan.access?.playbooks === "unlimited" &&
                t("Unlimited Manual Playbooks", "پلی‌بوک دستی نامحدود"),
              plan.access?.checklists === "unlimited" &&
                t("Unlimited Checklists", "چک‌لیست نامحدود"),
              plan.analytics && t("Performance Analytics", "تحلیل عملکرد"),
              guide.costRanges?.["AI Backtest"] !== null && quotaFor(plan, "AI Backtest").enabled &&
                has("runs") &&
                t("AI Backtesting", "بک‌تست هوشمند"),
              has("challenges", "sync") &&
                t("Verified Challenges", "چالش‌های تأییدشده"),
              plan.foundations &&
                t("Foundations of Trading", "مبانی معامله‌گری"),
            ])
          )}
        </div>
      </article>
    );
  }

  const Heading = account ? "h2" : "h1";
  return (
    <div className={s.journey} data-account={account}>
      <div id="plans" ref={focus} className={s.hero}>
        <Heading>
          {t("Choose Your ", "مسیر ")}
          <span>{t("Trading Journey", "معامله‌گری")}</span>
          {fa ? " خود را انتخاب کنید" : ""}
        </Heading>
        <p>
          {t(
            "Build discipline, understand your trading behavior, and improve with personalized guidance.",
            "با راهنمایی شخصی، انضباط معاملاتی بسازید، رفتار خود را بشناسید و عملکردتان را بهبود دهید.",
          )}
        </p>
        <a
          className={s.jump}
          href="#comparison"
          onClick={() => setCompareOpen(true)}
        >
          {t("Compare plans", "مقایسه پلن‌ها")} <ChevronDown size={15} />
        </a>
        {canRecommend && result?.suggestion ? (
          <aside>
            <Recommendation value={result.suggestion} fa={fa} />
          </aside>
        ) : (
          rec && (
            <aside>
              <b>
                {t("Recommended for You", "پیشنهاد برای شما")} · {rec.name}
              </b>
              <p>
                {rec.tier === "FULL_PATH"
                  ? t(
                      "Your assessment goals point to a structured path for building technical skills.",
                      "براساس هدف شما در ارزیابی، مسیری منظم به تقویت مهارت‌های تکنیکال کمک می‌کند.",
                    )
                  : t(
                      "Your assessment goals point to a focus on discipline, risk and trading consistency.",
                      "براساس هدف شما در ارزیابی، تمرکز بر انضباط، ریسک و ثبات معاملاتی مناسب است.",
                    )}
              </p>
            </aside>
          )
        )}
      </div>
      <div
        className={s.switcher}
        role="group"
        aria-label={t("Access duration", "مدت دسترسی")}
        style={
          { "--index": periods.findIndex((n) => n === days) } as CSSProperties
        }
      >
        <span aria-hidden />
        {periods.map((n) => {
          const saving = Math.max(
            0,
            ...data.plans
              .filter((p) => p.durationDays === n && p.savings > 0)
              .map((p) => p.percent),
          );
          return (
            <button
              key={n}
              disabled={busy || !!test?.busy}
              aria-pressed={days === n}
              onClick={() => choose(n)}
            >
              {n === 365 && <em>{t("Best Value", "به‌صرفه‌ترین")}</em>}
              <b>{planNumber(n, fa) + t(" Days", " روز")}</b>
              <span>
                {n === 30
                  ? t("Monthly", "ماهانه")
                  : saving > 0
                    ? t(
                        "Save up to " + saving + "%",
                        "تا " + planNumber(saving, true) + "٪ تخفیف",
                      )
                    : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="sr-only" role="status">
        {[coach, full]
          .map(
            (p) =>
              p.name +
              " " +
              money(p.price) +
              " " +
              planNumber(days, fa) +
              t(" days", " روز"),
          )
          .join(" · ")}
      </div>
      <div className={s.cards}>
        <article data-kind="free" className={s.card}>
          <div className={s.intro}>
            <h3>
              <Art kind="free" />
              {t("Free Assessment", "ارزیابی رایگان")}
            </h3>
            <h4>
              {t(
                "Discover Your Trading Profile",
                "پروفایل معامله‌گری خود را بشناسید",
              )}
            </h4>
            <p>
              {t(
                "Understand your trading strengths, weaknesses and where to start.",
                "نقاط قوت و ضعف خود را بشناسید و نقطه شروع را پیدا کنید.",
              )}
            </p>
          </div>
          <div className={s.price}>
            <div>
              <bdi>{money(0)}</bdi>
              <span>
                {g.assessment ? "Trader DNA" : t("Placement Test", "تعیین سطح")}
              </span>
            </div>
            <p>
              <Clock3 size={14} aria-hidden />{" "}
              {g.assessment
                ? assessmentLength(fa, g.assessment)
                : planNumber(g.placement, fa) + t(" questions", " سؤال")}
            </p>
          </div>
          <div className={s.action}>
            <Link href={assessmentHref}>
              {assessLabel}
              {linkArrow}
            </Link>
            <p>{t("No Credit Card Required", "بدون نیاز به کارت بانکی")}</p>
          </div>
          {g.assessment > 0 && (
            <div className={s.features}>{renderRows(freeRows)}</div>
          )}
        </article>
        {paid(coach, g.plans[coach.slug], g)}
        {paid(full, g.plans[full.slug], g)}
      </div>
      <section className={s.trust}>
        <h3>
          <ShieldCheck size={19} aria-hidden />
          {test
            ? "Whop Sandbox"
            : t("Secure Checkout Powered by Whop", "پرداخت امن با Whop")}
        </h3>

        <ul>
          {[
            t("One-time Payment", "پرداخت یک‌باره"),
            t("No Automatic Renewal", "بدون تمدید خودکار"),
            t("Access After Payment Confirmation", "دسترسی پس از تأیید پرداخت"),
            t("Applicable Taxes May Apply", "احتمال اعمال مالیات"),
          ].map((item) => (
            <li key={item}>
              <Check size={15} aria-hidden />
              {item}
            </li>
          ))}
        </ul>
        {account && !test ? (
          <details>
            <summary>
              {t("Check payment methods", "بررسی روش‌های پرداخت")}
            </summary>
            <p>{methodsText}</p>
          </details>
        ) : (
          <p>{methodsText}</p>
        )}
      </section>
      <ComparePlans
        open={compareOpen}
        toggle={setCompareOpen}
        guide={g}
        coach={g.plans[coach.slug]}
        full={g.plans[full.slug]}
        fa={fa}
      />
      <PlanFaq
        fa={fa}
        upgrade={!!test || g.upgrade}
        guide={g}
        coach={g.plans[coach.slug]}
        full={g.plans[full.slug]}
        methods={methodsText}
        placement={g.placement}
      />
      <section className={s.final}>
        <h2>
          {result
            ? t("Ready to choose your plan?", "برای انتخاب پلن آماده‌اید؟")
            : t("Not sure which plan fits you?", "در انتخاب پلن تردید دارید؟")}
        </h2>
        {!result && (
          <p>
            {t("Take the free assessment.", "ارزیابی رایگان را انجام دهید.")}
          </p>
        )}
        <Link href={result ? "#plans" : assessmentHref}>
          {result ? t("Review plans", "بررسی پلن‌ها") : assessLabel}
          {linkArrow}
        </Link>
      </section>
    </div>
  );
}
