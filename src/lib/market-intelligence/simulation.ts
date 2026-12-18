import type { Book, Candle, Frame } from "./types";
import { frameMinutes } from "./types";

export const scenarios = [
  { id: "balanced", name: "Balanced order book", explanation: "Bid and ask quantities are broadly similar. Similar displayed totals leave the next price move uncertain." },
  { id: "bid-wall", name: "Bid concentration", explanation: "A large bid rests below the midpoint. It can persist or disappear. Displayed size alone cannot establish support." },
  { id: "ask-wall", name: "Ask concentration", explanation: "A large ask rests above the midpoint. The book shows displayed quantity and cannot identify the participant." },
  { id: "withdrawal", name: "Liquidity withdrawal", explanation: "A large bid disappears around the middle of the replay. The change in displayed quantity alone cannot establish cancellation, execution, or intent." },
  { id: "thin", name: "Thin order book", explanation: "Visible levels carry smaller quantities. The same price distance contains less displayed depth." },
  { id: "spread", name: "Spread widening", explanation: "Best bids and asks move farther apart briefly. The spread measures their price difference." },
  { id: "movement", name: "Rapid price movement", explanation: "The simulated midpoint moves quickly while the book reprices around it. This scenario illustrates the display and provides no prediction." },
  { id: "imbalance", name: "Changing imbalance", explanation: "Displayed quantity shifts from the bid side to the ask side. Imbalance measures visible depth within the displayed levels." },
] as const;

export const simulationInstruments = {
  "EUR/USD": { base: 108000, scale: 100000, pipSize: 0.0001 },
  "USD/JPY": { base: 148500, scale: 1000, pipSize: 0.01 },
  "XAU/USD": { base: 265000, scale: 100, pipSize: null },
};
export type SimulationInstrument = keyof typeof simulationInstruments;
export const replayLength = 144;
export const initialStep = 42;
export type SimulationPoint = { candle: Candle; book: Book };

function generator(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function simulate(instrument: SimulationInstrument, scenario: (typeof scenarios)[number]["id"], frame: Frame): SimulationPoint[] {
  const { base, scale } = simulationInstruments[instrument];
  const seed = [...instrument + scenario].reduce((value, character) => Math.imul(value, 31) + character.charCodeAt(0), 2026);
  const random = generator(seed);
  const duration = frameMinutes[frame] * 60;
  const epoch = Date.UTC(2025, 0, 6, 8) / 1000;
  let mid = base;
  const wallDistance = 68;
  return Array.from({ length: replayLength }, (_, index) => {
    const open = mid;
    const drift = Math.sin(index / 11) * 3;
    mid += Math.round((random() - 0.5) * 22 + drift + (scenario === "movement" && index >= 60 && index < 82 ? 13 : 0));
    const spread = scenario === "spread" && index >= 48 && index < 82 ? 19 : 3;
    const time = epoch + index * duration;
    function levels(side: "bid" | "ask") {
      const direction = side === "bid" ? -1 : 1;
      const multiplier = scenario === "thin" ? 0.2 : scenario === "imbalance" ? (side === "bid" === index < 73 ? 2.8 : 0.65) : 1;
      const rows = Array.from({ length: 12 }, (_, depth) => ({
        price: (mid + direction * (spread + depth * 7)) / scale,
        quantity: Math.round((18 + random() * 150) * multiplier),
      }));
      const hasWall = side === "bid" ? scenario === "bid-wall" || (scenario === "withdrawal" && index < 70) : scenario === "ask-wall";
      const wall = base + wallDistance * direction;
      if (hasWall && (wall - mid) * direction > spread) {
        const price = wall / scale;
        const quantity = 870 + Math.round(random() * 150);
        const existing = rows.find(level => level.price === price);
        if (existing) existing.quantity = quantity;
        else rows.push({ price, quantity });
      }
      return rows.sort((a, b) => direction * (a.price - b.price));
    }
    return {
      candle: { time, open: open / scale, high: (Math.max(open, mid) + 2 + Math.floor(random() * 8)) / scale, low: (Math.min(open, mid) - 2 - Math.floor(random() * 8)) / scale, close: mid / scale },
      book: {
        source: { provider: "Inguardy Simulation", instrument, timestamp: time * 1000, environment: "simulation", classification: "SYNTHETIC", marketStatus: "simulated", freshness: "current" },
        bids: levels("bid"), asks: levels("ask"), unit: "simulated units",
      },
    };
  });
}
