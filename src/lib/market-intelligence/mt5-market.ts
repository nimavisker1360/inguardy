import type { LiquidityEventKind } from "./liquidity-observation";
import type { Candle, Level } from "./types";

export const mt5MarketVersion = 1;
export const mt5QuoteMaxAge = 20_000;
export const mt5DepthMaxAge = 12_000;
export const mt5MarketRetention = 15 * 60_000;

export type Mt5MarketInstrument = { symbol: string; digits: number | null; point: number | null; tickSize: number | null; depthLevels: number | null };
export type Mt5MarketQuote = { bid: number; ask: number; last: number | null; sourceTime: number; receivedAt: number };
export type Mt5DepthStatus = "checking" | "available" | "partial" | "empty" | "unsupported" | "subscriptionFailed" | "readFailed" | "stale" | "disconnected";
export type Mt5ConnectionStatus = "checking" | "connected" | "disconnected" | "busy" | "upgrade" | "error" | "symbolUnavailable";
export type Mt5QuoteStatus = "checking" | "available" | "missing" | "stale" | "disconnected";
export type Mt5MarketDepth = { bids: Level[]; asks: Level[]; limit: number; unit: "lots"; collectedAt: number; receivedAt: number };
export type Mt5RadarSource = { id: string; name: string; broker: string | null; server: string | null; connection: "direct" | "inactive" | "journal" };
export type Mt5Event = { id: string; kind: LiquidityEventKind; timestamp: number; chartTime: number; before: number; after: number; side?: "bid" | "ask" };
export type Mt5ObservationContext = {
  accountId: string; accountName: string; broker: string | null; server: string; source: string;
  bid: number | null; ask: number | null; spread: number | null; digits: number | null;
  buyDepth: number | null; sellDepth: number | null; balance: number | null;
  depthUnit: "lots" | null; depthLimit: number | null; quoteStatus: Mt5QuoteStatus; depthStatus: Mt5DepthStatus;
  quoteTime: number | null; depthTime: number | null; receivedAt: number;
};
export type Mt5MarketReading = {
  instrument: Mt5MarketInstrument; quote: Mt5MarketQuote | null; depth: Mt5MarketDepth | null;
  quoteStatus: Mt5QuoteStatus; depthStatus: Mt5DepthStatus; receivedAt: number; depthTime: number | null;
};
export type Mt5MarketEventReading = { event: Mt5Event; reading: Mt5MarketReading; reference: string };
export type Mt5MarketFeed = {
  connection: Mt5ConnectionStatus; lastReceivedAt: number | null; pollMs: number;
  symbols?: string[]; current?: Mt5MarketReading; reference?: string;
  candles?: Candle[]; events?: Mt5MarketEventReading[]; segment?: number;
};

export function mt5Spread(quote: Pick<Mt5MarketQuote, "bid" | "ask"> | null, digits: number | null) {
  if (!quote || !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) || quote.bid === 0 || quote.ask === 0 || quote.ask < quote.bid) return null;
  const spread = quote.ask - quote.bid;
  return digits === null ? spread : Number(spread.toFixed(digits));
}

export function mt5DepthMetrics(depth: Mt5MarketDepth | null) {
  const buy = depth?.bids.length ? depth.bids.reduce((sum, level) => sum + level.quantity, 0) : null;
  const sell = depth?.asks.length ? depth.asks.reduce((sum, level) => sum + level.quantity, 0) : null;
  return { buy, sell, balance: buy !== null && sell !== null && buy + sell > 0 ? (buy - sell) / (buy + sell) : null };
}
