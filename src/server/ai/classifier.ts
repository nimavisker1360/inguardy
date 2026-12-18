import type { Action } from "@/lib/ai-cost";

// The integer here is the default tier, not a provider override.
export const matrix = {
  winRate: 0,
  profitFactor: 0,
  drawdown: 0,
  riskReward: 0,
  positionSize: 0,
  tradingStatistics: 0,
  riskGuardian: 0,
  checklistValidation: 0,
  backtestEngine: 0,
  indicators: 0,
  quizScoring: 0,
  subscriptionMath: 0,
  generalChat: 1,
  faq: 1,
  translation: 1,
  journalSummary: 1,
  tradeClassification: 1,
  simplePlaybook: 1,
  checklistGeneration: 1,
  education: 1,
  lessonSummary: 1,
  basicRecommendation: 1,
  preTrade: 2,
  postTrade: 2,
  psychology: 2,
  tradingCoach: 2,
  standardChart: 2,
  strategyGeneration: 2,
  backtestRules: 2,
  weeklyReport: 2,
  playbookImprovement: 2,
  riskExplanation: 2,
  behavior: 2,
  advancedMentor: 3,
  complexChart: 3,
  multiTimeframe: 3,
  advancedLiquidity: 3,
  optimization: 3,
  deepBehavior: 3,
  monthlyReport: 3,
  growthPlan: 3,
  strategyComparison: 3,
  chartAndHistory: 3,
} as const;
export type Task = keyof typeof matrix;
export const defaults: Record<Action, Task> = {
  "AI Assistant": "generalChat",
  "Trade Review": "postTrade",
  "Market Zones": "standardChart",
  "Create with AI": "strategyGeneration",
  "AI Backtest": "backtestRules",
  "Backtest Report": "behavior",
  "Trade Chat": "tradingCoach",
  "AI Coach": "tradingCoach",
  "Market Radar": "standardChart",
  "Discipline Coach": "behavior",
  "Weekly Report": "weeklyReport",
  "AI Trading Mentor": "advancedMentor",
  "AI Monthly Report": "monthlyReport",
  "AI Personalized Plan": "growthPlan",
  Other: "generalChat",
};
export const features: Partial<Record<Task, Action>> = {
  preTrade: "AI Coach",
  postTrade: "Trade Review",
  tradingCoach: "AI Coach",
  psychology: "Trade Review",
  standardChart: "Market Zones",
  complexChart: "Market Zones",
  multiTimeframe: "Market Zones",
  chartAndHistory: "Market Zones",
  advancedLiquidity: "Market Radar",
  simplePlaybook: "Create with AI",
  strategyGeneration: "Create with AI",
  playbookImprovement: "Create with AI",
  backtestRules: "AI Backtest",
  behavior: "Discipline Coach",
  deepBehavior: "Discipline Coach",
  weeklyReport: "Weekly Report",
  advancedMentor: "AI Trading Mentor",
  monthlyReport: "AI Monthly Report",
  growthPlan: "AI Personalized Plan",
  optimization: "AI Backtest",
  strategyComparison: "AI Backtest",
};
export type Signals = {
  prompt: string;
  feature?: Action;
  task?: Task;
  language?: Language | "auto";
  images?: number;
  charts?: number;
  trades?: number;
  timeframes?: number;
  historyBytes?: number;
  strategyRules?: number;
  accuracy?: "standard" | "high";
  reasoning?: "standard" | "deep";
  structured?: boolean;
};
const trade = /trades?|معامل|ترید|صفق|işlem|operaci[oó]n|сдел|交易/u;
const count =
  /how many|number of|\bcount\b|تعداد|چند|چقدر|كم|عدد|kaç|sayısı|cu[aá]nt|cantidad|сколько|число|多少|几笔/u;
const chart =
  /charts?|images?|چارت|نمودار|تصویر|صورة|رسم بياني|grafik|gráfic|график|图表|图片/u;
const multi =
  /multi[ -]?time|different time|چند.*(?:تایم|بازه)|تایم.{0,15}مختلف|أطر.*متعددة|farklı zaman|varios marcos|нескольк.*тайм|多周期/u;
const deep =
  /deep|in.depth|advanced|complex|عمیق|پیچیده|پیشرفته|معمق|متقدم|derin|gelişmiş|profund|avanzad|глубок|сложн|深入|高级/u;
const why =
  /why|loss(?:es)?|losing|lost|چرا|ضرر|زیان|لماذا|خس|neden|zarar|por qué|perdí|почему|убыт|为什么|亏损/u;
const summary =
  /summari[sz]|summary|خلاصه|ملخص|لخص|özet|resum|итог|сводк|总结|摘要/u;
const comparison = /compar|مقایسه|قارن|karşılaştır|сравн|比较|对比/u;
const strategies =
  /strateg|استراتژی|استراتيجي|strateji|estrategia|стратег|策略/u;
const behavior =
  /psych|behavio|روان|رفتار|نفسي|سلوك|psikolo|davranış|psicol|conduct|псих|поведен|心理|行为/u;
const localMetrics = [
  [
    /win ?rate|نرخ برد|درصد برد|نسبة الفوز|kazanma oran(?:ım|ı)?|tasa de (?:aciertos?|éxito|victorias?)|porcentaje de (?:acierto|victoria)|процент (?:побед|выигрыш)|винрейт|胜率/u,
    "winRate",
  ],
  [
    /profit factor|ضریب سود|(?:عامل|معامل) الربح|k[âa]r faktörü?|factor de beneficio|профит.фактор|盈利因子/u,
    "profitFactor",
  ],
  [
    /drawdown|افت سرمایه|افت حساب|تراجع|düşüş|caída máxima|просадк[аиу]?|(?:最大)?回撤/u,
    "drawdown",
  ],
  [
    /risk.?reward|\brr\b|ریسک به (?:ریوارد|بازده)|ریسک به سود|المخاطرة (?:إلى )?العائد|risk.getiri|riesgo.beneficio|риск[ /-]+прибыль|风险回报/u,
    "riskReward",
  ],
  [
    /position siz|اندازه موقعیت|حجم معامله|حجم الصفقة|pozisyon boyut|tamaño de posición|размер позици|仓位/u,
    "positionSize",
  ],
  [
    /net (?:profit|p&?l|pnl)|\bp&?nl?\b|سود (?:و زیان )?خالص|صافي الربح|net k[âa]r|beneficio neto|ganancia neta|чистая прибыль|净利润|净盈亏/u,
    "netPnl",
  ],
  [
    /expectancy|امید ریاضی|امید معاملاتی|التوقع الرياضي|التوقع|beklenti|esperanza|(?:мат)?ожидани[ея]|期望/u,
    "expectancy",
  ],
  [
    /average (?:win|profit)|میانگین (?:سود|برد)|متوسط الربح|ortalama kazanç|ganancia media|beneficio medio|средн[а-я]+ прибыль|平均盈利/u,
    "averageWin",
  ],
  [
    /average (?:loss|win[s]? ?[\/&] ?loss|wins? and loss)|میانگین (?:ضرر|زیان|باخت|سود و زیان|سود و ضرر|برد و باخت)|متوسط الخسارة|ortalama zarar|pérdida media|средн[а-я]+ убыток|平均亏损/u,
    "averageLoss",
  ],
  [
    /consecutive wins?|win(?:ning)? streak|(?:برد و باخت|برد)(?:های)? (?:پیاپی|متوالی)|أرباح متتالية|فوز متتالي|üst üste kazanç|victorias consecutivas|побед[а-я]* подряд|连胜/u,
    "consecutiveWins",
  ],
  [
    /consecutive (?:loss(?:es)?|wins? ?[\/&] ?loss|wins? and loss)|los(?:s|ing) streak|(?:باخت|ضرر|زیان)(?:های)? (?:پیاپی|متوالی)|خسائر متتالية|üst üste zarar|pérdidas consecutivas|убытк[а-я]* подряд|поражений подряд|连亏|连败/u,
    "consecutiveLosses",
  ],
  [
    /trade count|number of trades|تعداد معاملات|عدد الصفقات|işlem sayısı|número de operaciones|количество сделок|交易笔数/u,
    "tradingStatistics",
  ],
] as const;
export type Metric = Exclude<(typeof localMetrics)[number][1], "positionSize">;
export function requestedMetrics(s: string): Metric[] {
  const keys = new Set<Metric>();
  for (const [pattern, key] of localMetrics)
    if (key !== "positionSize" && pattern.test(s)) keys.add(key);
  if (
    trade.test(s) &&
    count.test(s) &&
    (!keys.size ||
      /how many|چند معامله|كم صفقة|kaç işlem|cuántas|сколько|多少/u.test(s))
  )
    keys.add("tradingStatistics");
  if (plainProfit.test(stripMetrics(s))) keys.add("netPnl");
  return [...keys];
}
const plainProfit =
  /(?<!\p{L})(?:profit|profits|سود|ربح|kâr|beneficio|ganancia|прибыль)(?!\p{L})|利润/u;
export const performanceWords =
  /performance|عملکرد|أداء|performans|rendimiento|результативность|表现/u;
export const unsupportedMetric =
  /\b(?:sharpe|sortino|median|volatility|roi|fees?|commission|volume)\b|شارپ|سورتینو|کارمزد|میانه|تقلبات|oynaklık|volatilidad|шарп|夏普/u;
export function stripMetrics(s: string) {
  for (const [pattern, key] of localMetrics)
    if (key !== "positionSize")
      s = s.replace(new RegExp(pattern.source, "gu"), " ");
  return s;
}
export function withoutMetrics(s: string) {
  return stripMetrics(s)
    .replace(plainProfit, " ")
    .replace(performanceWords, " ");
}
export const compareSeparator =
  /\s+(?:vs\.?|versus|compared (?:with|to)|with|against|با|مقابل|مقارنة مع|ile|con|contra|против|с)\s+|对比|相比|比起|和/u;
export const compareCommand =
  /compar(?:e|ison|a)|مقایسه|قارن|karşılaştır|сравн|比较|对比/u;
export const recentTrades =
  /(?:last|previous|past|son|önceki|últim[oa]s|anteriores|[آا]خر|последн[а-я]+|предыдущ[а-я]+|最近|过去|近|之前)\s*\d+\s*(?:(?:winning|losing|profitable|kârlı|zararlı|прибыльных|убыточных|برنده|بازنده)\s+)?(?:trades?|معاملات|معامله|ترید|صفقات|صفقة|işlem|operaciones|сделок|笔)|\d+\s*(?:معامله|ترید|صفقة|صفقات)(?:\s+(?:سودده|زیانده|برنده|بازنده|رابحة|خاسرة))?\s*(?:آخر|اخیر|قبل|قبلی|گذشته|الأخيرة|السابقة)/u;
export const digits = (s: string) =>
  s.replace(/[۰-۹٠-٩]/g, (c) => String(c.charCodeAt(0) % 16));
export const languages = ["en", "fa", "ar", "tr", "es", "ru", "zh"] as const;
export type Language = (typeof languages)[number];
export function detectLanguage(text: string, hint?: string): Language {
  const s = digits(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u0307/g, "");
  const fallback = languages.find((l) => l === hint) ?? "en";
  if (/[\u4e00-\u9fff]/u.test(s)) return "zh";
  if (/[а-яё]/u.test(s)) return "ru";
  if (/[\u0620-\u06d3]/u.test(s)) {
    if (
      /[پچژگکی]|عملکرد|سود معاملات|امروز|معاملاتم|هفته|دیروز|نرخ برد|ضریب|افت سرمایه|خلاصه|سلام به|ماه گذشته|را حساب/u.test(
        s,
      )
    )
      return "fa";
    if (
      /[ةأإى]|الصفق|اليوم|كم |عدد |تداول|تقرير|ربح|صفقات|تراجع|احسب|المخاطر|لخص|لماذا|ترجم|اشرح|تحليل|مرحبا|السوق|سلوك|الاسبوع/u.test(
        s,
      )
    )
      return "ar";
    return fallback === "ar" ? "ar" : "fa";
  }
  if (
    /[ğışçüö]|beklenti|londra|net kâr|bugün|neden|işlem|kazanma|gecen hafta|bu ay|son \d+|merhaba|grafik|hafta|aylık|hesapla|açıkla|koruyucu|getiri|pozisyon|zarar|yatırım/u.test(
      s,
    )
  )
    return "tr";
  if (
    /[áéíóúñ¿]|rendimiento|ganancia|esperanza|victorias|londres|resum|mi diario|operacion|hola|ayer|hoy|semana|informe|explica(?:r|\b)|beneficio|riesgo|operar|acierto|calcula\b|traduc|estrategia|por que|este mes|mes pasado/u.test(
      s,
    )
  )
    return "es";
  if (
    /\b(?:i|my|how|what|why|show|please|performance|profit|win rate|profit factor|drawdown|risk|trades|today|yesterday|this|last|summari[sz]e|explain|hello|review|report)\b/u.test(
      s,
    )
  )
    return "en";
  return fallback;
}
function intent(s: string, n: number, images: number, frames: number): Task {
  if (/translat|ترجمه|ترجم|çevir|traduc|перев|翻译/u.test(s) && !images)
    return "translation";
  if (!images) {
    if (
      /quiz scor|نمره آزمون|درجة الاختبار|sınav puanı|puntuación del examen|оценка теста|测验评分/u.test(
        s,
      )
    )
      return "quizScoring";
    if (
      /subscription (?:cost|price|days)|قیمت اشتراک|هزینه اشتراک|تكلفة الاشتراك|abonelik ücreti|precio de suscripción|стоимость подписки|订阅费用/u.test(
        s,
      )
    )
      return "subscriptionMath";
    if (
      /risk guardian|محافظ ریسک|حارس المخاطر|risk koruyucu|protector de riesgo|контроль риска|风险监控/u.test(
        s,
      )
    )
      return "riskGuardian";
    if (
      /(?:calculate|compute|محاسبه|احسب|hesapla|calcula|рассчит|计算)/u.test(
        s,
      ) &&
      /\b(?:rsi|ema|macd|atr|sma)\b|indicator|اندیکاتور|مؤشر|gösterge|indicador|индикатор|指标/u.test(
        s,
      )
    )
      return "indicators";
    if (
      /pre.?trade|پیش از معامله|قبل از معامله|قبل الصفقة|işlem öncesi|antes de operar|перед сделкой|交易前/u.test(
        s,
      )
    )
      return "preTrade";
    if (
      /post.?trade|بعد از معامله|پس از معامله|بعد الصفقة|işlem sonrası|después de operar|после сделки|交易后/u.test(
        s,
      )
    )
      return "postTrade";
    if (
      /classify|دسته بندی|طبقه بندی|صنّف|sınıflandır|clasifica|классифиц|分类/u.test(
        s,
      ) &&
      trade.test(s)
    )
      return "tradeClassification";
    if (
      /basic recommendation|پیشنهاد ساده|توصية بسيطة|basit öneri|recomendación básica|простая рекомендация|基本建议/u.test(
        s,
      )
    )
      return "basicRecommendation";
    if (
      /backtest|بک.?تست|بک تست|اختبار رجعي|geriye dönük test|бэктест|回测/u.test(
        s,
      )
    )
      return /rule|قواعد|قوانین|kurallar|reglas|правил|规则/u.test(s)
        ? "backtestRules"
        : "backtestEngine";
  }
  if (images || chart.test(s)) {
    if (
      trade.test(s) &&
      /history|سابقه|تاریخچه|geçmiş|سجل|historial|истори|历史/u.test(s)
    )
      return "chartAndHistory";
    if (frames > 1 || multi.test(s)) return "multiTimeframe";
    return images > 1 || deep.test(s) ? "complexChart" : "standardChart";
  }
  if (
    /liquidity|نقدینگی|سيولة|likidite|liquidez|ликвид|流动性/u.test(s) &&
    deep.test(s)
  )
    return "advancedLiquidity";
  if (/monthly|ماهانه|شهري|aylık|mensual|ежемесяч|月报/u.test(s))
    return "monthlyReport";
  if (
    /weekly report|گزارش هفتگی|تقرير أسبوعي|haftalık rapor|informe semanal|еженедельн|周报/u.test(
      s,
    )
  )
    return "weeklyReport";
  if (/mentor|منتور|مرشد|导师/u.test(s) && deep.test(s))
    return "advancedMentor";
  if (
    /growth plan|برنامه رشد|خطة نمو|gelişim plan|plan de crecimiento|план роста|成长计划/u.test(
      s,
    )
  )
    return "growthPlan";
  const analytical =
    behavior.test(s) ||
    /why|analy[sz]|explain|improve|optimi|چرا|تحلیل|توضیح|بهبود|بهینه|لماذا|تحليل|اشرح|neden|analiz|açıkla|por qué|analiza|explica|почему|анализ|объяс|为什么|分析|解释/u.test(
      s,
    );
  if (!analytical && !summary.test(s)) {
    if (
      (s.length > 0 && !/[\p{L}\d]/u.test(s)) ||
      /^(?:asdf|unknown|نامفهوم|نامشخص|مبهم|غير مفهوم|anlaşılmıyor|непонятно|不明白)[?؟! .]*$/u.test(
        s,
      )
    )
      return "tradingStatistics";
    if (
      /مقایسه عملکرد دو استراتژی|compare (?:the )?performance of two strategies|مقارنة أداء استراتيجيتين/u.test(
        s,
      )
    )
      return "tradingStatistics";
    const metric = requestedMetrics(s)[0];
    if (metric)
      return metric === "winRate" ||
        metric === "riskReward" ||
        metric === "drawdown" ||
        metric === "profitFactor"
        ? metric
        : "tradingStatistics";
    if (
      performanceWords.test(s) ||
      unsupportedMetric.test(s) ||
      /^(?:q[1-4]|h[12]) \d{4}$|^(?:سال )?\d{4}$|^(?:سه ماهه|فصل|نیمه) .*\d{4}/u.test(
        s,
      )
    )
      return "tradingStatistics";
    if (
      trade.test(s) &&
      /today|yesterday|last (?:week|year|month|quarter)|this quarter|امروز|دیروز|ال(?:يوم|أمس)|bugün|dün|hoy|ayer|сегодня|вчера|今天|昨天|session|سشن|last \d|اخیر|تمام معاملات|همه معاملات|all trades|\bgold\b|طلا|\b[a-z]{3}(?:usd|eur|jpy|gbp|chf)\b|this (?:week|month|year)|هفته|این ماه|استراتژی .* و |statistics|آمار|performance|عملکرد/u.test(
        s,
      )
    )
      return "tradingStatistics";
    if (
      recentTrades.test(s) ||
      /(?:\bvs\.?\s|مقابل|对比)/u.test(s) ||
      (compareCommand.test(s) &&
        (compareSeparator.test(s) || / and | و | y | ve | и |与/u.test(s))) ||
      /(?:امروز|این هفته|این ماه|لندن|طلا).+با |today with yesterday|this week with last week/u.test(
        s,
      ) ||
      (trade.test(s) &&
        /winning|losing|\bopen\b|\bclosed\b|برنده|بازنده|بسته|باز\b|رابحة|خاسرة|açık|kapalı|abiertas|cerradas|открыт|закрыт|未平仓|已平仓/u.test(
          s,
        ))
    )
      return "tradingStatistics";
  }
  if (
    analytical &&
    !behavior.test(s) &&
    !strategies.test(s) &&
    /analy[sz]|تحلیل|تحليل|analiz|analiza|анализ|分析/u.test(s)
  )
    return "tradingCoach";
  if (strategies.test(s)) {
    if (comparison.test(s)) return "strategyComparison";
    if (/optimi|بهینه|تحسين|iyileştir|оптим|优化/u.test(s))
      return "optimization";
    return "strategyGeneration";
  }
  if ((n >= 100 || deep.test(s)) && (behavior.test(s) || comparison.test(s)))
    return "deepBehavior";
  if (why.test(s)) return "tradingCoach";
  if (summary.test(s))
    return /lesson|درس|ders|lección|урок|课程/u.test(s)
      ? "lessonSummary"
      : "journalSummary";
  if (behavior.test(s)) return "psychology";
  if (/explain|توضیح|اشرح|açıkla|explica|объяс|解释/u.test(s))
    return /risk|ریسک|مخاطر|riesgo|риск|风险/u.test(s)
      ? "riskExplanation"
      : "education";
  if (
    localMetrics.some(
      ([pattern, key]) => key === "positionSize" && pattern.test(s),
    )
  )
    return "positionSize";
  if (!analytical && trade.test(s) && count.test(s)) return "tradingStatistics";
  if (/playbook|پلی.?بوک/u.test(s))
    return /improve|بهبود/u.test(s) ? "playbookImprovement" : "simplePlaybook";
  if (/checklist|چک.?لیست/u.test(s))
    return /check |validat|بررسی/u.test(s)
      ? "checklistValidation"
      : "checklistGeneration";
  if (/faq|سوالات متداول/u.test(s)) return "faq";
  return "generalChat";
}
export function classify(
  q: Signals,
  thresholds = { standard: 40, advanced: 75 },
) {
  const s = digits(
    q.prompt
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\u0307/g, "")
      .replace(/\u200c/g, " "),
  );
  const amount = s.match(
    /(\d{1,6})\s*(?:trades?|معامل|ترید|صفق|işlem|operaci|сдел|笔)/u,
  );
  const trades = Math.max(
    q.trades ?? 0,
    Number(amount?.[1] ?? 0),
    /صد معامل|hundred trades|yüz işlem|一百笔/u.test(s) ? 100 : 0,
  );
  const images = q.images ?? 0,
    charts = Math.max(images, q.charts ?? 0);
  const frames = Math.max(
    q.timeframes ?? 0,
    new Set(s.match(/\b(?:m(?:1|5|15|30)|h[124]|d1|w1|[145]\s?[hm])\b/g)).size,
  );
  const task =
    q.task ??
    (q.feature && q.feature !== "AI Assistant"
      ? defaults[q.feature]
      : intent(s, trades, charts, frames));
  if (!Object.hasOwn(matrix, task)) throw Error("Unknown task");
  const feature = q.feature ?? features[task] ?? "AI Assistant";
  const language = detectLanguage(s, q.language);
  const base = matrix[task];
  const factors: string[] = [];
  let score = [0, 15, 48, 80][base];
  const add = (b: boolean, n: number, why: string) => {
    if (b) {
      score += n;
      factors.push(why);
    }
  };
  add(charts > 1, 35, "multiple charts");
  add(frames > 1, 30, "multiple timeframes");
  add(trades >= 30, trades >= 100 ? 30 : 12, "trade history");
  add((q.historyBytes ?? 0) > 64000, 18, "large context");
  add((q.strategyRules ?? 0) > 5, 20, "strategy rules");
  add(q.reasoning === "deep" || deep.test(s), 23, "deep reasoning");
  add(q.accuracy === "high", 15, "high accuracy");
  add(s.length > 1200, 12, "long prompt");
  add(language !== "en" && /[a-z]{4,}/.test(s), 4, "mixed language");
  const local = base === 0 && !charts;
  const floor = local
    ? 0
    : Math.max(
        base,
        charts ? 2 : 1,
        charts > 1 || frames > 1 ? 3 : 1,
        q.accuracy === "high" ? 2 : 1,
      );
  const level = local
    ? 0
    : Math.max(
        floor,
        score >= thresholds.advanced ? 3 : score >= thresholds.standard ? 2 : 1,
      );
  return {
    task,
    feature,
    language,
    images,
    charts,
    trades,
    frames,
    level,
    floor,
    score: local ? 0 : Math.min(score, 100),
    reason: [task, ...factors].join(" · "),
    capabilities: local
      ? ["local"]
      : [
          "text",
          ...(images ? ["image"] : []),
          ...(q.structured ? ["structured"] : []),
        ],
  };
}
