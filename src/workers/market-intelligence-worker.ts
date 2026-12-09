import { prisma } from "@/lib/prisma";
import type { Book, DemoFeed } from "@/lib/market-intelligence/types";
import { demoBook, demoInstruments, demoSocketUrl, LmaxRest } from "@/server/market-intelligence/lmax";
import { getMarketSettings } from "@/server/market-intelligence/settings";

const rest = new LmaxRest();
const books = new Map<string, Book>();
let socket: WebSocket | undefined;
let generation = 0;
let stopping = false;
let discoveredAt = 0;
let retryAt = 0;
let failures = 0;
let deadline = 0;
let status = "Starting";
let instruments: DemoFeed["instruments"] = [];
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function store(book: Book | null) {
  if (!book) return;
  const id = book.source.instrument;
  if ((books.get(id)?.source.timestamp ?? 0) <= book.source.timestamp) books.set(id, book);
}

function reset(next: string) {
  generation++;
  socket?.close();
  socket = undefined;
  status = next;
}

function connect() {
  const current = ++generation;
  const feed = new WebSocket(demoSocketUrl);
  deadline = Date.now() + 12_000;
  socket = feed;
  status = "Connecting";

  function reconnect(reason: string) {
    if (current !== generation) return;
    reset(reason);
    const backoff = Math.min(60_000, 2000 * 2 ** Math.min(failures++, 5));
    retryAt = Date.now() + backoff + Math.floor(Math.random() * 500);
  }

  feed.addEventListener("open", () => {
    if (current !== generation) return;
    // Node handles the WebSocket protocol Ping and Pong frames.
    feed.send(JSON.stringify({ type: "SUBSCRIBE", channels: [{ name: "ORDER_BOOK", instruments: instruments.map(item => item.id) }] }));
  });
  feed.addEventListener("message", event => {
    if (current !== generation || typeof event.data !== "string" || event.data.length > 250_000) return;
    try {
      const data = JSON.parse(event.data);
      if (data?.type === "STATUS" && data.status === "MAINTENANCE") {
        reconnect("Provider maintenance");
      } else if (data?.type === "ERROR") {
        reconnect("Subscription rejected");
      } else if (data?.type === "SUBSCRIPTIONS" && Array.isArray(data.channels) &&
        data.channels.some((channel: { name?: string; instruments?: string[] }) => channel?.name === "ORDER_BOOK" && Array.isArray(channel.instruments) && channel.instruments.length)) {
        status = "Connected";
        failures = 0;
      } else if (data?.type === "ORDER_BOOK") {
        store(demoBook(data, instruments));
      }
    } catch {
      // Ignore malformed provider messages.
    }
  });
  feed.addEventListener("close", () => reconnect("Reconnecting"));
  feed.addEventListener("error", () => reconnect("Provider connection unavailable"));
}

async function run() {
  let lastWrite = 0;
  let nextSettingsCheck = 0;
  let settings = await getMarketSettings();
  let wasEnabled = true;
  let snapshotInFlight = false;
  let snapshotIndex = 0;
  let nextSnapshotAt = 0;
  while (!stopping) {
    try {
      const now = Date.now();
      if (now >= nextSettingsCheck) {
        nextSettingsCheck = now + 5000;
        settings = await getMarketSettings();
      }
      if (!settings.enabled || !settings.radar || !settings.lmax) {
        if (wasEnabled) {
          reset("Disabled");
          instruments = [];
          books.clear();
          discoveredAt = 0;
          await prisma.marketDemoState.deleteMany({ where: { id: "lmax" } });
          wasEnabled = false;
        }
      } else {
        wasEnabled = true;
        if (now >= discoveredAt) {
          try {
            const discovered = demoInstruments(await rest.read("instruments"));
            if (!discovered.length) throw new Error("Empty instrument discovery");
            if (discovered.map(item => item.id).join() !== instruments.map(item => item.id).join()) {
              reset("Refreshing instruments");
              for (const id of books.keys()) if (!discovered.some(item => item.id === id)) books.delete(id);
            }
            instruments = discovered;
            discoveredAt = Date.now() + 30 * 60_000;
          } catch {
            if (!instruments.length) status = "Instrument discovery unavailable";
            discoveredAt = Date.now() + 30_000;
          }
        }
        if (socket && status === "Connecting" && now > deadline) {
          reset("Subscription timed out");
          retryAt = now + Math.min(60_000, 2000 * 2 ** Math.min(failures++, 5));
        }
        if (!socket && instruments.length && now >= retryAt) connect();
        if (status === "Connected" && instruments.length && !snapshotInFlight && now >= nextSnapshotAt) {
          const instrument = instruments[snapshotIndex++ % instruments.length];
          const known = books.get(instrument.id);
          nextSnapshotAt = now + 1100;
          if (!known || now - known.source.timestamp > 120_000) {
            const current = generation;
            snapshotInFlight = true;
            void rest.read(`orderbook/${instrument.id}`).then(raw => {
              if (generation === current) store(demoBook(raw, instruments));
            }).catch(() => undefined).finally(() => {
              snapshotInFlight = false;
              nextSnapshotAt = Date.now() + (known ? 15_000 : 1100);
            });
          }
        }
        for (const [id, book] of books) {
          if (now - book.source.timestamp > settings.retentionMinutes * 60_000) books.delete(id);
        }
        if (now - lastWrite >= settings.demoUpdateSeconds * 1000) {
          const payload: DemoFeed = { status, instruments, books: [...books.values()] };
          await prisma.marketDemoState.upsert({ where: { id: "lmax" }, create: { id: "lmax", payload }, update: { payload } });
          lastWrite = now;
        }
      }
    } catch (error) {
      console.warn("Market Intelligence worker:", error instanceof Error ? error.name : "Unknown error");
      await sleep(5000);
    }
    await sleep(250);
  }
}

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { stopping = true; });
run().catch(() => { process.exitCode = 1; }).finally(async () => {
  reset("Stopped");
  await prisma.$disconnect();
});
