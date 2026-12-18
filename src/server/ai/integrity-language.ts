import { languages, type Language } from "./classifier";
import type { Integrity, Issue } from "./data-integrity";

type Translations = readonly [string, string, string, string, string, string, string];
// Same order as classifier.languages: en, fa, ar, tr, es, ru, zh.
const copy = {
  a: ["Source A", "منبع الف", "المصدر أ", "Kaynak A", "Fuente A", "Источник A", "来源一"],
  b: ["Source B", "منبع ب", "المصدر ب", "Kaynak B", "Fuente B", "Источник B", "来源二"],
  conflict: [
    "The sources disagree. No result can be verified. Which record should be corrected?",
    "منابع با هم سازگار نیستند و نتیجه قطعی نیست. کدام رکورد باید اصلاح شود؟",
    "المصادر متعارضة ولا يمكن تأكيد النتيجة. أي سجل يحتاج إلى تصحيح؟",
    "Kaynaklar uyuşmuyor. Sonuç doğrulanamadı. Hangi kayıt düzeltilmeli?",
    "Las fuentes discrepan. No se puede verificar el resultado. ¿Qué registro hay que corregir?",
    "Источники расходятся. Результат не подтверждён. Какую запись нужно исправить?",
    "来源不一致，无法确认结果。请说明应更正哪条记录。",
  ],
  partial: [
    "Only the counts are confirmed. Please check the following.",
    "فقط شمارش‌ها تأیید شد. موارد زیر را بررسی کنید.",
    "تم تأكيد الأعداد فقط. يرجى مراجعة الآتي.",
    "Yalnızca sayımlar doğrulandı. Şunları kontrol edin.",
    "Solo se confirman los recuentos. Revisa lo siguiente.",
    "Подтверждено только количество записей. Проверьте следующие данные.",
    "仅确认记录条数。请核对以下信息。",
  ],
  buy: ["Buy", "خرید", "شراء", "Alış", "Compra", "Покупки", "买入"],
  sell: ["Sell", "فروش", "بيع", "Satış", "Venta", "Продажи", "卖出"],
  check: [
    "Please check or complete the data.",
    "لطفاً اطلاعات را بررسی یا تکمیل کنید.",
    "يرجى التحقق من البيانات أو إكمالها.",
    "Verileri kontrol edin veya tamamlayın.",
    "Revisa o completa los datos.",
    "Проверьте или дополните данные.",
    "请核对或补充数据。",
  ],
  count: ["Records", "تعداد رکوردها", "السجلات", "Kayıtlar", "Registros", "Записи", "记录数"],
  statement: ["Statement", "صورت‌حساب", "كشف الحساب", "Ekstre", "Extracto", "Выписка", "对账单"],
  ledger: ["Ledger", "دفتر کل", "دفتر الأستاذ", "Defter", "Libro mayor", "Реестр", "账本"],
  calculated: ["Calculated", "محاسبه‌شده", "المحسوب", "Hesaplanan", "Calculado", "Расчёт", "计算值"],
  account: ["Account", "حساب", "الحساب", "Hesap", "Cuenta", "Счёт", "账户"],
  journal: ["Journal", "ژورنال", "السجل", "Günlük", "Diario", "Журнал", "日志"],
  closing: [
    "Closing balance",
    "ماندهٔ پایان",
    "الرصيد الختامي",
    "Kapanış bakiyesi",
    "Saldo final",
    "Конечный баланс",
    "期末余额",
  ],
  broker: ["Broker", "کارگزار", "الوسيط", "Aracı kurum", "Bróker", "Брокер", "经纪商"],
  pnl: [
    "P&L mismatch",
    "مغایرت سود و زیان",
    "تعارض الربح والخسارة",
    "Kâr ve zarar uyuşmazlığı",
    "Discrepancia de resultados",
    "Расхождение прибыли и убытка",
    "盈亏不一致",
  ],
  sources: [
    "Conflicting figures",
    "ارقام متناقض",
    "أرقام متضاربة",
    "Çelişen rakamlar",
    "Cifras contradictorias",
    "Противоречивые числа",
    "数字冲突",
  ],
  missing: [
    "Missing trade data",
    "اطلاعات ناقص معامله",
    "بيانات التداول ناقصة",
    "Eksik işlem bilgisi",
    "Faltan datos de operaciones",
    "Недостаточно данных о сделках",
    "缺少交易数据",
  ],
  outcome: [
    "Missing P&L",
    "سود و زیان ثبت نشده",
    "النتيجة غير مسجلة",
    "İşlem sonucu eksik",
    "Falta el resultado",
    "Нет результата сделки",
    "缺少盈亏",
  ],
  stop: [
    "Invalid stop loss",
    "حد ضرر نامعتبر",
    "وقف الخسارة غير صالح",
    "Geçersiz zarar durdurma",
    "Stop loss inválido",
    "Некорректный стоп-лосс",
    "止损无效",
  ],
  target: [
    "Invalid take profit",
    "حد سود نامعتبر",
    "جني الأرباح غير صالح",
    "Geçersiz kâr hedefi",
    "Objetivo inválido",
    "Некорректный тейк-профит",
    "止盈无效",
  ],
  balance: [
    "Balance mismatch. Check other movements too.",
    "مغایرت موجودی، گردش‌های دیگر را نیز بررسی کنید.",
    "الرصيد غير متطابق. راجع الحركات الأخرى.",
    "Bakiye uyuşmuyor. Diğer hareketleri kontrol edin.",
    "Saldo incoherente. Revisa otros movimientos.",
    "Баланс расходится. Проверьте другие операции.",
    "余额不符，请检查其他流水。",
  ],
  duplicate: [
    "Possible duplicate trade",
    "احتمال تکرار معامله",
    "صفقة مكررة محتملة",
    "Olası mükerrer işlem",
    "Posible operación duplicada",
    "Возможный дубликат сделки",
    "可能有重复交易",
  ],
  commission: [
    "Commission missing",
    "کارمزد ثبت نشده",
    "العمولة غير مسجلة",
    "Komisyon eksik",
    "Falta la comisión",
    "Не указана комиссия",
    "缺少佣金",
  ],
  currency: [
    "Missing or mixed currencies",
    "ارز نامشخص یا متفاوت",
    "العملة غير محددة أو مختلفة",
    "Para birimi eksik veya farklı",
    "Divisas ausentes o distintas",
    "Валюты различаются или не указаны",
    "币种缺失或不同",
  ],
  time: [
    "Missing or inconsistent times",
    "زمان ناقص یا ناسازگار",
    "التوقيت ناقص أو متعارض",
    "Saatler eksik veya tutarsız",
    "Fechas ausentes o incoherentes",
    "Время отсутствует или противоречиво",
    "时间缺失或矛盾",
  ],
  market: [
    "No verified market quote",
    "قیمت معتبر بازار در دسترس نیست",
    "لا يوجد سعر سوق موثوق",
    "Doğrulanmış fiyat yok",
    "Sin cotización verificada",
    "Нет проверенной котировки",
    "无可靠市场报价",
  ],
  sample: [
    "Sample too small",
    "نمونه ناکافی است",
    "العينة غير كافية",
    "Örneklem yetersiz",
    "Muestra insuficiente",
    "Недостаточная выборка",
    "样本不足",
  ],
  number: [
    "Invalid numeric data",
    "عدد نامعتبر",
    "رقم غير صالح",
    "Geçersiz sayı",
    "Número inválido",
    "Некорректное число",
    "数字无效",
  ],
  overlap: [
    "Can the exit reasons overlap?",
    "آیا دلایل خروج می‌توانند هم‌پوشانی داشته باشند؟",
    "هل يمكن تسجيل الخوف وتأمين الربح معًا للخروج نفسه، أم أن لكل خروج سببًا واحدًا؟",
    "Çıkış nedenleri örtüşebilir mi?",
    "¿Pueden coincidir los motivos de salida?",
    "Могут ли причины выхода пересекаться?",
    "退出原因可以重叠吗？",
  ],
} satisfies Record<
  | Issue
  | "conflict"
  | "partial"
  | "check"
  | "count"
  | "buy"
  | "sell"
  | "statement"
  | "ledger"
  | "calculated"
  | "account"
  | "journal"
  | "closing"
  | "broker"
  | "a"
  | "b",
  Translations
>;

export function integrityReply(report: Integrity, language: Language) {
  const get = (key: keyof typeof copy) => copy[key][languages.indexOf(language)];
  const lines = report.issues.map(get);
  if (report.status === "CONFLICTING_DATA") {
    lines.unshift(get("conflict"));
    for (const { left, right, a, b, unit } of report.differences) {
      lines.push(get(left) + " · " + a + " " + unit + " ≠ " + get(right) + " · " + b + " " + unit);
    }
  } else if (report.status === "PARTIALLY_VERIFIED" && report.count != null) {
    const split = report.directions;
    const detail = split ? " · " + get("buy") + " " + split.buy + " · " + get("sell") + " " + split.sell : "";
    lines.unshift(get("count") + " · " + report.count + detail, get("partial"));
  } else if (!report.issues.includes("overlap")) lines.unshift(get("check"));
  return lines.join("\n");
}
