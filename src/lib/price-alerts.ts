export const PRICE_ALERT_SYMBOLS = {
  forex: ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD", "EURJPY", "GBPJPY"],
  crypto: ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD"],
  gold: "XAUUSD",
} as const;

export const MAX_ACTIVE_PRICE_ALERTS = 50;
export const PRICE_ALERTS_PATH = "/dashboard/price-alerts";

export function isPriceAlertSymbol(symbol: string) {
  return symbol === PRICE_ALERT_SYMBOLS.gold || [...PRICE_ALERT_SYMBOLS.forex, ...PRICE_ALERT_SYMBOLS.crypto].some(value => value === symbol);
}

export function currencyPair(symbol: string) {
  return `${symbol.slice(0, 3)}/${symbol.slice(3)}`;
}

export function formatPriceAlertTarget(targetPrice: string, upperPrice: string | null) {
  return upperPrice ? `${targetPrice} – ${upperPrice}` : targetPrice;
}

export function serializePriceAlertPrices<T extends { targetPrice: { toFixed(): string }; upperPrice: { toFixed(): string } | null }>(alert: T) {
  return { ...alert, targetPrice: alert.targetPrice.toFixed(), upperPrice: alert.upperPrice?.toFixed() ?? null };
}

export function parsePriceAlertPrice(input: unknown) {
  if (typeof input !== "string") return null;
  const value = input.trim()
    .replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15))
    .replace(/[٫,]/g, ".");
  return /^(?:\d{1,10}(?:\.\d{1,8})?|\.\d{1,8})$/.test(value) && Number(value) > 0 ? value : null;
}

export type PriceAlertNotification = {
  id: string;
  symbol: string;
  targetPrice: string;
  upperPrice: string | null;
  triggeredAt: string;
  readAt: string | null;
};
