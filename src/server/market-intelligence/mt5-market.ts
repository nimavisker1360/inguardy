import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { mt5DepthMetrics, mt5MarketRetention, mt5Spread, type Mt5ConnectionStatus, type Mt5Event, type Mt5MarketFeed, type Mt5MarketReading, type Mt5ObservationContext, type Mt5RadarSource } from "@/lib/market-intelligence/mt5-market";
import { Mt5BridgeError, readMt5MarketBridge } from "@/server/mt5-direct/python-bridge";
import { ingestMt5Market, mt5CatalogPayload, mt5SnapshotPayload, readingAt, type Mt5MarketState } from "./mt5-market-state";

const directSelect = { id: true, userId: true, platform: true, enabled: true, server: true, login: true, credentialEncrypted: true } as const;
const accountSelect = { id: true, name: true, broker: true, directConnection: { select: directSelect } } as const;
const pollMs = Math.round(Math.min(10_000, Math.max(2500, Number(process.env.MT5_RADAR_POLL_MS) || 3000)));

export async function listMt5RadarSources(userId: string): Promise<Mt5RadarSource[]> {
  const accounts = await prisma.tradingAccount.findMany({ where: { userId, platform: "MT5" }, select: accountSelect, orderBy: { updatedAt: "desc" }, take: 50 });
  return accounts.map(({ id, name, broker, directConnection: direct }) => ({
    id, name, broker, server: direct?.userId === userId ? direct.server : null,
    connection: direct?.userId === userId && direct.platform === "MT5" ? direct.enabled && direct.credentialEncrypted ? "direct" : "inactive" : "journal",
  }));
}

async function authorizedAccount(userId: string, accountId: string) {
  const account = await prisma.tradingAccount.findFirst({ where: { id: accountId, userId, platform: "MT5" }, select: accountSelect });
  const direct = account?.directConnection;
  if (!account || !direct || direct.userId !== userId || direct.platform !== "MT5" || !direct.enabled || !direct.credentialEncrypted) return null;
  const owner = createHash("sha256").update(JSON.stringify([userId, accountId, direct.id, direct.login, direct.server, direct.credentialEncrypted])).digest("hex");
  return { id: account.id, name: account.name, broker: account.broker, login: direct.login, server: direct.server, owner };
}
type AuthorizedAccount = NonNullable<Awaited<ReturnType<typeof authorizedAccount>>>;

const snapshots = new Map<string, { until: number; state: Mt5MarketState }>();
const catalog = new Map<string, { until: number; symbols: string[]; lastReceivedAt: number }>();
const requests = new Map<string, { key: string; until: number; failure?: Mt5ConnectionStatus }>();
const inFlight = new Map<string, Promise<Mt5MarketFeed>>();

function prune<T extends { until: number }>(map: Map<string, T>, now: number, limit = 128) {
  for (const [key, entry] of map) if (entry.until <= now) map.delete(key);
  while (map.size >= limit) map.delete(map.keys().next().value!);
}

function sign(value: string) {
  if (!process.env.BETTER_AUTH_SECRET) return null;
  return createHmac("sha256", process.env.BETTER_AUTH_SECRET).update("inguardy:mt5-radar:v1:").update(value).digest();
}

function observationReference(account: AuthorizedAccount, terminal: string, reading: Mt5MarketReading, event?: Mt5Event) {
  const quote = reading.quoteStatus === "available" ? reading.quote : null;
  const depth = ["available", "partial"].includes(reading.depthStatus) ? reading.depth : null;
  if (!quote && !depth) return undefined;
  const { buy, sell, balance } = mt5DepthMetrics(depth);
  const market: Mt5ObservationContext = {
    accountId: account.id, accountName: account.name, broker: account.broker, server: account.server, source: terminal,
    bid: quote?.bid ?? null, ask: quote?.ask ?? null, spread: mt5Spread(quote, reading.instrument.digits), digits: reading.instrument.digits,
    buyDepth: buy, sellDepth: sell, balance, depthUnit: depth?.unit ?? null, depthLimit: depth?.limit ?? null,
    quoteStatus: reading.quoteStatus, depthStatus: reading.depthStatus, quoteTime: reading.quote?.sourceTime ?? null,
    depthTime: reading.depthTime, receivedAt: reading.receivedAt,
  };
  const value = Buffer.from(JSON.stringify({ owner: account.owner, market, symbol: reading.instrument.symbol,
    timestamp: event?.timestamp ?? quote?.sourceTime ?? depth?.collectedAt,
    event: event ? { kind: event.kind, side: event.side } : null })).toString("base64url");
  const signature = sign(value);
  return signature ? `${value}.${signature.toString("base64url")}` : undefined;
}

export async function resolveMt5Observation(userId: string, token: unknown, now: number) {
  if (typeof token !== "string" || token.length > 3500 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
  const [value, signature] = token.split(".");
  const expected = sign(value);
  if (!expected || !timingSafeEqual(Buffer.from(signature, "base64url"), expected)) return null;
  const claims = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as {
    owner: string; market: Mt5ObservationContext; symbol: string; timestamp: number; event: { kind: Mt5Event["kind"]; side?: Mt5Event["side"] } | null;
  };
  if (claims.market.receivedAt < now - mt5MarketRetention || claims.market.receivedAt > now + 5000) return null;
  const account = await authorizedAccount(userId, claims.market.accountId);
  if (account?.owner !== claims.owner) return null;
  return { market: claims.market, symbol: claims.symbol, timestamp: claims.timestamp, event: claims.event };
}

function statusFor(error: unknown): Mt5ConnectionStatus {
  if (!(error instanceof Mt5BridgeError)) return "error";
  switch (error.code) {
    case "NOT_FOUND": case "MISSING_CONFIGURATION": case "UNKNOWN_OPERATION": return "upgrade";
    case "MT5_TERMINAL_BUSY": return "busy";
    case "MT5_SYMBOL_UNAVAILABLE": return "symbolUnavailable";
    case "MT5_ACCOUNT_NOT_ACTIVE": case "MT5_TERMINAL_CLOSED": case "MT5_BRIDGE_UNAVAILABLE": case "MT5_TIMEOUT": return "disconnected";
    default: return "error";
  }
}

function withState(connection: Mt5ConnectionStatus, account: AuthorizedAccount, key: string, now: number, interval = pollMs): Mt5MarketFeed {
  const state = snapshots.get(key)?.state;
  if (!state) return { connection, pollMs: interval, lastReceivedAt: null };
  const current = readingAt(state, now);
  return { connection, pollMs: interval, lastReceivedAt: current.receivedAt, current, segment: state.segment,
    reference: connection === "connected" ? observationReference(account, state.terminal, current) : undefined,
    candles: state.candles.filter(candle => candle.time * 1000 + 60_000 > now - mt5MarketRetention),
    events: state.events.filter(item => item.reading.receivedAt > now - mt5MarketRetention).flatMap(({ event, reading }) => {
      const reference = observationReference(account, state.terminal, reading, event);
      return reference ? [{ event, reading, reference }] : [];
    }),
  };
}

export async function getMt5RadarFeed(userId: string, accountId: string, symbol?: string): Promise<Mt5MarketFeed | null> {
  const account = await authorizedAccount(userId, accountId);
  if (!account) return null;
  const now = Date.now();
  prune(snapshots, now); prune(catalog, now); prune(requests, now, 256);
  const key = `${account.owner}:${symbol ?? ""}`;
  const previousRequest = requests.get(account.owner);
  const cachedCatalog = catalog.get(key);
  if (!symbol && cachedCatalog) return { ...cachedCatalog, connection: "connected", pollMs };
  const existing = inFlight.get(key);
  if (existing) return existing;
  if (previousRequest && previousRequest.until > now && (symbol || previousRequest.key === key)) {
    const status = previousRequest.key === key ? previousRequest.failure ?? "connected" : "busy";
    return withState(status, account, key, now);
  }
  if (inFlight.size >= 1 || now < nextBridgeRead) return withState("busy", account, key, now);

  const request = collect(account, key, symbol).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  nextBridgeRead = now + 350;
  return request;
}

let nextBridgeRead = 0;

async function collect(account: AuthorizedAccount, key: string, symbol?: string) {
  try {
    const raw = await readMt5MarketBridge(account.login, account.server, symbol);
    const now = Date.now();
    if (!("version" in raw)) throw new Mt5BridgeError("Bridge update required", "UNKNOWN_OPERATION");
    if (symbol) {
      const parsed = mt5SnapshotPayload.parse(raw);
      if (parsed.login !== account.login || parsed.server.toLowerCase() !== account.server.toLowerCase() || parsed.snapshot.instrument.symbol !== symbol) throw new Error("Identity mismatch");
      const previous = snapshots.get(key)?.state;
      const state = ingestMt5Market(previous, parsed, now);
      if (!state || state === previous) throw new Error("Expired or out-of-order bridge response");
      snapshots.set(key, { state, until: now + mt5MarketRetention });
    } else {
      const parsed = mt5CatalogPayload.parse(raw);
      if (parsed.login !== account.login || parsed.server.toLowerCase() !== account.server.toLowerCase() || Math.abs(now - parsed.capturedAt) > 12_000) throw new Error("Identity or timestamp mismatch");
      catalog.set(key, { until: now + 15_000, symbols: parsed.symbols, lastReceivedAt: now });
    }
    requests.set(account.owner, { key, until: now + pollMs - 100 });
    const symbols = catalog.get(key)?.symbols;
    return { ...withState("connected", account, key, now), ...(symbols && { symbols, lastReceivedAt: now }) };
  } catch (error) {
    const now = Date.now();
    const failure = statusFor(error);
    const state = snapshots.get(key)?.state;
    if (state && failure !== "busy") state.interrupted = true;
    const retry = failure === "upgrade" || failure === "symbolUnavailable" ? 30_000 : failure === "busy" ? pollMs : Math.min(30_000, pollMs * 3);
    requests.set(account.owner, { key, failure, until: now + retry - 100 });
    return withState(failure, account, key, now, retry);
  }
}
