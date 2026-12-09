import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { prisma } from "@/lib/prisma";
import { frames } from "@/lib/market-intelligence/types";
import { providerFor, twelveDataChartFeed } from "./provider";
import { classifyProviderError, diagnosticObservation, endpointCredits, globalLimits, readProvider, refreshProviderUsage } from "./provider-transport";

function environment(t: TestContext, vars: Record<string, string>) {
  const before = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function telemetryFixture(t: TestContext) {
  let state = {};
  let queue = Promise.resolve<unknown>(null);
  const tx = {
    $executeRaw: async () => 0,
    marketIntelligenceConfig: {
      findUnique: async () => ({ settings: structuredClone(state) }),
      upsert: async ({ update }: { update: { settings: object } }) => { state = structuredClone(update.settings); },
    },
  };
  const original = prisma.$transaction;
  prisma.$transaction = ((run: (client: typeof tx) => Promise<unknown>) => {
    const result = queue.then(() => run(tx));
    queue = result.catch(() => undefined);
    return result;
  }) as unknown as typeof original;
  t.after(() => { prisma.$transaction = original; });
  return () => state;
}

const evaluation = { TWELVE_DATA_API_KEY: "chart-test-key", MARKET_TWELVE_DATA_INTERNAL_TESTING: "true", MARKET_TWELVE_DATA_CREDITS_PER_MINUTE: "6", MARKET_TWELVE_DATA_DAILY_BUDGET: "650",
  TWELVE_DATA_LICENSED_USES: "", TWELVE_DATA_LICENSE_REFERENCE: "", TWELVE_DATA_PERSISTENT_CACHE_SECONDS: "" };
const license = { TWELVE_DATA_LICENSE_REFERENCE: "test-approval", TWELVE_DATA_LICENSED_USES: "market-intelligence,backtesting,ai-market-radar" };
const usage = (plan: string) => Response.json({ current_usage: 1, plan_limit: 8, daily_usage: 1, plan_daily_limit: 800, plan_category: plan });

test("Basic allows metadata diagnostics and blocks all price consumers before spending credits", async t => {
  environment(t, { ...evaluation, ...license, MARKET_TWELVE_DATA_DISPLAY_AUTHORIZED: "true" });
  const state = telemetryFixture(t);
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const request = new URL(url);
    assert.equal(request.hostname, "api.twelvedata.com");
    assert.equal(request.searchParams.has("apikey"), false);
    assert.equal(new Headers(options.headers).get("authorization"), "apikey chart-test-key");
    if (request.pathname === "/api_usage") return usage("basic");
    return Response.json({ close: 3245.123456, timestamp: Math.floor(Date.now() / 1000) });
  });
  const args = { symbol: "XAU/USD" };
  assert.equal((await readProvider("backtesting", "quote", args, value => value)).issue, "disabled");
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await refreshProviderUsage()).data?.plan, "basic");
  assert.equal((await readProvider("backtesting", "quote", args, value => value)).issue, "disabled");
  assert.equal((await readProvider("ai-market-radar", "time_series", args, value => value)).issue, "disabled");
  const observations = await Promise.all([diagnosticObservation("quote", args), diagnosticObservation("quote", args)]);
  assert.deepEqual(observations[0], observations[1]);
  assert.equal(observations[0].data?.count, 1);
  assert.equal(JSON.stringify(state()).includes("3245.123456"), false);
  assert.equal(fetch.mock.callCount(), 2);
});

test("scope checks and weighted reservations share one minute cap across all eligible modules", async t => {
  environment(t, { ...evaluation, ...license, MARKET_TWELVE_DATA_DISPLAY_AUTHORIZED: "true", TWELVE_DATA_PERSISTENT_CACHE_SECONDS: "30" });
  const state = telemetryFixture(t);
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) => new URL(url).pathname === "/api_usage" ? usage("venture") : Response.json({ values: [1] }));
  assert.equal(endpointCredits("api_usage", {}), 1);
  assert.equal(endpointCredits("quote", { symbol: "XAU/USD,EUR/USD,GBP/USD" }), 3);
  assert.deepEqual(globalLimits(), { minute: 6, day: 650 });
  assert.ok((await refreshProviderUsage()).data);
  const config = { provider: "twelve-data" as const, instruments: ["EUR/USD" as const], timeframes: [...frames], updateSeconds: 60 };
  assert.ok(twelveDataChartFeed(config));
  assert.equal(providerFor(config, "risk-guardian"), null);
  const first = { symbol: "XAU/USD,EUR/USD,GBP/USD" };
  const calls = await Promise.all([
    readProvider("backtesting", "time_series", first, value => value),
    readProvider("market-intelligence", "time_series", first, value => value),
  ]);
  assert.deepEqual(calls[0], calls[1]);
  assert.ok((await readProvider("market-intelligence", "time_series", first, value => value)).data);
  assert.ok((await readProvider("ai-market-radar", "time_series", { symbol: "SPX,NDX" }, value => value)).data);
  assert.equal((await readProvider("market-intelligence", "quote", { symbol: "BTC/USD" }, value => value)).issue, "budget");
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual((state() as { dayByModule: unknown }).dayByModule, { "admin-diagnostics": 1, backtesting: 3, "ai-market-radar": 2 });
});

test("shared backoff handles 429 without charging a second request", async t => {
  environment(t, evaluation);
  telemetryFixture(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ code: 429, status: "error", message: "Daily limit reached" }, { status: 429 }));
  assert.equal(classifyProviderError(404, "Symbol is available on an upgraded plan"), "subscription");
  assert.equal(classifyProviderError(404, "Symbol not found"), "unsupported");
  assert.equal(classifyProviderError(401, "Authentication failed"), "authentication");
  assert.equal(classifyProviderError(503, "Service down"), "unavailable");
  assert.equal((await diagnosticObservation("quote", { symbol: "EUR/USD" })).issue, "quota");
  assert.equal((await refreshProviderUsage()).issue, "quota");
  assert.equal(fetch.mock.callCount(), 1);
});

test("daily budget blocks the next outbound request", async t => {
  environment(t, { ...evaluation, MARKET_TWELVE_DATA_DAILY_BUDGET: "1" });
  telemetryFixture(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => usage("basic"));
  assert.ok((await refreshProviderUsage()).data);
  assert.equal((await diagnosticObservation("quote", { symbol: "EUR/USD" })).issue, "budget");
  assert.equal(fetch.mock.callCount(), 1);
});
