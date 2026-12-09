import { Prisma } from "@prisma/client";

const FROM = "https://biquote.io";
export const MINUTE = 60_000;

type Observation = {
  startedAt: number;
  observedAt: number;
  low: Prisma.Decimal;
  high: Prisma.Decimal;
};

type Tick = { symbol: string; timestamp: string; mid: number };
type Bar = { openTime: string; low: number; high: number };

function positivePrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

async function readFeed(path: string): Promise<unknown> {
  const response = await fetch(`${FROM}${path}`, {
    signal: AbortSignal.timeout(8000), cache: "no-store", headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Price feed HTTP ${response.status}`);
  return response.json();
}

export async function readPriceAlertBars(symbol: string, now: number, minutes: number): Promise<Observation[]> {
  const query = new URLSearchParams({ interval: "1m", limit: String(minutes) });
  const payload = await readFeed(`/api/${symbol}/ohlc?${query}`) as { symbol?: string; bars?: Bar[] } | null;
  if (payload?.symbol !== symbol || !Array.isArray(payload.bars)) throw new Error("Invalid price feed bars");

  return payload.bars.flatMap(bar => {
    const startedAt = Date.parse(bar?.openTime);
    if (!Number.isFinite(startedAt) || startedAt > now || !positivePrice(bar?.low) || !positivePrice(bar.high) || bar.low > bar.high) return [];
    return [{
      startedAt,
      observedAt: Math.min(now, startedAt + MINUTE),
      low: new Prisma.Decimal(bar.low), high: new Prisma.Decimal(bar.high),
    }];
  });
}

export async function readPriceAlertTicks(symbol: string, now: number) {
  const payload = await readFeed(`/api/${symbol}/history?count=1000`);
  if (!Array.isArray(payload)) throw new Error("Invalid price feed ticks");

  return (payload as Tick[]).reverse().flatMap(tick => {
    const timestamp = Date.parse(tick?.timestamp);
    if (tick?.symbol !== symbol || !Number.isFinite(timestamp) || timestamp > now || !positivePrice(tick.mid)) return [];
    return [{ timestamp, price: new Prisma.Decimal(tick.mid) }];
  }).sort((a, b) => a.timestamp - b.timestamp);
}

export function findPriceAlertMatch(
  alert: { createdAt: Date; targetPrice: Prisma.Decimal; upperPrice: Prisma.Decimal | null },
  bars: Observation[],
  ticks: { timestamp: number; price: Prisma.Decimal }[],
) {
  const createdAt = alert.createdAt.getTime();
  const upper = alert.upperPrice ?? alert.targetPrice;
  const includesTarget = (low: Prisma.Decimal, high: Prisma.Decimal) => low.lte(upper) && high.gte(alert.targetPrice);

  // An entire bar may be evaluated only if its price activity started after registration.
  const bar = bars.find(item => item.startedAt >= createdAt && includesTarget(item.low, item.high));

  // Use timestamped ticks for the partial registration minute so earlier excursions cannot fire an alert.
  let previous: (typeof ticks)[number] | undefined;
  for (const tick of ticks) {
    if (tick.timestamp <= createdAt) continue;
    if (previous && tick.timestamp - previous.timestamp <= MINUTE) {
      if (includesTarget(Prisma.Decimal.min(previous.price, tick.price), Prisma.Decimal.max(previous.price, tick.price))) {
        return new Date(Math.min(tick.timestamp, bar?.observedAt ?? Infinity));
      }
    } else if (includesTarget(tick.price, tick.price)) {
      return new Date(Math.min(tick.timestamp, bar?.observedAt ?? Infinity));
    }
    previous = tick;
  }

  return bar ? new Date(bar.observedAt) : null;
}
