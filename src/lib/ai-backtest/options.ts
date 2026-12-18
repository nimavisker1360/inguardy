export const responseLanguages = {
  en: { label: "English", name: "English" },
  fa: { label: "فارسی", name: "Persian" },
  ar: { label: "العربية", name: "Arabic" },
  tr: { label: "Türkçe", name: "Turkish" },
  es: { label: "Español", name: "Spanish" },
  ru: { label: "Русский", name: "Russian" },
  zh: { label: "简体中文", name: "Simplified Chinese" },
} as const;

export const responseLanguageCodes = Object.keys(responseLanguages) as (keyof typeof responseLanguages)[];
export type ResponseLanguage = "auto" | keyof typeof responseLanguages;

export type SymbolPreset = {
  symbol: string;
  label?: string;
  aliases?: readonly string[];
};

export const symbolGroups: readonly {
  title: string;
  titleFa: string;
  market: "forex" | "crypto" | "other";
  symbols: readonly SymbolPreset[];
}[] = [
  {
    title: "Forex",
    titleFa: "فارکس",
    market: "forex",
    symbols: ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD", "EURJPY", "GBPJPY", "EURGBP"].map(
      (symbol) => ({ symbol }),
    ),
  },
  {
    title: "Metals and energy",
    titleFa: "فلزات و انرژی",
    market: "other",
    symbols: [
      { symbol: "XAUUSD", aliases: ["GOLD"] },
      { symbol: "XAGUSD", aliases: ["SILVER"] },
      { symbol: "USOIL", label: "USOIL · WTI", aliases: ["WTI", "XTIUSD"] },
      { symbol: "UKOIL", label: "UKOIL · Brent", aliases: ["BRENT", "XBRUSD"] },
    ],
  },
  {
    title: "Indices",
    titleFa: "شاخص‌ها",
    market: "other",
    symbols: [
      { symbol: "US500", label: "US500 · S&P 500", aliases: ["SPX500", "SP500"] },
      { symbol: "NAS100", label: "NAS100 · Nasdaq 100", aliases: ["US100", "USTEC"] },
      { symbol: "US30", label: "US30 · Dow", aliases: ["DJ30", "WS30"] },
      { symbol: "GER40", label: "GER40 · DAX", aliases: ["DE40", "DAX40"] },
      { symbol: "UK100", label: "UK100 · FTSE 100", aliases: ["FTSE100"] },
      { symbol: "JP225", label: "JP225 · Nikkei 225", aliases: ["JPN225", "NIKKEI225"] },
      { symbol: "DXY", label: "DXY · US Dollar Index", aliases: ["USDX"] },
    ],
  },
  {
    title: "Crypto",
    titleFa: "رمزارز",
    market: "crypto",
    symbols: ["BTC", "ETH", "SOL", "XRP", "BNB", "ADA"].map((base) => ({
      symbol: `${base}USD`,
      aliases: [`${base}-USD`, `${base}/USD`],
    })),
  },
];

export function matchingSymbols(preset: SymbolPreset, symbols: readonly string[]) {
  const names = [preset.symbol, ...(preset.aliases ?? [])];
  return [...new Set(symbols)].filter((symbol) =>
    names.some((name) => {
      const upper = symbol.toUpperCase();
      return upper.startsWith(name) && /^(?:[._!#-].*|[A-Z0-9]{0,4})$/.test(upper.slice(name.length));
    }),
  );
}

export function resolveBrokerSymbol(preset: SymbolPreset, symbols: readonly string[]) {
  const matches = matchingSymbols(preset, symbols);
  return matches.length === 1 ? matches[0] : preset.symbol;
}

export function estimatedHours(symbol: string) {
  if (/^(XAUUSD|GOLD|XAGUSD|SILVER)/i.test(symbol))
    return { timezone: "America/New_York", days: [0, 1, 2, 3, 4], start: "18:00", end: "17:00" };
  return null;
}
