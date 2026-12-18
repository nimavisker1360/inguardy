import type { LiquidityEvent, LiquidityEventKind } from "./liquidity-observation";
import { initialStep } from "./simulation";
import type { Book, DemoFeed } from "./types";

export const liquidityTime = (time: number) => new Date(time).toISOString().slice(0, 19).replace("T", " ") + " UTC";

export function replayStart(events: LiquidityEvent[], preferredKind?: LiquidityEventKind) {
  const first = events.find(event => event.kind === preferredKind) ?? events.find(event => event.index >= initialStep) ?? events[0];
  return first ? Math.max(0, first.index - 3) : initialStep;
}

export function adjacentReplayEvents(events: LiquidityEvent[], step: number, selected?: LiquidityEvent) {
  const position = selected ? events.indexOf(selected) : -1;
  return position >= 0 ? { previous: events[position - 1], next: events[position + 1] }
    : { previous: events.findLast(event => event.index < step), next: events.find(event => event.index > step) };
}

export function advanceReplay(step: number, last: number, events: LiquidityEvent[], guided: boolean, reducedMotion: boolean) {
  const nextEvent = guided ? events.find(event => event.index > step) : undefined;
  const next = reducedMotion && guided ? nextEvent?.index ?? last : Math.min(step + 1, last);
  const event = nextEvent?.index === next ? nextEvent : undefined;
  return { step: next, event, pause: Boolean(event) || next === last };
}

export function spreadDisplay(value: number, precision: number, pipSize: number | null) {
  // Round to the instrument's quote precision before converting to pips.
  const price = Number(value.toFixed(precision));
  return pipSize ? { value: price / pipSize, digits: Math.max(0, precision + Math.log10(pipSize)), unit: "pips" as const }
    : { value: price, digits: precision, unit: "price" as const };
}

export type DemoTransport = "loading" | "ready" | "disconnected" | "error";

export function demoLiquidityStatus(feed: DemoFeed, transport: DemoTransport, book?: Book) {
  if (transport !== "ready") return transport;
  switch (feed.status) {
    case "Starting": case "Connecting": case "Refreshing instruments": return "loading";
    case "Worker unavailable": case "Disabled": return "unavailable";
    case "Instrument discovery unavailable": case "Subscription rejected": return "error";
    case "Provider maintenance": return "maintenance";
    case "Connected": break;
    default: return "disconnected";
  }
  if (book?.source.marketStatus === "closed") return "closed";
  if (book?.source.freshness === "stale") return "stale";
  if (!book || book.source.freshness !== "current") return "waiting";
  if (!book.bids.length && !book.asks.length) return "empty";
  if (!book.bids.length || !book.asks.length) return "partial";
  return "available";
}
