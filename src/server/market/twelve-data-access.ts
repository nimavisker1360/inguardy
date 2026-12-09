export const twelveDataConsumers = ["market-intelligence", "backtesting", "ai-market-radar", "market-education", "risk-guardian"] as const;
export type PriceConsumer = (typeof twelveDataConsumers)[number];
export type TwelveDataConsumer = PriceConsumer | "admin-diagnostics";

export function twelveDataLicensed(consumer: PriceConsumer) {
  return Boolean(process.env.TWELVE_DATA_LICENSE_REFERENCE?.trim() &&
    process.env.TWELVE_DATA_LICENSED_USES?.split(",").some(scope => scope.trim() === consumer));
}

export function twelveDataCacheSeconds() {
  const ttl = Number(process.env.TWELVE_DATA_PERSISTENT_CACHE_SECONDS);
  return Number.isSafeInteger(ttl) && ttl > 0 ? Math.min(ttl, 300) : 0;
}
