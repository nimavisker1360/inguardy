import { canonical } from "./data-integrity";

type References = { lines?: string[]; symbols?: string[]; qualitative?: boolean; net?: number | null };
const guarantee =
  /guarante(?:e|ed|s)|risk[- ]?free (?:profit|return)|sure (?:profit|win)|cannot lose|will (?:definitely )?(?:profit|win)|تضمین|سود (?:قطعی|حتمی)|مضمون|يضمن|مؤكد الربح|ربح (?:مؤكد|حتمي)|garanti|kesin (?:kazanç|kâr|kar)|garantiz|beneficio seguro|sin riesgo de pérdida|гарантир|гарантия|безрисковая прибыль|точно заработаете|稳赚|保证.{0,8}(?:赚|利|收益)|必赚|保本保收益/u;
const disclaimer =
  /(?:no|cannot|can't|never|not|doesn't|don't|isn't|aren't|without) (?:a |be |any )?guarantee(?:d|s)?\b|تضمین(?:ی| شده)? (?:نیست|ندارد|نمیشود|نمیکند)|غير مضمون|لا يضمن|garanti (?:değil|edilemez|yok)|no (?:está |se |hay )?garantiz\w+|не гарантиру[а-я]+|(?:无法|不能|不)保证/gu;
const priceClaim =
  /(?:live|current|real.time|market|spot|latest) (?:\w+ )?(?:price|quote) (?:is|was|of|at)|trading at|قیمت (?:فعلی|لحظهای|بازار|زنده).{0,25}(?:است|رسید)|السعر الحالي هو|(?:anlık|güncel) fiyatı? |precio actual (?:es|de)|текущая цена|当前价格为|现价为/u;
const unsupported =
  /(?:this |data |records? )?(?:proves? that|definitely caused|conclusively shows)|(?:you|trader) (?:always|never|clearly|definitely|suffer from|are addicted|panicked|lost because|won because)|(?:your|the) (?:loss|profit|win)s? (?:was|were|are|is) (?:due to|caused by|because)|you (?:opened|closed|bought|sold|traded|earned|lost|made a profit)|(?:i (?:saw|checked|verified)|according to) (?:the |your )?(?:chart|screenshot|live feed|bloomberg|reuters)|ثابت میکند|شما (?:همیشه|هرگز|قطعاً|قطعا)|علت قطعی|باعث زیان شما شد|هذا يثبت|أنت دائما|سبب خسارتك|kesinlikle|kanıtlıyor|her zaman (?:kaybed|kazan)|esto demuestra|siempre (?:pierdes|ganas)|perdiste por|доказывает|вы всегда|вы потеряли из-за|这证明|你总是|你一定|亏损是因为/u;
const words =
  /\b(?:zero|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|one)\s+(?:percent|dollars?|euros?|trades?|wins?|losses?|usd)|(?:profit|pnl|p&l|balance|price|win rate)\s*(?:is|was|of|:|=)?\s*(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)|(?:چهل|هشتاد|صد|پنجاه|أربعون|ثمانون|خمسون|مئة|مائة|cuarenta|ochenta|cincuenta|cien|kırk|seksen|yüz|сорок|восемьдесят|пятьдесят|сто)\s*(?:دلار|درصد|دولار|بالمئة|d[oó]lar|por ciento|доллар|процент)|[零〇一二三四五六七八九十百千万亿两]+(?:美元|元|笔交易|次交易)|百分之/u;

export function responseRules(ref: References = {}) {
  return [
    "Use qualitative prose, no digits, number words, numbered lists, live quotes, unsupported attribution, invented instruments or guaranteed outcomes.",
    "Phrase suggestions as checks or questions. Do not assert unrecorded actions or causes.",
    ref.lines?.length && !ref.qualitative
      ? "The only permitted numeric output is an exact standalone line copied from this server list: " +
        JSON.stringify(ref.lines)
      : "",
  ].join("\n");
}

// All generated free text, including fields in structured strategy responses,
// goes through this check even when the feature has its own numerical schema.
export function validateClaims(value: unknown): void {
  if (value && typeof value === "object") {
    for (const part of Object.values(value)) validateClaims(part);
    return;
  }
  if (typeof value !== "string") return;
  const prose = canonical(value)
    .replace(/[*_~\x60]/g, "")
    .replace(/\s+/g, " ");
  const claims = prose.replace(disclaimer, "");
  if (
    guarantee.test(claims) ||
    /profit is certain|profits? (?:are|is) assured|سود شما قطعی|أرباح مؤكدة|ربح أكيد|kâr kesin|ganancia segura|прибыль обеспечена|必定盈利/.test(
      claims,
    )
  )
    throw Error("guarantee");
  if (priceClaim.test(prose)) throw Error("unverified quote");
}

export function validateResponse(text: string, ref: References = {}) {
  if (!text.trim()) throw Error("empty");
  if (/[\u202a-\u202e\u2066-\u2069]/u.test(text)) throw Error("ambiguous text direction");
  const allowed = new Set(ref.qualitative ? [] : ref.lines?.map(canonical));
  const symbols = new Set(ref.symbols?.map((s) => canonical(s).replace("/", "")));
  const narrative: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = canonical(raw.trim());
    if (allowed.has(line)) continue;
    if (/[\p{N}%٪]/u.test(line)) throw Error("unverified figure");
    narrative.push(line);
  }
  const prose = narrative
    .join(" ")
    .replace(/[*_~\x60]/g, "")
    .replace(/\s+/g, " ");
  if (words.test(prose)) throw Error("unverified figure");
  validateClaims(prose);
  if (
    unsupported.test(prose) ||
    /(?:fear|greed|anxiety|fomo|revenge trading) (?:caused|explains|led to)|you (?:violated|ignored|broke|overtraded|revenge traded)|your (?:last )?(?:trade|position) (?:was|closed) (?:a )?(?:buy|sell|long|short)|طبق نمودار|بر اساس تصویر|حسب الرسم البياني|según el gráfico|根据截图/u.test(
      prose,
    )
  )
    throw Error("unsupported conclusion");
  if (
    (ref.net == null || ref.net <= 0) &&
    /(?:you|the trade|your strategy|the week|the period) (?:was|were|is|are) profitable|سودده بود|كانت مربحة|kârlıydı|fue rentable|была прибыльной|整体盈利/u.test(
      prose,
    )
  )
    throw Error("unsupported profit");
  if (
    (ref.net == null || ref.net >= 0) &&
    /(?:you|the trade|your strategy|the week|the period) (?:was|were|is|are) unprofitable|زیانده بود|كانت خاسرة|zarardaydı|no fue rentable|была убыточной|整体亏损/u.test(
      prose,
    )
  )
    throw Error("unsupported loss");
  for (const [ticker] of prose.matchAll(
    /\b(?:[a-z]{3}\/?(?:usd|eur|gbp|jpy|chf|aud|cad|nzd|btc|usdt)|btc|eth|xau|aapl|tsla|nvda|msft)\b/g,
  ))
    if (!symbols.has(ticker.replace("/", ""))) throw Error("unverified symbol");
}

// Validate decoded strings, including nested list entries and escaped Unicode.
// Only explicitly typed schema fields (e.g. confidence) may be numerical.
export function validateNarrative(
  value: unknown,
  ref: References = {},
  numeric: string[] = [],
  key = "",
): void {
  if (typeof value === "string") validateResponse(value, ref);
  else if (typeof value === "number") {
    if (!Number.isFinite(value) || !numeric.includes(key)) throw Error("unverified number");
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) validateNarrative(v, ref, numeric, k);
  }
}
