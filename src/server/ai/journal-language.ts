import { languages, type Language, type Task } from "./classifier";
import type { journalPeriod } from "./journal-period";

export const languageNames = {
  en: "English",
  fa: "Persian",
  ar: "Arabic",
  tr: "Turkish",
  es: "Spanish",
  ru: "Russian",
  zh: "Simplified Chinese",
} as const;

export function replyInstruction(language: Language) {
  return (
    "Write the entire answer, including headings, labels and any explanation of missing data, in " +
    languageNames[language] +
    ". Preserve ticker symbols, dates and numbers."
  );
}
type LocalMetric = "tradingStatistics" | "winRate" | "profitFactor" | "drawdown" | "riskReward";
export const labels = {
  en: {
    tradingStatistics: "Trade count",
    winRate: "Win rate",
    profitFactor: "Profit factor",
    drawdown: "Maximum drawdown",
    riskReward: "Average risk/reward",
    all: "All time",
    missing: "Insufficient data.",
    tool: "Please use the dedicated calculator or tool for this request.",
  },
  fa: {
    tradingStatistics: "تعداد معاملات",
    winRate: "نرخ برد",
    profitFactor: "ضریب سود",
    drawdown: "حداکثر افت سرمایه",
    riskReward: "میانگین ریسک به بازده",
    all: "تمام سوابق",
    missing: "داده کافی نیست.",
    tool: "برای این درخواست از ابزار یا ماشین‌حساب مربوط استفاده کنید.",
  },
  ar: {
    tradingStatistics: "عدد الصفقات",
    winRate: "نسبة الفوز",
    profitFactor: "معامل الربح",
    drawdown: "أقصى تراجع",
    riskReward: "متوسط المخاطرة إلى العائد",
    all: "كل الفترات",
    missing: "البيانات غير كافية.",
    tool: "يرجى استخدام الأداة أو الحاسبة المخصصة لهذا الطلب.",
  },
  tr: {
    tradingStatistics: "İşlem sayısı",
    winRate: "Kazanma oranı",
    profitFactor: "Kâr faktörü",
    drawdown: "En büyük düşüş",
    riskReward: "Ortalama risk/getiri",
    all: "Tüm zamanlar",
    missing: "Yeterli veri yok.",
    tool: "Lütfen ilgili aracı veya hesap makinesini kullanın.",
  },
  es: {
    tradingStatistics: "Número de operaciones",
    winRate: "Tasa de aciertos",
    profitFactor: "Factor de beneficio",
    drawdown: "Caída máxima",
    riskReward: "Riesgo/beneficio medio",
    all: "Todo el historial",
    missing: "Faltan datos.",
    tool: "Usa la herramienta o calculadora correspondiente.",
  },
  ru: {
    tradingStatistics: "Количество сделок",
    winRate: "Процент побед",
    profitFactor: "Профит-фактор",
    drawdown: "Максимальная просадка",
    riskReward: "Среднее отношение риска к прибыли",
    all: "За всё время",
    missing: "Недостаточно данных.",
    tool: "Используйте соответствующий инструмент или калькулятор.",
  },
  zh: {
    tradingStatistics: "交易笔数",
    winRate: "胜率",
    profitFactor: "盈利因子",
    drawdown: "最大回撤",
    riskReward: "平均风险回报比",
    all: "全部历史",
    missing: "数据不足。",
    tool: "请使用相应的工具或计算器。",
  },
} satisfies Record<Language, Record<LocalMetric | "all" | "missing" | "tool", string>>;

export function localAnswer(
  language: Language,
  task: Task,
  period: ReturnType<typeof journalPeriod>,
  zone: string,
  metrics: Record<LocalMetric, number | null>,
) {
  const text = labels[language];
  if (!Object.hasOwn(metrics, task)) return text.tool;
  const key = task as LocalMetric;
  const dates = !period
    ? text.all
    : period.hours
      ? new Intl.NumberFormat(language, {
          style: "unit",
          unit: "hour",
          unitDisplay: "long",
        }).format(period.hours)
      : period.from === period.through
        ? period.from
        : period.from + " – " + period.through;
  const value = metrics[key];
  return [
    text[key],
    dates + " (" + zone + ")",
    value == null ? text.missing : String(value) + (task === "winRate" ? "%" : ""),
  ].join(" · ");
}

const messages: Record<
  | "invalid"
  | "lastUser"
  | "clarify"
  | "period"
  | "account"
  | "unavailable"
  | "duplicate"
  | "limit"
  | "trial"
  | "blocked"
  | "sandbox",
  readonly [string, string, string, string, string, string, string]
> = {
  invalid: [
    "Invalid message.",
    "پیام معتبر نیست.",
    "الرسالة غير صالحة.",
    "Geçersiz mesaj.",
    "Mensaje no válido.",
    "Некорректное сообщение.",
    "消息无效。",
  ],
  lastUser: [
    "End with a user message.",
    "آخرین پیام باید از طرف کاربر باشد.",
    "يجب أن تكون الرسالة الأخيرة من المستخدم.",
    "Son mesaj kullanıcıdan olmalıdır.",
    "El último mensaje debe ser del usuario.",
    "Последнее сообщение должно быть от пользователя.",
    "最后一条消息须由用户发送。",
  ],
  clarify: [
    "Which metric and trades do you mean? Specify the exact symbol, account or group, Gregorian dates and local times as needed.",
    "کدام شاخص و معاملات را می‌خواهید؟ لطفاً در صورت نیاز نماد دقیق، حساب یا گروه، تاریخ میلادی و ساعت محلی را مشخص کنید.",
    "ما المؤشر والصفقات المطلوبة؟ حدد الرمز الدقيق أو الحساب أو المجموعة والتاريخ الميلادي والتوقيت المحلي عند الحاجة.",
    "Hangi ölçütü ve işlemleri istiyorsunuz? Gerekirse tam sembolü, hesabı veya grubu, miladi tarihi ve yerel saati belirtin.",
    "¿Qué métrica y operaciones quieres consultar? Indica el símbolo exacto, la cuenta o el grupo, las fechas gregorianas y la hora local si corresponde.",
    "Какой показатель и какие сделки нужны? Уточните символ, счёт или группу, даты по григорианскому календарю и местное время.",
    "请说明要查询的指标和交易。请按需提供准确的品种代码、账户或分组、公历日期和当地时间。",
  ],
  period: [
    "Check the date range (YYYY-MM-DD).",
    "بازهٔ تاریخ میلادی را بررسی کنید (YYYY-MM-DD).",
    "تحقق من نطاق التاريخ (YYYY-MM-DD).",
    "Tarih aralığını kontrol edin (YYYY-MM-DD).",
    "Revisa las fechas (YYYY-MM-DD).",
    "Проверьте даты (YYYY-MM-DD).",
    "请检查日期范围（YYYY-MM-DD）。",
  ],
  account: [
    "Trading account not found.",
    "حساب معاملاتی پیدا نشد.",
    "حساب التداول غير موجود.",
    "İşlem hesabı bulunamadı.",
    "No se encontró la cuenta.",
    "Торговый счёт не найден.",
    "未找到交易账户。",
  ],
  unavailable: [
    "Inguardy AI is temporarily unavailable. Please try again.",
    "در حال حاضر پاسخ‌گویی ممکن نیست. دوباره تلاش کنید.",
    "الخدمة غير متاحة مؤقتًا. حاول مجددًا.",
    "Hizmet geçici olarak kullanılamıyor. Tekrar deneyin.",
    "Servicio no disponible. Vuelve a intentarlo.",
    "Сервис временно недоступен. Повторите попытку.",
    "服务暂时不可用，请重试。",
  ],
  duplicate: [
    "Already submitted. Check your AI usage.",
    "درخواست قبلاً ثبت شده است. سابقه مصرف را بررسی کنید.",
    "تم إرسال الطلب من قبل. تحقق من الاستهلاك.",
    "İstek zaten gönderildi. Kullanımı kontrol edin.",
    "Solicitud ya enviada. Revisa el consumo.",
    "Запрос уже отправлен. Проверьте расход.",
    "请求已提交，请检查用量。",
  ],
  limit: [
    "Insufficient AI credits for this request.",
    "اعتبار هوش مصنوعی برای این درخواست کافی نیست.",
    "رصيد الذكاء الاصطناعي غير كافٍ.",
    "Bu istek için yeterli yapay zekâ kredisi yok.",
    "Créditos de IA insuficientes.",
    "Недостаточно кредитов ИИ.",
    "AI 额度不足。",
  ],
  trial: [
    "Trial AI request already used.",
    "درخواست آزمایشی قبلاً استفاده شده است.",
    "تم استخدام الطلب التجريبي.",
    "Deneme isteği kullanıldı.",
    "Ya usaste la solicitud de prueba.",
    "Пробный запрос уже использован.",
    "试用次数已用完。",
  ],
  blocked: [
    "The plan or request limit prevents this action.",
    "این درخواست با محدودیت پلن یا مصرف روبه‌رو است.",
    "هذا الطلب يتجاوز حدود الخطة أو الاستخدام.",
    "Plan veya kullanım sınırı bu isteği engelliyor.",
    "El plan o el límite de uso impide esta solicitud.",
    "Запрос ограничен тарифом или лимитом использования.",
    "套餐或用量限制阻止了此请求。",
  ],
  sandbox: [
    "Sample · Record your trading plan.",
    "نمونه · برنامه معاملاتی خود را ثبت کنید.",
    "مثال · سجّل خطة التداول.",
    "Örnek · İşlem planınızı kaydedin.",
    "Ejemplo · Registra tu plan de trading.",
    "Пример · Запишите торговый план.",
    "示例 · 记录交易计划。",
  ],
} as const;

export function chatText(language: Language, key: keyof typeof messages) {
  return messages[key][languages.indexOf(language)];
}
