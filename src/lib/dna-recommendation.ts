import { z } from "zod";
import type { Scores, TextPair } from "./dna";

const pair = (en: string, fa: string): TextPair => ({ en, fa });
export const additionalGoals = [
  {
    id: "build",
    text: pair(
      "Build my first defined strategy",
      "هنوز استراتژی مشخصی ندارم و می‌خواهم یکی بسازم",
    ),
  },
  {
    id: "execute",
    text: pair(
      "Follow my existing strategy more consistently",
      "استراتژی فعلی‌ام را منظم‌تر اجرا کنم",
    ),
  },
  {
    id: "optimize",
    text: pair(
      "Optimize an advanced strategy with deeper backtesting",
      "استراتژی پیشرفته‌ام را با بک‌تست گسترده‌تر بهینه کنم",
    ),
  },
  {
    id: "mentor",
    text: pair(
      "Get personalized AI mentoring and a practice plan",
      "منتورینگ شخصی هوش مصنوعی و برنامه تمرینی بگیرم",
    ),
  },
];

export const criteria = {
  beginner: pair(
    "First trade under six months ago or never",
    "بدون سابقه یا کمتر از شش ماه",
  ),
  build: pair("No defined strategy", "بدون استراتژی مشخص"),
  technical: pair("Technical score below threshold", "نمره تکنیکال زیر آستانه"),
  full: pair("Structured technical education", "آموزش ساختاریافته تکنیکال"),
  optimize: pair(
    "Advanced strategy optimization",
    "بهینه‌سازی پیشرفته استراتژی",
  ),
  mentor: pair(
    "AI mentoring and personal practice",
    "منتورینگ هوشمند و تمرین شخصی",
  ),
  discipline: pair(
    "Experienced · discipline or behavior below threshold",
    "باتجربه با نمره پایین انضباط یا رفتار",
  ),
  risk: pair("Risk score below threshold", "نمره ریسک زیر آستانه"),
  execute: pair("Experienced · existing strategy", "باتجربه با استراتژی مشخص"),
  coaching: pair(
    "Execution, feedback or journaling",
    "اجرا، بازخورد یا ژورنال",
  ),
  basics: pair("Fundamentals only", "فقط مبانی"),
};
export type Signal = keyof typeof criteria;
export const signals = Object.keys(criteria) as Signal[];
export const defaultPolicy = {
  threshold: 60,
  weights: {
    beginner: 90,
    build: 95,
    technical: 80,
    full: 100,
    optimize: 100,
    mentor: 100,
    discipline: 70,
    risk: 70,
    execute: 60,
    coaching: 50,
    basics: 50,
  },
};
const percentage = z.number().int().min(0).max(100);
export const policySchema = z.strictObject({
  threshold: percentage.min(1),
  weights: z.record(z.enum(signals), percentage),
});
export type Policy = z.infer<typeof policySchema>;
export function target(k: Signal) {
  return [
    "beginner",
    "build",
    "technical",
    "full",
    "optimize",
    "mentor",
  ].includes(k)
    ? "FULL_PATH"
    : "COACH";
}
const reasons: Record<Signal, TextPair> = {
  beginner: pair(
    "You’re getting started. A sequence of lessons and guided practice can help you build a foundation.",
    "در شروع مسیر هستید. درس‌های مرحله‌ای و تمرین هدایت‌شده می‌توانند به ساختن پایه کمک کنند.",
  ),
  build: pair(
    "You want to define a strategy. Technical lessons and a personal practice plan can help you test your rules.",
    "می‌خواهید استراتژی مشخصی بسازید. درس‌های تکنیکال و برنامه تمرین شخصی به آزمودن قواعد کمک می‌کنند.",
  ),
  technical: pair(
    "Your chart answers suggest that step-by-step technical lessons could help.",
    "پاسخ‌های مربوط به نمودار نشان می‌دهند که آموزش گام‌به‌گام تکنیکال می‌تواند مفید باشد.",
  ),
  full: pair(
    "You asked for a structured technical analysis course beyond the basics.",
    "آموزش منظم تحلیل تکنیکال فراتر از مبانی را انتخاب کردید.",
  ),
  optimize: pair(
    "You want to refine an advanced strategy. Full Path offers more backtests and a longer market history.",
    "برای بهینه‌سازی استراتژی پیشرفته، مسیر کامل تعداد بک‌تست بیشتر و سابقه بلندتری از بازار ارائه می‌دهد.",
  ),
  mentor: pair(
    "You want personalized practice. Full Path adds a growth plan. Both plans include AI Coach. A separate AI Mentor is currently unavailable.",
    "تمرین شخصی می‌خواهید. مسیر کامل برنامه رشد دارد. هر دو پلن مربی هوشمند دارند و منتور مستقل هوش مصنوعی فعلاً فعال نیست.",
  ),
  discipline: pair(
    "Your recent trade answers suggest checklists and trade reviews could help you follow a routine.",
    "براساس پاسخ‌های شما درباره معاملات اخیر، چک‌لیست و مرور معامله می‌توانند به حفظ نظم کمک کنند.",
  ),
  risk: pair(
    "Your risk answers suggest you could benefit from practicing position sizing and tracking risk limits.",
    "براساس پاسخ‌های ریسک، تمرین تعیین حجم و پایش حد ریسک می‌تواند مفید باشد.",
  ),
  execute: pair(
    "You already have a strategy. Coach includes a journal and checklists to track how closely you follow it.",
    "استراتژی دارید. ژورنال و چک‌لیست‌های Coach برای پیگیری پایبندی به آن در دسترس‌اند.",
  ),
  coaching: pair(
    "You chose trade feedback or execution practice. Coach covers both.",
    "بازخورد معامله یا تمرین اجرا را انتخاب کردید. Coach هر دو را پوشش می‌دهد.",
  ),
  basics: pair(
    "You asked for the basics. Coach includes the introductory module.",
    "مبانی را انتخاب کردید. ماژول مقدماتی در Coach وجود دارد.",
  ),
};
const translated = z.object({ en: z.string(), fa: z.string() });
export const suggestionSchema = z.object({
  version: z.string(),
  plan: z.enum(["COACH", "FULL_PATH", "free", "compare"]),
  reasons: z.array(translated).min(1).max(3),
  uncertain: z.boolean(),
});
export type Suggestion = z.infer<typeof suggestionSchema>;
// Explain the stored decision. Older reports are never rescored on read.
export function savedSuggestion(raw: unknown): Suggestion | undefined {
  const current = suggestionSchema.safeParse(raw);
  if (current.success) return current.data;
  const legacy = z
    .object({
      version: z.literal("goals-1"),
      plan: suggestionSchema.shape.plan,
      goal: z.string().optional(),
    })
    .safeParse(raw);
  if (!legacy.success) return;
  const { plan, version, goal } = legacy.data;
  const reason =
    plan === "free"
      ? pair(
          "You requested the free report only.",
          "فقط گزارش رایگان را خواستید.",
        )
      : plan === "compare"
        ? pair(
            "Your saved report didn’t identify a clear match.",
            "گزارش ثبت‌شده پلن مشخصی پیشنهاد نکرده است.",
          )
        : plan === "FULL_PATH"
          ? reasons.full
          : goal === "basics"
            ? reasons.basics
            : reasons.coaching;
  return { plan, version, uncertain: plan === "compare", reasons: [reason] };
}
export type Profile = { P1?: string; P2?: string; P3?: string; scores: Scores };
export function suggest(
  { P1, P2, P3, scores }: Profile,
  policy: Policy = defaultPolicy,
  revision: number | "preview" = "preview",
): Suggestion {
  const version = "fit-1.r" + revision;
  const neutral = (reason: TextPair, free = false): Suggestion => ({
    version,
    plan: free ? "free" : "compare",
    uncertain: !free,
    reasons: [reason],
  });
  if (P2 === "free")
    return neutral(
      pair(
        "You asked for the free report only. You can compare plans whenever you like.",
        "فقط گزارش رایگان را خواستید. هر زمان مایل بودید می‌توانید پلن‌ها را مقایسه کنید.",
      ),
      true,
    );
  if (!P1 || !P2 || !P3)
    return neutral(
      pair(
        "There isn’t enough information to suggest a plan. Compare both options.",
        "اطلاعات کافی برای پیشنهاد نداریم. هر دو گزینه را مقایسه کنید.",
      ),
    );
  if (P1 === "never" && P3 !== "zero")
    return neutral(
      pair(
        "You reported both no trading experience and completed trades. We can’t confidently suggest a plan.",
        "بی‌تجربگی و داشتن معاملات بسته را هم‌زمان انتخاب کردید. برای پیشنهاد مطمئن اطلاعات سازگار نداریم.",
      ),
    );
  const experienced = P1 === "sixTo12m" || P1 === "over1y";
  const low = (k: keyof Scores) => {
    const { size, count, value } = scores[k];
    return count === size && value !== null && value < policy.threshold;
  };
  const match: Record<Signal, boolean> = {
    beginner: P1 === "never" || P1 === "under6m",
    build: P2 === "build",
    technical: low("T"),
    full: P2 === "full",
    optimize: P2 === "optimize",
    mentor: P2 === "mentor",
    discipline: experienced && (low("D") || low("E")),
    risk: low("R"),
    execute: experienced && P2 === "execute",
    coaching: P2 === "coaching",
    basics: P2 === "basics",
  };
  // Overlapping signals must not amplify the case for an upgrade.
  const ranked = signals
    .filter((k) => match[k] && policy.weights[k] > 0)
    .sort((a, b) => policy.weights[b] - policy.weights[a]);
  const coach = ranked.find((k) => target(k) === "COACH");
  const full = ranked.find((k) => target(k) === "FULL_PATH");
  if (!coach && !full)
    return neutral(
      pair(
        "Your answers don’t point clearly to either plan. Compare their features before deciding.",
        "پاسخ‌ها مزیت مشخصی برای هیچ‌کدام نشان نمی‌دهند. پیش از تصمیم امکانات را مقایسه کنید.",
      ),
    );
  const plan =
    full && (!coach || policy.weights[full] > policy.weights[coach])
      ? "FULL_PATH"
      : "COACH";
  const tied = !!(
    full &&
    coach &&
    policy.weights[full] === policy.weights[coach]
  );
  const partial =
    experienced &&
    ["D", "E"].some((k) => {
      const a = scores[k as "D" | "E"];
      return a.count < a.size;
    });
  const why = ranked.filter((k) => target(k) === plan).map((k) => reasons[k]);
  if (tied)
    why.unshift(
      pair(
        "Both plans fit equally well. Coach is the lower-priced starting point.",
        "تناسب هر دو پلن یکسان است. Coach گزینه کم‌هزینه‌تر برای شروع است.",
      ),
    );
  else if (partial)
    why.unshift(
      pair(
        "This suggestion is tentative because some recent trading habits couldn’t be scored.",
        "به علت کافی نبودن پاسخ‌های مربوط به معاملات اخیر، این پیشنهاد قطعی نیست.",
      ),
    );
  return {
    version,
    plan,
    uncertain: tied || partial,
    reasons: why.slice(0, 3),
  };
}
