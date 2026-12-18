import { bookMetrics } from "./analytics";
import { scenarios, simulate, simulationInstruments, type SimulationInstrument } from "./simulation";
import { frameMinutes, frames, type Book, type Frame } from "./types";
import type { Mt5ObservationContext } from "./mt5-market";

export const liquidityModes = ["simulation", "demo"] as const;
export type LiquidityMode = (typeof liquidityModes)[number];
export type LiquidityScenario = (typeof scenarios)[number]["id"];

export const liquidityEvents = {
  spread: { title: "Spread increased", fa: "اسپرد بیشتر شد", impact: "The gap between the best buy and sell quotes grew compared with the previous snapshot. An immediate fill may cost more.", impactFa: "فاصلهٔ بهترین مظنه‌های خرید و فروش نسبت به نمای قبلی بیشتر شد. اجرای فوری ممکن است گران‌تر تمام شود." },
  depth: { title: "Displayed depth fell", fa: "عمق نمایش‌داده‌شده کاهش یافت", impact: "Less size was displayed on this side than in the previous snapshot. A large order may fill at more price levels.", impactFa: "حجم نمایش‌داده‌شده در این سمت نسبت به نمای قبلی کمتر شد. یک سفارش بزرگ ممکن است در سطوح قیمتی بیشتری اجرا شود." },
  imbalance: { title: "Order-book balance shifted", fa: "تعادل حجم خرید و فروش تغییر کرد", impact: "The share of displayed size on the two sides changed compared with the previous snapshot. Orders trading against the thinner side may need to reach more price levels.", impactFa: "سهم دو سمت از حجم نمایش‌داده‌شده نسبت به نمای قبلی تغییر کرد. معامله در سمت کم‌حجم‌تر ممکن است به سطوح قیمتی بیشتری برسد." },
} as const;
export type LiquidityEventKind = keyof typeof liquidityEvents;
export const liquidityThresholds = { spreadRatio: 1.25, depthRatio: 0.7, balanceShift: 0.25 };

export function venuePricePrecision(history: Book[], latest?: Book) {
  let precision = 2;
  for (const book of latest ? [...history, latest] : history) {
    for (const level of [book.bids[0], book.asks[0]]) {
      if (level) precision = Math.max(precision, level.price.toFixed(8).split(".")[1]?.replace(/0+$/, "").length ?? 0);
    }
  }
  return precision;
}

export function orderBookObservation(book?: Book) {
  if (!book || book.source.freshness !== "current" || book.source.marketStatus === "closed") return null;
  const metrics = bookMetrics(book);
  return metrics.bid + metrics.ask > 0 && (metrics.spread === null || metrics.spread >= 0) ? metrics : null;
}

export function liquidityChanges(previous: Book | undefined, current: Book, precision: number) {
  const before = orderBookObservation(previous);
  const after = orderBookObservation(current);
  if (!before || !after || !previous || previous.source.instrument !== current.source.instrument || previous.unit !== current.unit ||
    previous.source.classification !== current.source.classification || previous.source.timestamp >= current.source.timestamp) return [];

  const changes: { kind: LiquidityEventKind; before: number; after: number; side?: "bid" | "ask" }[] = [];
  if (before.spread !== null && after.spread !== null) {
    const spreadBefore = Number(before.spread.toFixed(precision));
    const spreadAfter = Number(after.spread.toFixed(precision));
    if (spreadAfter > spreadBefore && spreadAfter >= spreadBefore * liquidityThresholds.spreadRatio) {
      changes.push({ kind: "spread", before: spreadBefore, after: spreadAfter });
    }
  }
  for (const side of ["bid", "ask"] as const) {
    if (before[side] > 0 && after[side] > 0 && after[side] <= before[side] * liquidityThresholds.depthRatio) {
      changes.push({ kind: "depth", before: before[side], after: after[side], side });
    }
  }
  if (before.spread !== null && after.spread !== null && Math.abs(after.imbalance - before.imbalance) >= liquidityThresholds.balanceShift) {
    changes.push({ kind: "imbalance", before: before.imbalance * 100, after: after.imbalance * 100 });
  }
  return changes;
}

export function observedLiquidityEvents(history: Book[], frame: Frame, precision: number) {
  const seconds = frameMinutes[frame] * 60;
  return history.flatMap((book, index) => liquidityChanges(history[index - 1], book, precision).map(change => ({
    ...change,
    id: `${book.source.timestamp}-${change.kind}-${change.side ?? "both"}`,
    timestamp: book.source.timestamp,
    chartTime: book.source.classification === "SYNTHETIC" ? book.source.timestamp / 1000 : Math.floor(book.source.timestamp / 1000 / seconds) * seconds,
    index,
    unit: book.unit,
  })));
}
export type LiquidityEvent = ReturnType<typeof observedLiquidityEvents>[number];

export const observationNoteLimit = 2000;
export const liquiditySourceNames = { simulation: "Inguardy Simulation", demo: "LMAX Demo", mt5: "MT5 broker feed" } as const;
export function liquiditySourceLabel(mode: JournalLiquidityObservation["mode"], fa = false) {
  if (mode === "mt5") return fa ? "دادهٔ کارگزار MT5" : "MT5 broker feed";
  return mode === "simulation" ? (fa ? "Inguardy Simulation · نمونهٔ خیالی آموزشی" : "Inguardy Simulation · Fictional educational data")
    : (fa ? "LMAX Demo · دادهٔ آزمایشی بازار" : "LMAX Demo · Experimental venue data");
}

export function isSimulationInstrument(value: unknown): value is SimulationInstrument {
  return typeof value === "string" && Object.hasOwn(simulationInstruments, value);
}
export function isLiquidityScenario(value: unknown): value is LiquidityScenario {
  return scenarios.some(scenario => scenario.id === value);
}

export type JournalLiquidityObservation = {
  id: string;
  mode: LiquidityMode | "mt5";
  symbol: string;
  scenario: LiquidityScenario | null;
  timestamp: number;
  frame: Frame;
  event: { kind: LiquidityEventKind; side?: "bid" | "ask" } | null;
  note: string;
  market?: Mt5ObservationContext;
};

export function parseJournalLiquidityObservation(input: unknown, now: number): JournalLiquidityObservation | null {
  if (typeof input !== "object" || !input) return null;
  const { id, mode, symbol, scenario, timestamp, frame, event, note } = input as JournalLiquidityObservation;
  if (typeof id !== "string" || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id) ||
    (mode !== "simulation" && mode !== "demo") || typeof symbol !== "string" || !symbol.trim() || symbol.length > 50 ||
    !Number.isSafeInteger(timestamp) || timestamp <= 0 || !frames.includes(frame) ||
    typeof note !== "string" || !note.trim() || note.length > observationNoteLimit) return null;

  if (event !== null && (!event || typeof event.kind !== "string" || !Object.hasOwn(liquidityEvents, event.kind) ||
    (event.kind === "depth" ? event.side !== "bid" && event.side !== "ask" : event.side !== undefined))) return null;

  if (mode === "simulation") {
    if (!isSimulationInstrument(symbol) || !isLiquidityScenario(scenario)) return null;
    const sequence = simulate(symbol, scenario, frame);
    const index = sequence.findIndex(point => point.book.source.timestamp === timestamp);
    if (index < 0) return null;
    const precision = Math.log10(simulationInstruments[symbol].scale);
    if (event && !liquidityChanges(sequence[index - 1]?.book, sequence[index].book, precision).some(change => change.kind === event.kind && change.side === event.side)) return null;
  } else if (scenario !== null || timestamp > now + 60_000 || timestamp < now - 60 * 60_000 || !frames.slice(0, 3).includes(frame)) return null;

  return { id, mode, symbol: symbol.trim(), scenario, timestamp, frame, event: event && { kind: event.kind, ...(event.side && { side: event.side }) }, note: note.trim() };
}
