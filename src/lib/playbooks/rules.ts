import type { PlaybookRuleDto, PlaybookRuleSection } from "@/types/playbooks";

export const sections = [
  "CONTEXT",
  "SETUP",
  "ENTRY",
  "EXIT",
  "INVALIDATION",
  "MANAGEMENT",
  "RISK",
  "PSYCHOLOGY",
] as const;
export const sectionKeys: Record<PlaybookRuleSection, string> = {
  CONTEXT: "context",
  SETUP: "setupRules",
  ENTRY: "entryRules",
  EXIT: "exitRules",
  INVALIDATION: "invalidation",
  MANAGEMENT: "managementRules",
  RISK: "riskRules",
  PSYCHOLOGY: "psychologyRules",
};
export const legacySections = {
  entryRules: "ENTRY",
  exitRules: "EXIT",
  riskRules: "RISK",
  setupRules: "SETUP",
  managementRules: "MANAGEMENT",
  psychologyRules: "PSYCHOLOGY",
} as const;
export const markets = ["Forex", "Metals", "Crypto", "Indices", "Stocks", "Energy", "Futures", "Custom"];
export const styles = ["Scalping", "Day Trading", "Swing Trading", "Position Trading", "Custom"];
export function csv(text: string) {
  return text
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean);
}
export function toggle(text: string, value: string) {
  const list = csv(text);
  const matches = (v: string) => v.toLowerCase() === value.toLowerCase();
  return (list.some(matches) ? list.filter((x) => !matches(x)) : [...list, value]).join(", ");
}
export const numberFields = [
  "riskPerTrade",
  "minRiskReward",
  "maxDailyRisk",
  "maxTradesPerDay",
  "maxOpenPositions",
] as const;
export type NumberField = (typeof numberFields)[number];
export function validLimit(key: NumberField, value: unknown) {
  if (value == null || value === "") return true;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return false;
  if (key === "maxTradesPerDay" || key === "maxOpenPositions") return Number.isInteger(n) && n <= 2147483647;
  return key === "minRiskReward" || n <= 100;
}
export const tokens = {
  minimumRR: "minRiskReward",
  riskPerTrade: "riskPerTrade",
  maxDailyRisk: "maxDailyRisk",
  maxTradesPerDay: "maxTradesPerDay",
  maxOpenPositions: "maxOpenPositions",
  session: "sessionFilter",
  newsFilter: "newsFilter",
} as const;
export type Settings = Partial<Record<(typeof tokens)[keyof typeof tokens], string | number | null>>;
export const linkedRules: Record<keyof typeof tokens, string> = {
  minimumRR: "Minimum planned R:R is {{minimumRR}}",
  riskPerTrade: "Risk maximum {{riskPerTrade}}% per trade",
  maxDailyRisk: "Maximum daily risk is {{maxDailyRisk}}%",
  maxTradesPerDay: "Maximum trades per day is {{maxTradesPerDay}}",
  maxOpenPositions: "Maximum open positions is {{maxOpenPositions}}",
  session: "Trade only during {{session}}",
  newsFilter: "News filter — {{newsFilter}}",
};
const placeholder = /\{\{(\w+)\}\}/g;
function tokenKey(key: string) {
  return Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key as keyof typeof tokens] : undefined;
}
export function hasBinding(text: string) {
  return Array.from(text.matchAll(placeholder)).some((match) => tokenKey(match[1]));
}
export function renderRule(text: string, settings: Settings) {
  return text.replace(placeholder, (raw, key: string) => {
    const field = tokenKey(key);
    if (!field) return raw;
    const value = settings[field];
    return value == null || !String(value).trim() ? "—" : String(value).trim();
  });
}
export function missingBindings(text: string, settings: Settings) {
  return Array.from(text.matchAll(placeholder)).flatMap((m) => {
    const field = tokenKey(m[1]);
    return field && !String(settings[field] ?? "").trim() ? [field] : [];
  });
}
export function materialize(rule: PlaybookRuleDto, settings: Settings) {
  const title = rule.titleTemplate || rule.title;
  const description = rule.descriptionTemplate || rule.description;
  return {
    ...rule,
    title: renderRule(title, settings),
    description: description ? renderRule(description, settings) : null,
    titleTemplate: hasBinding(title) ? title : null,
    descriptionTemplate: description && hasBinding(description) ? description : null,
  };
}
export function ruleText(rules: PlaybookRuleDto[], section: PlaybookRuleSection) {
  return (
    rules
      .filter((r) => r.section === section)
      .map((r) => (r.description && r.description !== r.title ? r.title + " — " + r.description : r.title))
      .join("\n") || null
  );
}
export function newRule(section: PlaybookRuleSection, title = ""): PlaybookRuleDto {
  return {
    section,
    title,
    description: null,
    isRequired: ["ENTRY", "EXIT", "RISK", "INVALIDATION"].includes(section),
    sortOrder: 0,
  };
}

// Only flag recognizable limits. A target such as "take half at 1R" is not a minimum R:R.
const patterns: Record<NumberField, RegExp[]> = {
  minRiskReward: [
    /(?:r\s*[:/]\s*r|risk\s*\/\s*reward|ریسک به ریوارد|نسبت سود به زیان)[^\d\n]{0,24}(?:1\s*:\s*)?(\d+(?:\.\d+)?)/i,
    /(?:minimum|min|حداقل)\s*(?:1\s*:\s*)?(\d+(?:\.\d+)?)\s*(?:r:r|rr)\b/i,
  ],
  riskPerTrade: [
    /(?:risk|ریسک)(?![^\d\n]*(?:daily|روزانه|reward))[^\d\n%]{0,28}(\d+(?:\.\d+)?)\s*%/i,
    /(\d+(?:\.\d+)?)\s*%\s*(?:risk|per trade|ریسک)/i,
  ],
  maxDailyRisk: [
    /(?:daily|روزانه|روز)[^\d\n]{0,28}(\d+(?:\.\d+)?)\s*%/i,
    /(\d+(?:\.\d+)?)\s*%\s*(?:daily|per day|روزانه)/i,
  ],
  maxTradesPerDay: [
    /(?:trades per day|daily trades|معامله روزانه)[^\d\n]{0,12}(\d+)/i,
    /(\d+)\s*(?:trades? (?:per day|daily|a day)|معامله در روز)/i,
  ],
  maxOpenPositions: [
    /(?:open positions|concurrent trades|پوزیشن باز)[^\d\n]{0,12}(\d+)/i,
    /(\d+)\s*(?:open positions?|concurrent trades|پوزیشن باز)/i,
  ],
};
export function conflicts(raw: string, settings: Settings) {
  const text = renderRule(raw, settings)
    .replace(/[۰-۹٠-٩]/g, (c) => String(c.charCodeAt(0) & 15))
    .replace(/٫/g, ".")
    .replace(/٪/g, "%");
  const results: { field: keyof Settings; found: string }[] = [];
  for (const line of text.split(/[\n;؛]/)) {
    for (const field of numberFields) {
      if (!settings[field]) continue;
      if (field === "riskPerTrade" && /daily|per day|روزانه/i.test(line) && !/per trade/i.test(line))
        continue;
      const found = patterns[field].map((p) => line.match(p)?.[1]).find(Boolean);
      if (found && Number(found) !== Number(settings[field])) results.push({ field, found });
    }
    const session =
      line.match(
        /(?:only during|only trade|session\s*[:=]|فقط در سشن)\s*(London|Tokyo|New York|Sydney|Asia|لندن|توکیو|نیویورک|سیدنی|آسیا)/i,
      )?.[1] ?? line.match(/(London|Tokyo|New York|Sydney|Asia)\s+(?:session only|only)/i)?.[1];
    if (
      session &&
      settings.sessionFilter &&
      !String(settings.sessionFilter).toLowerCase().includes(session.toLowerCase())
    )
      results.push({ field: "sessionFilter", found: session });
    const news = /news|اخبار/i.test(line) ? line.match(/(\d+)\s*(?:min|دقیقه)/i)?.[1] : null;
    const configured = String(settings.newsFilter ?? "").match(/(\d+)\s*(?:min|دقیقه)/i)?.[1];
    if (news && configured && news !== configured) results.push({ field: "newsFilter", found: news });
  }
  return results;
}
