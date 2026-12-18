import {sharedSeries} from "@/server/market/shared-series"
import { localToUtc } from "@/lib/market-intelligence/analytics";
import { frameMinutes, type Frame, type Instrument, type Source, type VerifiedQuote, type VerifiedSeries } from "@/lib/market-intelligence/types";
import { marketLicense, type MarketSettings } from "./settings";
import { diagnosticObservation, readProvider, recordInstrumentCheck, type InstrumentCheck } from "./provider-transport";
import { twelveDataLicensed, type PriceConsumer } from "@/server/market/twelve-data-access";

export interface MarketDataProvider {
  name: string;
  quote(symbol: Instrument): Promise<VerifiedQuote | null>;
  series(symbol: Instrument, frame: Frame, limit: number, start?: number, end?: number): Promise<VerifiedSeries | null>;
}

const intervals: Record<Frame, string> = { "1m": "1min", "5m": "5min", "15m": "15min", "30m": "30min", "1h": "1h", "4h": "4h", "1D": "1day" };

function positive(value: unknown) {
  const number = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  return Number.isFinite(number) && number > 0 ? number : null;
}

const label = "Twelve Data";
function source(symbol: Instrument, timestamp: number, maxAge: number, open?: boolean) {
  return {
    provider: label, instrument: symbol, timestamp,
    environment: "production" as const,
    classification: marketLicense().live ? "VERIFIED_LIVE" as const : "VERIFIED_DELAYED" as const,
    freshness: Date.now() - timestamp > maxAge ? "stale" as const : "current" as const,
    marketStatus: open === true ? "open" as const : open === false ? "closed" as const : "unknown" as const,
  };
}

type RawQuote = Record<string, unknown>;
type RawSeries = {
  meta?: { exchange_timezone?: string };
  values?: Array<{ datetime: string; open: string; high: string; low: string; close: string }>;
};

function parseBarTime(value: string, frame: Frame, zone?: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2})?$/.test(value)) return NaN;
  const time = Date.parse(value.replace(" ", "T") + (value.length === 10 ? "T00:00:00Z" : "Z")) / 1000;
  if (frame !== "1D" || !zone || !Number.isFinite(time)) return time;
  return localToUtc(time, zone);
}

type ProviderSettings = Pick<MarketSettings, "provider" | "updateSeconds">;

export function providerFor(settings: ProviderSettings, consumer: PriceConsumer): MarketDataProvider | null {
  if (settings.provider !== "twelve-data" || !marketLicense().twelveData || !twelveDataLicensed(consumer)) return null;
  return twelveDataProvider(settings.updateSeconds, consumer);
}

export function twelveDataChartFeed(settings: ProviderSettings & Pick<MarketSettings, "instruments" | "timeframes">) {
  const provider = providerFor(settings, "market-intelligence");
  if (provider && settings.instruments.length && settings.timeframes.length) {
    return { provider, instruments: settings.instruments, timeframes: settings.timeframes };
  }
  return null;
}

function expectedDelay() {
  return marketLicense().live ? 0 : Math.max(0, Number(process.env.MARKET_TWELVE_DATA_DELAY_SECONDS) || 900) * 1000;
}

function requestQuote(consumer: PriceConsumer, symbol: Instrument, ttl: number) {
  return readProvider(consumer, "quote", { symbol, interval: "1day", timezone: "UTC" }, raw => {
    const data = raw as RawQuote;
    const timestamp = Number(data.last_quote_at ?? data.timestamp) * 1000;
    const price = positive(data.close);
    if (!price || !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Date.now() + 5000) return null;
    const change = Number(data.percent_change);
    const bid = positive(data.bid);
    const ask = positive(data.ask);
    return {
      source: source(symbol, timestamp, Math.max(ttl * 3, 180_000) + expectedDelay(), typeof data.is_market_open === "boolean" ? data.is_market_open : undefined),
      price, change: data.percent_change != null && Number.isFinite(change) ? change : null,
      high: positive(data.high), low: positive(data.low), previousHigh: null, previousLow: null,
      bid: bid && ask && bid <= ask ? bid : null, ask: bid && ask && bid <= ask ? ask : null,
    };
  }, ttl / 1000);
}

async function requestSeries(consumer: PriceConsumer, symbol: Instrument, frame: Frame, limit: number, ttl: number, start?: number, end?: number) {
  if(start!==undefined&&end!==undefined){
    const frameId=({"1m":"M1","5m":"M5","15m":"M15","30m":"M30","1h":"H1","4h":"H4","1D":"D1"} as const)[frame]
    const cached=await sharedSeries(consumer,symbol,frameId,start*1000,end*1000)
    if(cached){
      const candles=cached.slice(-limit).map(({time,open,high,low,close})=>({time:Date.parse(time)/1000,open,high,low,close}))
      return {data:{candles,source:source(symbol,candles[candles.length-1].time*1000,2*frameMinutes[frame]*60000+ttl+expectedDelay())}}
    }
  }
  const dates: Record<string, string> = {};
  const format = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 19);
  if (start !== undefined) dates.start_date = format(start);
  if (end !== undefined) dates.end_date = format(end);
  return readProvider(consumer, "time_series", { symbol, interval: intervals[frame], outputsize: String(limit), timezone: "UTC", ...dates }, raw => {
    const data = raw as RawSeries;
    if (!Array.isArray(data.values)) return null;
    const now = Date.now() / 1000;
    const map = new Map<number, VerifiedSeries["candles"][number]>();
    for (const row of data.values.slice(0, limit)) {
      if (!row) continue;
      const time = parseBarTime(row.datetime, frame, data.meta?.exchange_timezone);
      const open = positive(row.open), high = positive(row.high), low = positive(row.low), close = positive(row.close);
      if (!Number.isFinite(time) || time > now || (start !== undefined && time < start) ||
        (end !== undefined && time >= end) || !open || !high || !low || !close || high < Math.max(open, low, close) || low > Math.min(open, close)) continue;
      map.set(time, { time, open, high, low, close });
    }
    const candles = [...map.values()].sort((a, b) => a.time - b.time);
    const last = candles.at(-1);
    return last ? { source: source(symbol, last.time * 1000, 2 * frameMinutes[frame] * 60_000 + ttl + expectedDelay()), candles } : null;
  }, ttl / 1000);
}

export async function checkInstrument(symbol: Instrument, frame: Frame): Promise<InstrumentCheck> {
  const quote = await diagnosticObservation("quote", { symbol, interval: "1day", timezone: "UTC" });
  const isGlobal = quote.issue && ["authentication", "quota", "budget", "unavailable", "missing-key"].includes(quote.issue);
  const series = isGlobal ? { data: null, issue: quote.issue } :
    await diagnosticObservation("time_series", { symbol, interval: intervals[frame], outputsize: "3", timezone: "UTC" });
  const timestamp = quote.data?.timestamp ?? series.data?.timestamp;
  const result: InstrumentCheck = {
    symbol, frame, quote: Boolean(quote.data), candles: series.data?.count ?? 0,
    ...(quote.issue ? { quoteIssue: quote.issue } : {}),
    ...(series.issue ? { seriesIssue: series.issue } : {}),
    observedAt: timestamp ? new Date(timestamp).toISOString() : null,
    stale: timestamp ? Date.now() - timestamp > Math.max(180_000, 2 * frameMinutes[frame] * 60_000) + expectedDelay() : null,
    at: new Date().toISOString(),
  };
  await recordInstrumentCheck(result);
  return result;
}

function twelveDataProvider(updateSeconds: number, consumer: PriceConsumer): MarketDataProvider {
  const ttl = updateSeconds * 1000;
  return {
    name: label,
    async quote(symbol) {
      return (await requestQuote(consumer, symbol, ttl)).data;
    },
    async series(symbol, frame, limit, start, end) {
      const refresh = Math.max(ttl, Math.min(900_000, frameMinutes[frame] * 30_000));
      return (await requestSeries(consumer, symbol, frame, limit, refresh, start, end)).data;
    },
  };
}

export function unavailable(symbol = ""): Source<"UNAVAILABLE"> {
  return { provider: "None", instrument: symbol, timestamp: Date.now(), environment: "unavailable", freshness: "unknown", marketStatus: "unknown", classification: "UNAVAILABLE" };
}
