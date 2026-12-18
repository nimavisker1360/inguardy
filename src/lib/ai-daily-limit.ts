export const MONTHLY_AI_DAILY_LIMIT = 3;
export const YEARLY_AI_DAILY_LIMIT = 10;
export const TRIAL_AI_LIMIT = 1;
export const AI_RESET_TIME_ZONE = "Asia/Tehran";
export const MIN_YEARLY_PLAN_DAYS = 360;

export function isYearlyPlan(plan: { slug?: string; durationDays: number }) {
  return plan.slug === "pro-yearly" ||
    (plan.durationDays >= MIN_YEARLY_PLAN_DAYS && plan.durationDays <= 366);
}

export function aiDailyLimitLabel(limit: number, language: "en" | "fa") {
  if (language === "fa") {
    return `${limit.toLocaleString("fa-IR")} درخواست هوش مصنوعی در روز`;
  }
  return `${limit} AI ${limit === 1 ? "request" : "requests"} per day`;
}

export const aiDailyResetLabel = {
  en: "Paid plans share AI credits across features. See AI Analysis Credits for the next reset in your time zone.",
  fa: "اعتبار امکانات هوش مصنوعی مشترک است. زمان تمدید را به وقت محلی در بخش اعتبار تحلیل ببینید.",
};

export const aiTrialLimitLabel = {
  en: `${TRIAL_AI_LIMIT} AI request for the entire trial`,
  fa: `${TRIAL_AI_LIMIT.toLocaleString("fa-IR")} درخواست هوش مصنوعی برای کل دوره آزمایشی`,
};

export function aiPaidAllowancesLabel(language: "en" | "fa") {
  const monthly = aiDailyLimitLabel(MONTHLY_AI_DAILY_LIMIT, language);
  const yearly = aiDailyLimitLabel(YEARLY_AI_DAILY_LIMIT, language);
  return language === "fa"
    ? `اشتراک ماهانه ${monthly} و اشتراک سالانه ${yearly} دارد.`
    : `Monthly Pro includes ${monthly}. Yearly Pro includes ${yearly}.`;
}

export function aiDailyAllowanceLabel(language: "en" | "fa") {
  return `${aiPaidAllowancesLabel(language)} ${aiTrialLimitLabel[language]}. ${aiDailyResetLabel[language]}`;
}
