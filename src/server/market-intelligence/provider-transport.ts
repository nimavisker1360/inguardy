import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Frame, Instrument } from "@/lib/market-intelligence/types";
import { twelveDataCacheSeconds, twelveDataConsumers, twelveDataLicensed, type PriceConsumer, type TwelveDataConsumer } from "@/server/market/twelve-data-access";

export type ProviderIssue = "missing-key" | "disabled" | "authentication" | "subscription" | "unsupported" | "unavailable" | "quota" | "budget" | "invalid-data";
export type ProviderEvent = { at: string; operation: Endpoint; issue?: ProviderIssue };
export type ProviderUsage = { plan: string | null; minuteLimit: number; minuteUsed: number; dailyLimit: number | null; dailyUsed: number | null; checkedAt: string };
export type InstrumentCheck = { symbol: Instrument; frame: Frame; quote: boolean; candles: number; quoteIssue?: ProviderIssue; seriesIssue?: ProviderIssue; observedAt: string | null; stale: boolean | null; at: string };
type Endpoint = "quote" | "time_series" | "api_usage";
type Outcome<T> = { data: T; issue?: undefined } | { data: null; issue: ProviderIssue };
type Cached = { expires: number; pending?: string; result?: Outcome<unknown> };
type State = {
  adminLimits?: {minute?:number;daily?:number};
  minute?: number; minuteLocal?: number; day?: number; dayLocal?: number;
  blockedUntil?: number; blockIssue?: ProviderIssue; failures?: number;
  lastSuccess?: ProviderEvent; lastFailure?: ProviderEvent; usage?: ProviderUsage; usageDayLocal?: number; usageCredential?: string;
  providerMinute?: { at: number; left: number }; checks?: Partial<Record<Instrument, InstrumentCheck>>;
  minuteByModule?: Partial<Record<TwelveDataConsumer, number>>;
  dayByModule?: Partial<Record<TwelveDataConsumer, number>>;
  cache?: Record<string, Cached>;
};
const stateId = "twelve-data-telemetry";
const minute = 60_000;
const day = 86_400_000;
const budget = (name: string, fallback: number, ceiling: number) => {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, ceiling) : fallback;
};
export const globalLimits = () => ({
  minute: budget("MARKET_TWELVE_DATA_CREDITS_PER_MINUTE", 6, Number.MAX_SAFE_INTEGER),
  day: budget("MARKET_TWELVE_DATA_DAILY_BUDGET", 650, Number.MAX_SAFE_INTEGER),
});

function effectiveLimits(state:State){
 const fallback=globalLimits()
 return {minute: state.adminLimits?.minute??fallback.minute,day:state.adminLimits?.daily??fallback.day}
}

async function changeState<T>(action: (state: State) => T): Promise<T> {
  return prisma.$transaction(async tx => {
    // One short database lock per reservation, shared across app workers.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(318021, 12)`;
    const row = await tx.marketIntelligenceConfig.findUnique({ where: { id: stateId } });
    const state = (row?.settings as State | undefined) ?? {};
    const config=await tx.marketIntelligenceConfig.findUnique({where:{id:"market-history-v1"}})
    const cap=(config?.id==="market-history-v1"?config.settings:undefined) as {minute?:number;daily?:number}|undefined
    state.adminLimits={minute:cap?.minute,daily:cap?.daily}
    const result = action(state);
    const settings = state as Prisma.InputJsonObject;
    await tx.marketIntelligenceConfig.upsert({ where: { id: stateId }, create: { id: stateId, settings }, update: { settings } });
    return result;
  });
}

export function endpointCredits(endpoint: Endpoint, query: Record<string, string>) {
  if (endpoint === "api_usage") return 1;
  // Quote and time_series each cost one credit per symbol, including repeated entries in a batch.
  return query.symbol?.split(",").filter(symbol => symbol.trim()).length || 1;
}

function reserve(state: State, now: number, weight: number, consumer: TwelveDataConsumer): ProviderIssue | null {
  if ((state.blockedUntil ?? 0) > now) return state.blockIssue ?? "unavailable";
  const limits = effectiveLimits(state);
  const currentDay = Math.floor(now / day);
  const currentMinute = Math.floor(now / minute);
  const recentUsage = state.usage && Math.floor(Date.parse(state.usage.checkedAt) / day) === currentDay ? state.usage : undefined;
  const dayLocal = state.day === currentDay ? state.dayLocal ?? 0 : 0;
  const minuteLocal = state.minute === currentMinute ? state.minuteLocal ?? 0 : 0;
  const dailyLimit = recentUsage?.dailyLimit;
  const dailyUsed = recentUsage?.dailyUsed;
  if (dayLocal + weight > limits.day || (dailyLimit != null && dailyUsed != null && dailyUsed + Math.max(0, dayLocal - (state.usageDayLocal ?? 0)) + weight > dailyLimit)) return "budget";
  if (minuteLocal + weight > Math.min(limits.minute, recentUsage?.minuteLimit ?? limits.minute)) return "budget";
  if (state.providerMinute?.at === currentMinute) {
    if (state.providerMinute.left < weight) return "quota";
    state.providerMinute.left -= weight;
  }
  if (state.day !== currentDay) state.dayByModule = {};
  if (state.minute !== currentMinute) state.minuteByModule = {};
  state.day = currentDay;
  state.dayLocal = dayLocal + weight;
  state.minute = currentMinute;
  state.minuteLocal = minuteLocal + weight;
  state.dayByModule = { ...state.dayByModule, [consumer]: (state.dayByModule?.[consumer] ?? 0) + weight };
  state.minuteByModule = { ...state.minuteByModule, [consumer]: (state.minuteByModule?.[consumer] ?? 0) + weight };
  return null;
}

export function classifyProviderError(code: number, message: string): ProviderIssue {
  if (code === 429) return "quota";
  if (code === 401 || /invalid.*(api key|apikey)|(api key|apikey).*(invalid|missing)/i.test(message)) return "authentication";
  if (code === 403 || /subscription|upgrade|entitlement|\bplan\b/i.test(message)) return "subscription";
  if (code === 404 || /symbol|no data/i.test(message)) return "unsupported";
  return "unavailable";
}

function integer(value: unknown) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

async function upstream<T>(key: string, endpoint: Endpoint, params: URLSearchParams, parse: (raw: unknown) => T | null) {
  let data: T | null = null;
  let issue: ProviderIssue = "unavailable";
  let dailyQuota = false;
  let remaining: number | null = null;
  let retryAt: number | null = null;
  try {
    const response = await fetch(`https://api.twelvedata.com/${endpoint}?${params}`, {
      cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error",
      headers: { Accept: "application/json", Authorization: "apikey " + key },
    });
    remaining = integer(response.headers.get("api-credits-left"));
    const retry = response.headers.get("retry-after");
    const delay = integer(retry);
    const retryTime = delay == null ? Date.parse(retry ?? "") : Date.now() + delay * 1000;
    if (Number.isFinite(retryTime)) retryAt = retryTime;
    const payload = await response.json().catch(() => null);
    if (response.ok && payload && payload.status !== "error") {
      data = parse(payload);
      issue = "invalid-data";
    } else {
      const message = typeof payload?.message === "string" ? payload.message : "";
      issue = classifyProviderError(response.status === 429 ? 429 : integer(payload?.code) ?? response.status, message);
      dailyQuota = issue === "quota" && /daily|per day/i.test(message);
    }
  } catch {
    // Transport and provider error strings never leave the server.
  }
  const result: Outcome<T> = data === null ? { data: null, issue } : { data };
  return { result, remaining, retryAt, dailyQuota };
}

const compactCache = (state: State, now: number) => {
  const cache = state.cache ??= {};
  for (const [id, entry] of Object.entries(cache)) if (entry.expires <= now) delete cache[id];
  return cache;
};

async function request<T>(consumer: TwelveDataConsumer, endpoint: Endpoint, query: Record<string, string>, cacheSeconds: number, parse: (raw: unknown) => T | null): Promise<Outcome<T>> {
  const key = process.env.TWELVE_DATA_API_KEY?.trim();
  if (!key) return { data: null, issue: "missing-key" };
  const params = new URLSearchParams(query);
  params.sort();
  const diagnostics = consumer === "admin-diagnostics";
  const scope = diagnostics ? "diagnostics-v1" : "licensed:" + process.env.TWELVE_DATA_LICENSE_REFERENCE;
  const credential = createHash("sha256").update(key).digest("hex");
  const cacheKey = createHash("sha256").update(JSON.stringify([scope, credential, endpoint, params.toString()])).digest("hex");
  const weight = endpointCredits(endpoint, query);
  const lease = randomUUID();
  let started = Date.now();
  const until = started + 9_000;
  let acquired = false;
  while (Date.now() < until) {
    started = Date.now();
    const slot = await changeState(state => {
      if (!diagnostics && (state.usageCredential !== credential || !state.usage?.plan || started-Date.parse(state.usage.checkedAt)>day || state.usage.plan.toLowerCase() === "basic")) {
        return { issue: "disabled" } as const;
      }
      const cache = compactCache(state, started);
      const entry = cache[cacheKey];
      if (entry?.pending) return { wait: true } as const;
      if (entry?.result && (cacheSeconds > 0 || entry.result.issue)) return { result: entry.result } as const;
      const issue = reserve(state, started, weight, consumer);
      if (issue) return { issue } as const;
      if (Object.keys(cache).length >= 32) {
        const completed = Object.keys(cache).filter(id => !cache[id].pending);
        completed.sort((a, b) => cache[a].expires - cache[b].expires);
        if (completed[0]) delete cache[completed[0]];
      }
      cache[cacheKey] = { pending: lease, expires: started + 11_000 };
      return { acquired: true } as const;
    }).catch(() => ({ issue: "unavailable" } as const));
    if ("result" in slot && slot.result) return slot.result as Outcome<T>;
    if (slot.issue) return { data: null, issue: slot.issue };
    if ("acquired" in slot) { acquired = true; break; }
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  if (!acquired) return { data: null, issue: "unavailable" };
  const { result, remaining, retryAt, dailyQuota } = await upstream(key, endpoint, params, parse);
  const now = Date.now();
  const event: ProviderEvent = { at: new Date(now).toISOString(), operation: endpoint };
  await changeState(state => {
    const cache = compactCache(state, now);
    if (cache[cacheKey]?.pending === lease) {
      const smallEnough = JSON.stringify(result).length <= 256_000;
      if ((cacheSeconds > 0 && smallEnough) || result.issue) {
        cache[cacheKey] = { result, expires: now + (result.issue ? 15 : cacheSeconds) * 1000 };
      } else {
        delete cache[cacheKey];
      }
    }
    const currentMinute = Math.floor(now / minute);
    if (remaining != null && Math.floor(started / minute) === currentMinute) {
      const prior = state.providerMinute?.at === currentMinute ? state.providerMinute.left : remaining;
      state.providerMinute = { at: currentMinute, left: Math.min(prior, remaining) };
    }
    if (result.data !== null) {
      state.lastSuccess = event;
      if ((state.blockedUntil ?? 0) <= now) state.failures = 0;
      if (endpoint === "api_usage") {
        state.usage = result.data as ProviderUsage;
        state.usageDayLocal = state.dayLocal;
        state.usageCredential = credential;
      }
      return;
    }
    const issue = result.issue;
    state.lastFailure = { ...event, issue };
    if (issue === "quota") {
      const reset = dailyQuota ? (Math.floor(now / day) + 1) * day : (currentMinute + 1) * minute;
      state.blockedUntil = Math.max(retryAt ?? 0, reset, state.blockedUntil ?? 0);
      state.blockIssue = issue;
    } else if (issue === "unavailable" || issue === "authentication") {
      state.failures = Math.min(6, (state.failures ?? 0) + 1);
      if (state.blockIssue !== "quota" || (state.blockedUntil ?? 0) <= now) {
        state.blockedUntil = Math.max(state.blockedUntil ?? 0, now + Math.min(300_000, 5000 * 2 ** state.failures));
        state.blockIssue = issue;
      }
    }
  }).catch(() => undefined);
  return result;
}

const inFlight = new Map<string, Promise<Outcome<unknown>>>();
export async function readProvider<T>(consumer: PriceConsumer, endpoint: Exclude<Endpoint, "api_usage">, query: Record<string, string>, parse: (raw: unknown) => T | null, ttlSeconds = 300): Promise<Outcome<T>> {
  if (!twelveDataLicensed(consumer)) return { data: null, issue: "disabled" };
  const params = new URLSearchParams(query);
  params.sort();
  const id = endpoint + "?" + params;
  let pending = inFlight.get(id);
  if (!pending) {
    pending = request(consumer, endpoint, query, Math.min(twelveDataCacheSeconds(), ttlSeconds), raw => raw ?? null);
    inFlight.set(id, pending);
    const current = pending;
    void pending.finally(() => { if (inFlight.get(id) === current) inFlight.delete(id); });
  }
  const result = await pending;
  if (result.issue) return { data: null, issue: result.issue };
  try {
    const data = parse(result.data);
    return data === null ? { data: null, issue: "invalid-data" } : { data };
  } catch {
    return { data: null, issue: "invalid-data" };
  }
}

export function refreshProviderUsage() {
  return request("admin-diagnostics", "api_usage", {}, 15, raw => {
    const row = raw as Record<string, unknown>;
    const minuteLimit = integer(row.plan_limit);
    const minuteUsed = integer(row.current_usage);
    if (!minuteLimit || minuteUsed === null) return null;
    return {
      minuteLimit, minuteUsed, dailyLimit: integer(row.plan_daily_limit), dailyUsed: integer(row.daily_usage),
      plan: typeof row.plan_category === "string" && /^[a-z0-9_-]{1,32}$/i.test(row.plan_category) ? row.plan_category : null,
      checkedAt: new Date().toISOString(),
    };
  });
}

export function diagnosticObservation(endpoint: "quote" | "time_series", query: Record<string, string>) {
  // Only availability, observation time, and row count leave the diagnostic request.
  return request("admin-diagnostics", endpoint, query, 30, raw => {
    const row = raw as Record<string, unknown>;
    if (endpoint === "quote") {
      const timestamp = Number(row.last_quote_at ?? row.timestamp) * 1000;
      return Number(row.close) > 0 && timestamp > 0 && timestamp <= Date.now() + 5000 ? { count: 1, timestamp } : null;
    }
    const bars = Array.isArray(row.values) ? row.values.filter(bar =>
      bar && ["open", "high", "low", "close"].every(field => Number(bar[field]) > 0)) : [];
    const stamp = typeof bars[0]?.datetime === "string" ? bars[0].datetime.replace(" ", "T") : "";
    const value = Date.parse(stamp.length === 10 ? stamp + "T00:00:00Z" : stamp + "Z");
    return bars.length ? { count: bars.length, timestamp: Number.isFinite(value) ? value : null } : null;
  });
}

export async function providerReport() {
  const row = await prisma.marketIntelligenceConfig.findUnique({ where: { id: stateId } });
  const state = (row?.settings as State | undefined) ?? {};
  const now = Date.now();
  const sameDay = state.day === Math.floor(now / day);
  const sameMinute = state.minute === Math.floor(now / minute);
  const totalToday = sameDay ? state.dayLocal ?? 0 : 0;
  const byModule = [...twelveDataConsumers, "admin-diagnostics" as const].map(consumer => ({
    consumer, today: sameDay ? state.dayByModule?.[consumer] ?? 0 : 0,
    minute: sameMinute ? state.minuteByModule?.[consumer] ?? 0 : 0,
  }));
  return {
    limits: effectiveLimits(state), usage: state.usage ?? null, totalToday, byModule,
    priorToday: Math.max(0, totalToday - byModule.reduce((sum, item) => sum + item.today, 0)),
    minuteLeft: state.providerMinute?.at === Math.floor(now / minute) ? state.providerMinute.left : null,
    lastSuccess: state.lastSuccess ?? null, lastFailure: state.lastFailure ?? null,
    retryAt: (state.blockedUntil ?? 0) > now ? new Date(state.blockedUntil!).toISOString() : null,
    checks: Object.values(state.checks ?? {}),
  };
}

export function recordInstrumentCheck(test: InstrumentCheck) {
  return changeState(state => { state.checks = { ...state.checks, [test.symbol]: test }; });
}



