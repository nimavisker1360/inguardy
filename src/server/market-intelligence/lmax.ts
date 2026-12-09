import type { Book, DemoInstrument, Level } from "@/lib/market-intelligence/types";

const rest = "https://public-data-api.london-demo.lmax.com/v1";
export const demoSocketUrl = "wss://public-data-api.london-demo.lmax.com/v1/web-socket";

export class LmaxRest {
  private next = 0;
  private queue: Promise<unknown> = Promise.resolve();
  read(path: "instruments" | `orderbook/${string}` | `ticker/${string}`) {
    const request = this.queue.then(async () => {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, this.next - Date.now())));
      this.next = Date.now() + 1050;
      const response = await fetch(`${rest}/${path}`, {
        cache: "no-store", signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" },
      });
      if (response.status === 429) {
        const retry = response.headers.get("retry-after");
        const seconds = Number(retry);
        const retryAt = retry && Number.isFinite(seconds) ? Date.now() + seconds * 1000 : Date.parse(retry ?? "");
        this.next = Math.max(this.next, Date.now() + 10_000, Number.isFinite(retryAt) ? retryAt : 0);
      }
      if (response.status === 204) return null;
      if (!response.ok) throw new Error(`LMAX HTTP ${response.status}`);
      return response.json() as Promise<unknown>;
    });
    this.queue = request.catch(() => undefined);
    return request;
  }
}

function record(data: unknown): Record<string, unknown> {
  return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
}

export function demoInstruments(data: unknown): DemoInstrument[] {
  if (!Array.isArray(data)) return [];
  const entries = data.map(record).filter(item => typeof item.instrument_id === "string" && /^[a-z0-9-]{1,40}$/.test(item.instrument_id) && typeof item.symbol === "string");
  return [...new Map(entries.map(item => [String(item.instrument_id), {
    id: String(item.instrument_id), label: String(item.symbol).slice(0, 40),
    unit: typeof item.unit_of_measure === "string" ? item.unit_of_measure.slice(0, 50) : "provider units",
    ticker: item.ticker_enabled === true,
  }])).values()].slice(0, 60);
}

export function demoBook(data: unknown, instruments: DemoInstrument[]): Book | null {
  const item = record(data);
  const instrument = instruments.find(entry => entry.id === item.instrument_id);
  const timestamp = typeof item.timestamp === "string" ? Date.parse(item.timestamp) : NaN;
  const status = item.status;
  if (!instrument || !Number.isFinite(timestamp) || timestamp > Date.now() + 10_000 ||
    !["OPEN", "CLOSED", "SETTLED", "SUSPENDED", "WITHDRAWN"].includes(String(status)) ||
    !Array.isArray(item.bids) || !Array.isArray(item.asks)) return null;

  function levels(raw: unknown[], descending: boolean): Level[] {
    const prices = new Map<number, number>();
    for (const row of raw.slice(0, 100).map(record)) {
      const price = Number(row.price), quantity = Number(row.quantity);
      if (Number.isFinite(price) && price > 0 && Number.isFinite(quantity) && quantity > 0) prices.set(price, quantity);
    }
    return [...prices].map(([price, quantity]) => ({ price, quantity })).sort((a, b) => (descending ? -1 : 1) * (a.price - b.price));
  }
  const bids = status === "OPEN" ? levels(item.bids, true) : [];
  const asks = status === "OPEN" ? levels(item.asks, false) : [];
  if (bids[0] && asks[0] && bids[0].price > asks[0].price) return null;
  return {
    source: {
      provider: "LMAX Demo", instrument: instrument.id, timestamp, environment: "demo",
      classification: "DEMO", marketStatus: status === "OPEN" ? "open" : "closed", freshness: "current",
    },
    bids, asks, unit: instrument.unit,
  };
}
