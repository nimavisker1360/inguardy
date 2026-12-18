import {
  quotaFor,
  learningTotals,
  type Benefits,
  type Guide,
  type Quota,
  type Tool,
} from "./plan-guide";

const digits = new Intl.NumberFormat("fa-IR", { useGrouping: false });
export function planNumber(n: number, fa: boolean) {
  return fa ? digits.format(n) : String(n);
}
// Only human-readable comparison labels. Preserve MT5, plan codes and time zones.
function label(v: string, fa: boolean) {
  return fa
    ? v.replace(/(?<![A-Za-z0-9_])\d+(?![A-Za-z0-9_])/g, (part) =>
        part.replace(/\d/g, (d) => digits.format(Number(d))),
      )
    : v;
}
export function allowance(q: Quota, fa: boolean) {
  if (!q.enabled) return fa ? "غیرفعال" : "Not included";
  if (q.unlimited) return fa ? "نامحدود" : "Unlimited";
  return [
    q.daily != null &&
      planNumber(q.daily, fa) +
        (q.mode === "rolling"
          ? fa
            ? " در ۲۴ ساعت"
            : "/24h"
          : fa
            ? " در روز"
            : "/day"),
    q.monthly != null &&
      planNumber(q.monthly, fa) + (fa ? " در ماه" : "/month"),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function reset(q: Quota, fa: boolean) {
  if (!q.enabled || q.unlimited) return "";
  return [
    q.daily != null &&
      (q.mode === "rolling"
        ? fa
          ? "بازه شناور ۲۴ ساعته"
          : "Rolling 24 hours"
        : (fa ? "هر شب ساعت ۰۰:۰۰" : "Daily at 00:00") + " " + q.zone),
    q.monthly != null &&
      (fa ? "روز اول ماه ساعت ۰۰:۰۰" : "First of the month at 00:00") +
        " " +
        q.zone,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function studyTime(ms: number, fa: boolean) {
  const minutes = Math.round(ms / 60000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!fa) return h + "h " + m + "m";
  return [
    h && planNumber(h, fa) + " ساعت",
    (m || !h) && planNumber(m, fa) + " دقیقه",
  ]
    .filter(Boolean)
    .join(" و ");
}
export function historyRange(p: Benefits, fa: boolean) {
  if (p.access?.history === "disabled") return false;
  const years = p.historyYears;
  const range = years
    ? fa
      ? "تا " + planNumber(years, fa) + " سال"
      : "Up to " + years + (years === 1 ? " year" : " years")
    : p.access?.history === "unlimited"
      ? fa
        ? "بدون سقف پلن"
        : "No plan cap"
      : "";
  return (
    [
      range,
      p.historyDays && planNumber(p.historyDays, fa) + (fa ? " روز" : " days"),
    ]
      .filter(Boolean)
      .join(" · ") || false
  );
}
export function runCount(p: Benefits, fa: boolean) {
  if (p.access?.runs === "disabled" || p.access?.backtest === "disabled")
    return false;
  if (p.runs === Number.MAX_SAFE_INTEGER) return fa ? "نامحدود" : "Unlimited";
  return p.runs > 0 && planNumber(p.runs, fa) + (fa ? " در ۲۴ ساعت" : "/24h");
}
type Status = boolean | string;
type Access = (p: Benefits) => Status;
export function comparison(
  g: Guide,
  coach: Benefits,
  full: Benefits,
  fa: boolean,
) {
  const t = (en: string, ir: string) => (fa ? ir : en);
  const cell = (mode: string | undefined, status: Status): Status => {
    if (!status || mode === "disabled") return false;
    if (typeof status === "string") return label(status, fa);
    if (mode === "advanced") return t("Advanced", "پیشرفته");
    if (mode === "basic") return t("Basic", "پایه");
    if (mode === "limited") return t("Basic", "پایه");
    if (mode === "unlimited") return t("Unlimited", "نامحدود");
    return status;
  };
  const row = (
    key: string,
    name: string,
    local: string,
    hint: string,
    ir: string,
    paid: Access = () => true,
    free: Status = false,
  ) => ({
    key,
    name: label(t(name, local), fa),
    hint: label(t(hint, ir), fa),
    values: [
      cell(g.freeAccess?.[key], free),
      cell(coach.access?.[key], paid(coach)),
      cell(full.access?.[key], paid(full)),
    ],
  });
  const all = (
    key: string,
    name: string,
    local: string,
    hint: string,
    ir: string,
  ) => row(key, name, local, hint, ir, () => !!g.assessment, !!g.assessment);
  const ai =
    (tool: Tool): Access =>
    (p) => {
      const q = quotaFor(p, tool);
      const range = g.costRanges?.[tool];
      if (!q.enabled || range === null) return false;
      const cost = range
        ? range.min === range.max ? range.min : range.min + "–" + range.max
        : g.costs?.[tool];
      const pool = p.tools[tool]
        ? allowance(q, fa) + " · " + reset(q, fa)
        : t("Shared Credits", "اعتبار مشترک");
      return pool + (cost ? " · " + cost : "");
    };
  const count = (n: number | null) =>
    n === null ? t("Unlimited", "نامحدود") : n > 0 && String(n);
  const learns = (p: Benefits) =>
    p.technical ? true : p.foundations && t("Foundations", "مبانی");
  const n = (p: Benefits, key: "videos" | "quizzes" | "modules") =>
    learningTotals(g, p)[key];
  const advanced = (p: Benefits) =>
    p.advanced ?? p.access?.backtest === "advanced";
  const enabled = (key: string) => (p: Benefits) =>
    !!p.access?.[key] && p.access[key] !== "disabled";
  const groups = [
    {
      title: t("Assessment & Profile", "ارزیابی و پروفایل"),
      rows: [
        all(
          "dna",
          "Trader DNA Assessment",
          "ارزیابی Trader DNA",
          g.assessment + " questions about trading habits, knowledge and risk.",
          g.assessment + " سؤال درباره عادت‌ها، دانش و تصمیم‌های ریسک",
        ),
        all(
          "profile",
          "Trader Profile",
          "پروفایل معامله‌گر",
          "See the profile derived from your answers.",
          "نمایش سبک معاملاتی براساس پاسخ‌ها",
        ),
        all(
          "profile",
          "Strengths & Weaknesses",
          "نقاط قوت و ضعف",
          "See which skills need more practice.",
          "شناسایی مهارت‌های نیازمند تمرین",
        ),
        all(
          "recommendations",
          "Personalized Recommendations",
          "پیشنهاد شخصی",
          "Your goals guide the suggested next step.",
          "پیشنهاد گام بعدی براساس هدف شما",
        ),
      ],
    },
    {
      title: t("Trading Journal", "ژورنال معاملاتی"),
      rows: [
        row(
          "journal",
          "Manual Trade Entry",
          "ثبت دستی",
          "Log positions without a broker connection.",
          "ثبت معامله بدون اتصال به کارگزار",
          (p) => count(p.trades),
        ),
        row(
          "sync",
          "MT5 Synchronization",
          "همگام‌سازی MT5",
          "Import trades from a supported MetaTrader 5 account.",
          "دریافت معاملات حساب متاتریدر ۵ سازگار",
        ),
        row(
          "trades",
          "Trade Management",
          "مدیریت معامله",
          "Track open and closed positions.",
          "پیگیری موقعیت‌های باز و بسته",
        ),
        row(
          "daily",
          "Daily Journal",
          "ژورنال روزانه",
          "Record your daily routine and notes.",
          "ثبت روال و یادداشت روزانه",
        ),
        row(
          "images",
          "Trade Screenshots",
          "تصاویر معامله",
          "Attach chart images to a trade.",
          "پیوست تصویر نمودار به معامله",
          (p) => count(p.screenshots),
        ),
        row(
          "trades",
          "Trade Review",
          "مرور معاملات",
          "Compare execution with your original plan.",
          "مقایسه اجرا با برنامه اولیه",
        ),
        row(
          "trades",
          "Account Management",
          "مدیریت حساب",
          "Organize trades by trading account.",
          "تفکیک معاملات بین حساب‌ها",
        ),
        row(
          "trades",
          "Psychological Review",
          "بررسی روان‌شناسی",
          "Record emotions around a trade.",
          "ثبت احساسات پیرامون معامله",
        ),
      ],
    },
    {
      title: t("Strategy & Discipline", "استراتژی و انضباط"),
      rows: [
        row(
          "playbooks",
          "Strategy Builder",
          "ساخت استراتژی",
          "Define entry, exit and management rules.",
          "تعریف قوانین ورود، خروج و مدیریت",
        ),
        row(
          "playbooks",
          "Manual Playbooks",
          "پلی‌بوک دستی",
          "Save reusable setups without using AI credits.",
          "ذخیره الگو بدون مصرف اعتبار هوش مصنوعی",
          (p) => (p.access?.playbooks === "unlimited" ? count(null) : true),
        ),
        row(
          "strategy",
          "AI Playbook Generator",
          "ساخت پلی‌بوک با هوش مصنوعی",
          "Create a new draft. Advanced access also lets you revise existing playbooks.",
          "ساخت پیش‌نویس جدید. دسترسی پیشرفته امکان اصلاح نسخه‌های قبلی را هم دارد.",
          (p) =>
            ai("Create with AI")(p) &&
            (p.access?.strategy === "advanced"
              ? t("Create + revise", "ساخت و اصلاح")
              : t("New drafts", "ساخت جدید")),
        ),
        row(
          "checklists",
          "Pre-Trade Checklist",
          "چک‌لیست قبل از معامله",
          "Check your setup before entry.",
          "بررسی شرایط قبل از ورود",
          (p) => count(p.checklists),
        ),
        row(
          "checklists",
          "During-Trade Checklist",
          "چک‌لیست حین معامله",
          "Follow your management rules while a trade is open.",
          "بررسی قوانین مدیریت موقعیت باز",
          (p) => count(p.checklists),
        ),
        row(
          "checklists",
          "Post-Trade Checklist",
          "چک‌لیست پس از معامله",
          "Complete a review after exit.",
          "مرور اجرا پس از خروج",
          (p) => count(p.checklists),
        ),
        row(
          "checklists",
          "Checklist History",
          "تاریخچه چک‌لیست",
          "Revisit earlier checklist runs.",
          "مرور اجراهای پیشین چک‌لیست",
        ),
        row(
          "checklists",
          "Rule Compliance",
          "پایبندی به قوانین",
          "Track rule adherence across trades.",
          "پیگیری رعایت قوانین در معاملات",
        ),
        row(
          "tilt",
          "Tilt Check",
          "کنترل هیجان",
          "Reflect on your emotional state before trading.",
          "بررسی وضعیت احساسی پیش از معامله",
        ),
      ],
    },
    {
      title: t("AI Trading Coach", "مربی هوشمند"),
      rows: [
        row(
          "credits",
          "AI Credits",
          "اعتبار هوش مصنوعی",
          "Shared balance for tools without a separate allowance.",
          "سهمیه مشترک ابزارهای بدون سقف مستقل",
          (p) => p.credits.enabled && allowance(p.credits, fa),
        ),
        row(
          "assistant",
          "AI Assistant",
          "دستیار هوشمند",
          "Ask questions about journal data.",
          "پرسش درباره داده‌های ژورنال",
          ai("AI Assistant"),
        ),
        row(
          "coach",
          "AI Pre-Trade Analysis",
          "تحلیل پیش از معامله",
          "Review the setup before entry.",
          "بررسی موقعیت پیش از ورود",
          ai("AI Coach"),
        ),
        row(
          "review",
          "AI Post-Trade Analysis",
          "تحلیل پس از معامله",
          "Get feedback on a logged trade.",
          "دریافت بازخورد معامله ثبت‌شده",
          ai("Trade Review"),
        ),
        row(
          "zones",
          "AI Chart Analysis",
          "تحلیل هوشمند نمودار",
          "Identify market zones on supported charts.",
          "شناسایی نواحی بازار در نمودارهای پشتیبانی‌شده",
          ai("Market Zones"),
        ),
        row(
          "behavior",
          "AI Performance Review",
          "مرور هوشمند عملکرد",
          "Basic includes discipline feedback. Advanced adds custom weights, simulation and archived weeks.",
          "پایه شامل بازخورد انضباط است. پیشرفته وزن سفارشی، شبیه‌سازی و بایگانی هفته‌ها را هم دارد.",
          (p) =>
            ai("Discipline Coach")(p) &&
            (p.access?.behavior === "advanced"
              ? t("Custom weights + history", "وزن سفارشی و تاریخچه")
              : t("Score + feedback", "امتیاز و بازخورد")),
        ),
        row(
          "strategy",
          "AI Strategy Generation",
          "تولید استراتژی",
          "Draft strategy rules from your instructions.",
          "پیش‌نویس قوانین براساس توضیح شما",
          ai("Create with AI"),
        ),
        row(
          "weekly",
          "AI Weekly Reports",
          "گزارش هفتگی هوشمند",
          "Basic summarizes the week. Advanced also breaks down results in detail.",
          "پایه خلاصه هفته است و پیشرفته شامل جزئیات تحلیلی است.",
          (p) =>
            ai("Weekly Report")(p) &&
            (p.access?.weekly === "advanced"
              ? t("Detailed breakdown", "تحلیل تفصیلی")
              : t("Summary", "خلاصه")),
        ),
        row(
          "chat",
          "Trade Chat",
          "گفت‌وگوی معامله",
          "Ask about a particular trade.",
          "پرسش درباره یک معامله",
          ai("Trade Chat"),
        ),
        row(
          "explain",
          "Backtest Report",
          "گزارش بک‌تست",
          "Explain simulation results.",
          "شرح نتیجه شبیه‌سازی",
          ai("Backtest Report"),
        ),
      ],
    },
    {
      title: t("Risk Management", "مدیریت ریسک"),
      rows: [
        row(
          "risk",
          "Risk Guardian",
          "محافظ ریسک",
          "Monitor your account rules.",
          "پایش قوانین حساب",
        ),
        row(
          "risk",
          "Risk Calculator",
          "ماشین حساب ریسک",
          "Estimate position size using your stop distance.",
          "محاسبه حجم با فاصله حد ضرر",
        ),
        row(
          "risk",
          "Daily Loss Protection",
          "پایش زیان روزانه",
          "Track daily loss limits. Alerts cannot prevent losses.",
          "کنترل سقف زیان روزانه با هشدار و بدون تضمین",
        ),
        row(
          "risk",
          "Drawdown Monitoring",
          "پایش افت سرمایه",
          "Measure declines from peak equity.",
          "سنجش کاهش از اوج سرمایه",
        ),
        row(
          "risk",
          "Overtrading Detection",
          "تشخیص بیش‌معامله‌گری",
          "Check trading frequency against your limits.",
          "مقایسه تعداد معاملات با سقف تعیین‌شده",
        ),
        row(
          "risk",
          "Risk Alerts",
          "هشدار ریسک",
          "Receive notifications for monitored risk conditions.",
          "اعلان وضعیت‌های ریسک تحت پایش",
        ),
      ],
    },
    {
      title: t("Market Intelligence", "تحلیل بازار"),
      rows: [
        row(
          "replay",
          "Market Replay",
          "بازپخش بازار",
          "Practice on historical candles.",
          "تمرین روی کندل‌های گذشته",
        ),
        row(
          "radar",
          "Liquidity Radar",
          "رادار نقدینگی",
          "Basic adds your MT5 feed and archive ranges. Advanced adds multi-window sweeps and volatility analysis. Estimates from price data are not an order book.",
          "پایه شامل اتصال MT5 و بازه‌های آرشیو است. پیشرفته تحلیل چندبازه‌ای و نوسان هم دارد. برآورد مبتنی بر قیمت با دفتر سفارش واقعی تفاوت دارد.",
          (p) =>
            g.radar !== "none" &&
            (p.access?.radar === "limited" ? t("Demo", "نمایشی") : true),
          g.radar === "free" && t("Demo", "نمایشی"),
        ),
        row(
          "scan",
          "Market Scanner",
          "اسکنر بازار",
          "Explore market context on supported instruments.",
          "بررسی وضعیت نمادهای پشتیبانی‌شده",
          ai("Market Radar"),
        ),
        row(
          "_",
          "Economic Calendar",
          "تقویم اقتصادی",
          "Check scheduled economic releases.",
          "مشاهده زمان انتشار داده اقتصادی",
        ),
        row(
          "_",
          "TradingView Charts",
          "نمودار TradingView",
          "Open embedded TradingView charts.",
          "مشاهده نمودار تعبیه‌شده تریدینگ‌ویو",
        ),
      ],
    },
    {
      title: t("Backtesting & Optimization", "بک‌تست و بهینه‌سازی"),
      rows: [
        row(
          "backtest",
          "AI Backtest",
          "بک‌تست هوشمند",
          "Extract a strategy with AI. Running the simulation itself uses no AI credits.",
          "استخراج استراتژی با هوش مصنوعی از اعتبار استفاده می‌کند. اجرای شبیه‌سازی اعتبار مصرف نمی‌کند.",
          ai("AI Backtest"),
        ),
        row(
          "runs",
          "Backtest Runs",
          "اجرای بک‌تست",
          "Simulation runs in a rolling 24-hour window. Each slot returns after 24 hours.",
          "اجرای شبیه‌سازی در بازه شناور ۲۴ ساعت. ظرفیت هر اجرا بعد از ۲۴ ساعت بازمی‌گردد.",
          (p) => runCount(p, fa),
        ),
        row(
          "history",
          "Historical Data Range",
          "بازه داده‌های تاریخی",
          "Maximum per request. Coverage depends on symbol, timeframe and data source.",
          "حداکثر بازه هر درخواست. پوشش به نماد، تایم‌فریم و منبع بستگی دارد.",
          (p) => historyRange(p, fa),
        ),
        row(
          "history",
          "Candle limit",
          "سقف کندل",
          "Maximum timeframe slots per request.",
          "سقف تعداد کندل هر درخواست.",
          (p) => (p.candles ? String(p.candles) : false),
        ),
        row(
          "parallel",
          "Concurrent jobs",
          "کار هم‌زمان",
          "Concurrent strategy and simulation jobs.",
          "کارهای هم‌زمان استراتژی و شبیه‌سازی.",
          (p) =>
            p.access?.parallel === "unlimited" ? true : String(p.concurrent),
        ),
        row(
          "drafts",
          "Strategy drafts",
          "پیش‌نویس استراتژی",
          "New AI drafts per rolling minute.",
          "تعداد پیش‌نویس در یک دقیقه شناور.",
          (p) =>
            p.access?.drafts === "unlimited"
              ? true
              : p.draftsPerMinute + t("/min", " در دقیقه"),
        ),
        row(
          "backtest",
          "AI job limit",
          "سقف درخواست هوشمند",
          "Additional rolling cap for playbook generation, strategy extraction and report explanations.",
          "سقف مشترک ساخت پلی‌بوک، استخراج استراتژی و توضیح گزارش.",
          (p) => p.jobs !== undefined && p.jobs + t("/24h", " در ۲۴ ساعت"),
        ),
        row(
          "backtest",
          "Strategy comparison",
          "مقایسه استراتژی",
          "Basic supports individual simulations. Advanced also compares alternative settings.",
          "در پایه هر شبیه‌سازی مستقل است. در پیشرفته تنظیمات جایگزین هم مقایسه می‌شوند.",
          (p) => advanced(p) && t("Included", "دارد"),
        ),
        row(
          "backtest",
          "Walk-forward validation",
          "اعتبارسنجی پیش‌رونده",
          "Test parameters in successive time windows with advanced backtesting.",
          "آزمون پارامترها در بازه‌های متوالی با بک‌تست پیشرفته.",
          (p) => advanced(p) && t("Included", "دارد"),
        ),
        row(
          "optimizer",
          "Advanced Strategy Optimizer",
          "بهینه‌ساز پیشرفته استراتژی",
          "Optimize strategy parameters.",
          "بهینه‌سازی پارامترهای استراتژی.",
          enabled("optimizer"),
        ),
      ],
    },
    {
      title: t("Analytics & Reports", "تحلیل و گزارش"),
      rows: [
        row(
          "analytics",
          "Performance Dashboard",
          "داشبورد عملکرد",
          "Review account and trade metrics.",
          "مرور شاخص‌های معاملات و حساب",
        ),
        row(
          "analytics",
          "Advanced Reports",
          "گزارش پیشرفته",
          "Break performance down across multiple dimensions.",
          "تفکیک عملکرد در چند بُعد",
          (p) => p.analytics,
        ),
        row(
          "analytics",
          "Win Rate Analysis",
          "تحلیل نرخ برد",
          "Review the share of winning trades.",
          "نسبت معاملات سودده",
        ),
        row(
          "analytics",
          "Profit Factor",
          "ضریب سود",
          "Compare gross gains with gross losses.",
          "نسبت سود ناخالص به زیان ناخالص",
        ),
        row(
          "analytics",
          "Trading Calendar",
          "تقویم معاملاتی",
          "Review results by trading day.",
          "مرور نتایج روزانه",
        ),
        row(
          "analytics",
          "Session Analysis",
          "تحلیل جلسه معاملاتی",
          "Compare results across trading sessions.",
          "مقایسه نتایج جلسات بازار",
        ),
        row(
          "analytics",
          "Risk/Reward Analytics",
          "نسبت ریسک و بازده",
          "Review results relative to risk.",
          "بررسی بازده نسبت به ریسک",
        ),
      ],
    },
    {
      title: t("Challenges & Community", "چالش و جامعه"),
      rows: [
        row(
          "challenges",
          "Verified Trading Challenges",
          "چالش تأییدشده",
          "Requires an active direct MT5 connection with a successful sync.",
          "نیازمند اتصال مستقیم فعال MT5 و همگام‌سازی موفق",
        ),
        row(
          "leaderboard",
          "Leaderboard",
          "جدول رتبه‌بندی",
          "Compare verified challenge results.",
          "مقایسه نتایج چالش‌های تأییدشده",
        ),
        row(
          "prop",
          "Prop Firm Tools",
          "ابزار پراپ",
          "Monitor evaluation rules and loss limits.",
          "پایش قوانین ارزیابی و سقف ضرر",
        ),
        row(
          "behavior",
          "Discipline Tracking",
          "پیگیری انضباط",
          "Review adherence to your trading routine.",
          "مرور پایبندی به روال معاملاتی",
        ),
      ],
    },
    {
      title: t("Education", "آموزش"),
      rows: [
        row(
          "foundations",
          "Foundations of Trading",
          "مبانی معامله‌گری",
          "Start with Module 1.",
          "شروع با ماژول اول",
          (p) => p.foundations,
        ),
        row(
          "technical",
          "Technical Analysis Course",
          "دوره تحلیل تکنیکال",
          "Access published technical modules during your term.",
          "دسترسی به ماژول‌های منتشرشده طی اشتراک",
          (p) => p.technical,
        ),
        row(
          "_",
          "Video Lessons",
          "درس ویدیویی",
          "Total published videos across eligible courses.",
          "مجموع ویدیوهای منتشرشده دوره‌های مجاز",
          (p) => n(p, "videos") > 0 && String(n(p, "videos")),
        ),
        row(
          "placement",
          "Placement Test",
          "آزمون تعیین سطح",
          "Find your course entry point. A free profile does not unlock lessons.",
          "یافتن نقطه شروع دوره بدون باز شدن درس‌ها در حالت رایگان",
          (p) =>
            p.placement && t(g.placement + " questions", g.placement + " سؤال"),
          !!g.placement && t(g.placement + " questions", g.placement + " سؤال"),
        ),
        row(
          "_",
          "Learning Modules",
          "ماژول آموزشی",
          "Published modules with available videos.",
          "ماژول‌های منتشرشده دارای ویدیو.",
          (p) => n(p, "modules") > 0 && String(n(p, "modules")),
        ),
        row(
          "_",
          "Learning Duration",
          "زمان آموزش",
          "Total running time of eligible published videos.",
          "مجموع زمان ویدیوهای منتشرشده قابل دسترسی.",
          (p) =>
            !!learningTotals(g, p).durationMs &&
            studyTime(learningTotals(g, p).durationMs, fa),
        ),
        row(
          "_",
          "Interactive Quizzes",
          "آزمون تعاملی",
          "One quiz per eligible quiz-based lesson.",
          "آزمون درس‌های دارای پرسش",
          (p) => n(p, "quizzes") > 0 && String(n(p, "quizzes")),
        ),
        row(
          "path",
          "Personalized Learning Path",
          "مسیر یادگیری شخصی",
          "Placement guides your starting lesson within your courses.",
          "انتخاب درس شروع براساس تعیین سطح",
          learns,
        ),
        row(
          "_",
          "Progress Tracking",
          "پیگیری پیشرفت",
          "Resume eligible lessons and track completion.",
          "ادامه درس‌های مجاز و پیگیری تکمیل",
          learns,
        ),
        row(
          "_",
          "Sequential Unlocking",
          "باز شدن مرحله‌ای",
          "Meet each required milestone to continue.",
          "تکمیل پیش‌نیاز برای ادامه",
          learns,
        ),
        row(
          "certificate",
          "Completion Certificate",
          "گواهی پایان دوره",
          "Requires eligible Full Path access and completed coursework.",
          "نیازمند دسترسی مسیر کامل و تکمیل الزامات دوره",
          (p) => p.technical && p.foundations,
        ),
        row(
          "_",
          "New Course Lessons",
          "درس‌های جدید",
          "Newly published lessons within your course access while active.",
          "دروس جدید دوره‌های مجاز در زمان اعتبار اشتراک",
          learns,
        ),
      ],
    },
    {
      title: t("AI Trading Mentor", "منتور هوش مصنوعی"),
      rows: [
        row(
          "mentor",
          "Personalized AI Trading Mentor",
          "منتور شخصی هوش مصنوعی",
          "Personalized mentoring across sessions.",
          "منتورینگ شخصی در جلسات مختلف.",
          enabled("mentor"),
        ),
      ],
    },
    {
      title: t("Personalized Growth Plan", "برنامه رشد شخصی"),
      rows: [
        row(
          "improvement",
          "Practice plan",
          "برنامه تمرین",
          "Daily practice based on your profile, progress and trading activity. Uses no AI credits.",
          "تمرین روزانه براساس پروفایل، پیشرفت و فعالیت معاملاتی، بدون مصرف اعتبار هوش مصنوعی.",
          (p) =>
            enabled("improvement")(p) &&
            !!g.growthDays &&
            g.growthDays + t(" days", " روز"),
        ),
        row(
          "improvement",
          "Weekly progress reviews",
          "مرور هفتگی پیشرفت",
          "Record evidence of practice and compare progress with the starting point.",
          "ثبت شواهد تمرین و مقایسه پیشرفت با شروع برنامه.",
          enabled("improvement"),
        ),
        row(
          "improvement",
          "Practice reminders",
          "یادآور تمرین",
          "Optional in-app reminders for practice or review days.",
          "یادآوری اختیاری داخل برنامه برای روزهای تمرین یا مرور.",
          enabled("improvement"),
        ),
      ],
    },
  ];
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => row.values.some(Boolean)),
    }))
    .filter((group) => group.rows.length);
}
