import { z } from "zod";
import { liquidityThresholds } from "@/lib/market-intelligence/liquidity-observation";
import { mt5DepthMaxAge, mt5DepthMetrics, mt5MarketRetention, mt5MarketVersion, mt5QuoteMaxAge, mt5Spread, type Mt5Event, type Mt5MarketReading } from "@/lib/market-intelligence/mt5-market";
import type { Candle } from "@/lib/market-intelligence/types";

export const mt5Symbol = z.string().min(1).max(64).refine(value => value === value.trim() && !/[\p{C}]/u.test(value));
const stamp = z.number().int().positive().max(8.64e15);
const price = z.number().min(-1e12).max(1e12).refine(value => value !== 0);
const level = z.object({ price, quantity: z.number().positive().max(4096e12) });
const order = (levels: { price: number }[], ascending: boolean) => levels.every((row, index) => !index || (ascending ? levels[index - 1].price < row.price : levels[index - 1].price > row.price));
const depthSchema = z.union([
  z.object({ status: z.enum(["available", "partial"]), collectedAt: stamp, bids: z.array(level).max(20), asks: z.array(level).max(20), limit: z.literal(20), unit: z.literal("lots") })
    .refine(depth => order(depth.bids, false) && order(depth.asks, true) && (depth.status === "available"
      ? Boolean(depth.bids[0] && depth.asks[0] && depth.bids[0].price < depth.asks[0].price)
      : Boolean(depth.bids.length) !== Boolean(depth.asks.length))),
  z.object({ status: z.literal("empty"), collectedAt: stamp }),
  z.object({ status: z.enum(["unsupported", "subscriptionFailed", "readFailed"]) }),
]);

const identity = z.object({ ok: z.literal(true), version: z.literal(mt5MarketVersion), session: z.string().regex(/^[a-f0-9]{32}$/),
  source: z.string().regex(/^[a-f0-9]{24}$/), capturedAt: stamp, login: z.string().regex(/^\d{1,20}$/), server: z.string().min(1).max(160) });
export const mt5CatalogPayload = identity.extend({ symbols: z.array(mt5Symbol).max(60) });
export const mt5SnapshotPayload = identity.extend({ snapshot: z.object({
  instrument: z.object({ symbol: mt5Symbol, digits: z.number().int().min(0).max(12).nullable(), point: z.number().positive().max(1e12).nullable(),
    tickSize: z.number().positive().max(1e12).nullable(), depthLevels: z.number().int().min(0).max(10000).nullable() }),
  quote: z.object({ bid: price, ask: price, last: price.nullable(), sourceTime: stamp }).refine(quote => quote.ask >= quote.bid).nullable(),
  depth: depthSchema,
}) });
export type Mt5SnapshotPayload = z.infer<typeof mt5SnapshotPayload>;

type Observed = { event: Mt5Event; reading: Mt5MarketReading };
export type Mt5MarketState = {
  scope: string; terminal: string; capturedAt: number; segment: number; interrupted: boolean;
  reading: Mt5MarketReading; candles: Candle[]; events: Observed[];
};

const bucket = (timestamp: number) => Math.floor(timestamp / 60_000) * 60;
const priceDigits = (reading: Mt5MarketReading) => reading.instrument.digits;

function comparable(previous: Mt5MarketReading, current: Mt5MarketReading) {
  const before = previous.instrument;
  const after = current.instrument;
  return before.symbol === after.symbol && before.digits === after.digits && before.point === after.point && before.tickSize === after.tickSize && before.depthLevels === after.depthLevels;
}

function changes(previous: Mt5MarketReading, current: Mt5MarketReading): Observed[] {
  const events: Observed[] = [];
  function add(kind: Mt5Event["kind"], timestamp: number, before: number, after: number, side?: "bid" | "ask") {
    events.push({ event: { id: `${timestamp}-${kind}-${side ?? "both"}`, kind, timestamp, chartTime: bucket(timestamp), before, after, side }, reading: current });
  }
  const quote = current.quote;
  if (previous.quoteStatus === "available" && current.quoteStatus === "available" && previous.quote && quote &&
    quote.sourceTime > previous.quote.sourceTime && quote.sourceTime - previous.quote.sourceTime <= mt5QuoteMaxAge) {
    const before = mt5Spread(previous.quote, priceDigits(previous));
    const after = mt5Spread(quote, priceDigits(current));
    if (before !== null && after !== null && after > before && after >= before * liquidityThresholds.spreadRatio) add("spread", quote.sourceTime, before, after);
  }
  const book = current.depth;
  const prior = previous.depth;
  if (previous.depthStatus !== "available" || current.depthStatus !== "available" || !prior || !book ||
    book.collectedAt <= prior.collectedAt || book.collectedAt - prior.collectedAt > mt5DepthMaxAge || prior.limit !== book.limit || prior.unit !== book.unit) return events;
  // Compare only the same range of actual quoted prices on both sides.
  if (!(["bids", "asks"] as const).every(side => prior[side].length === book[side].length && prior[side].every((level, index) => level.price === book[side][index].price))) return events;
  const before = mt5DepthMetrics(prior), after = mt5DepthMetrics(book);
  if (before.buy && after.buy && after.buy <= before.buy * liquidityThresholds.depthRatio) add("depth", book.collectedAt, before.buy, after.buy, "bid");
  if (before.sell && after.sell && after.sell <= before.sell * liquidityThresholds.depthRatio) add("depth", book.collectedAt, before.sell, after.sell, "ask");
  if (before.balance !== null && after.balance !== null && Math.abs(after.balance - before.balance) >= liquidityThresholds.balanceShift) add("imbalance", book.collectedAt, before.balance * 100, after.balance * 100);
  return events;
}

export function readingAt(state: Mt5MarketState, now: number): Mt5MarketReading {
  const { reading } = state;
  return { ...reading,
    quoteStatus: state.interrupted ? "disconnected" : reading.quoteStatus === "available" && reading.quote && now - reading.quote.sourceTime > mt5QuoteMaxAge ? "stale" : reading.quoteStatus,
    depthStatus: state.interrupted ? "disconnected" : reading.depth && now - reading.depth.collectedAt > mt5DepthMaxAge ? "stale" : reading.depthStatus,
  };
}

export function ingestMt5Market(previous: Mt5MarketState | undefined, input: Mt5SnapshotPayload, now: number): Mt5MarketState | undefined {
  if (input.capturedAt > now + 5000 || now - input.capturedAt > mt5DepthMaxAge) return previous;
  if (previous?.scope === `${input.source}:${input.session}` && input.capturedAt <= previous.capturedAt) return previous;
  const { instrument, quote, depth } = input.snapshot;
  const scope = `${input.source}:${input.session}`;
  const mayReuse = previous?.scope === scope && previous.reading.instrument.symbol === instrument.symbol && now - previous.reading.receivedAt <= mt5MarketRetention;
  const before = mayReuse && previous ? readingAt(previous, now) : undefined;
  const lastQuote = before?.quote;
  const validTick = quote && quote.sourceTime <= input.capturedAt + 5000;
  const newTick = validTick && (!lastQuote || quote.sourceTime > lastQuote.sourceTime);
  const nextQuote = newTick ? { ...quote, receivedAt: now } : lastQuote ?? null;
  const quoteStatus = !validTick || !nextQuote ? "missing" : now - nextQuote.sourceTime > mt5QuoteMaxAge ? "stale" : "available";
  const validDepth = (depth.status === "available" || depth.status === "partial") && "bids" in depth && depth.collectedAt <= input.capturedAt && now - depth.collectedAt <= mt5DepthMaxAge;
  const nextDepth = validDepth ? { bids: depth.bids, asks: depth.asks, limit: depth.limit, unit: depth.unit, collectedAt: depth.collectedAt, receivedAt: now } : null;
  const depthTime = "collectedAt" in depth && depth.collectedAt <= input.capturedAt ? depth.collectedAt : before?.depthTime ?? null;
  const reading: Mt5MarketReading = { instrument, quote: nextQuote, depth: nextDepth, depthTime, receivedAt: now, quoteStatus,
    depthStatus: (depth.status === "available" || depth.status === "partial") && !validDepth ? "stale" : depth.status };
  const continuous = Boolean(previous && before && !previous.interrupted && now - before.receivedAt <= mt5DepthMaxAge && comparable(before, reading));
  const restartChart = newTick && quoteStatus === "available" && (!continuous || before?.quoteStatus !== "available");
  const keepHistory = Boolean(mayReuse && previous && comparable(previous.reading, reading) && !restartChart);
  const segment = keepHistory && previous ? previous.segment : now;
  const cutoff = now - mt5MarketRetention;
  const candles = (keepHistory ? previous?.candles ?? [] : []).filter(candle => candle.time * 1000 + 60_000 > cutoff);
  if (newTick && nextQuote && quoteStatus === "available") {
    // Bucket by receipt; the first bar starts when collection begins, even for an older last tick.
    const time = bucket(now);
    const close = (nextQuote.bid + nextQuote.ask) / 2;
    const last = candles.at(-1);
    if (last?.time === time) candles[candles.length - 1] = { ...last, high: Math.max(last.high, close), low: Math.min(last.low, close), close };
    else candles.push({ time, open: close, high: close, low: close, close });
  }
  const observed = continuous && before ? changes(before, reading) : [];
  // Events refer to the corresponding collected bar, while their timestamps remain the broker/collection times.
  for (const item of observed) item.event.chartTime = bucket(now);
  const events = [...(continuous ? previous?.events ?? [] : []), ...observed].filter(item => item.event.timestamp > cutoff).slice(-12);
  return { scope, terminal: input.source, capturedAt: input.capturedAt, segment, interrupted: false, reading, candles, events };
}
