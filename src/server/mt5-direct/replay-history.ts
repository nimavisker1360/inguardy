import { prisma } from "@/lib/prisma";
import { MarketDataProviderError, type MarketTimeframe } from "@/server/market/market-data-service";
import { decryptMt5Credential } from "@/server/mt5-direct/credential-vault";
import { getOpenMt5ReplayAccounts, Mt5BridgeError, runMt5Bridge } from "@/server/mt5-direct/python-bridge";

let openAccounts: { until: number; value: ReturnType<typeof getOpenMt5ReplayAccounts> } | null = null;

export async function getActiveReplayAccountIds(userId: string) {
  const connections = await prisma.mt5DirectConnection.findMany({
    where: { userId, platform: "MT5", enabled: true, credentialEncrypted: { not: null }, account: { userId } },
    select: { accountId: true, login: true, server: true },
  });
  if (!connections.length) return [];
  if (!openAccounts || openAccounts.until <= Date.now()) {
    const scan = getOpenMt5ReplayAccounts();
    openAccounts = { until: Infinity, value: scan };
    void scan.then(
      () => { if (openAccounts?.value === scan) openAccounts.until = Date.now() + 2000; },
      () => { if (openAccounts?.value === scan) openAccounts = null; },
    );
  }
  const ids = (await openAccounts.value).flatMap(active => connections.filter(connection =>
    connection.login === active.login && connection.server.toLowerCase() === active.server.toLowerCase(),
  ).map(connection => connection.accountId));
  return Array.from(new Set(ids));
}

export async function getMt5ReplayCandles({
  userId,
  accountId,
  symbol,
  timeframe,
  end,
  limit,
  live,
}: {
  userId: string;
  accountId: string;
  symbol: string;
  timeframe: MarketTimeframe;
  end?: Date;
  limit: number;
  live?: boolean;
}) {
  const account = await prisma.tradingAccount.findFirst({
    where: { id: accountId, userId },
    select: {
      directConnection: {
        select: { userId: true, platform: true, enabled: true, server: true, login: true, credentialEncrypted: true },
      },
    },
  });
  if (!account) throw new MarketDataProviderError("The selected trading account is unavailable.", 404);
  const connection = account.directConnection;
  if (!connection?.enabled || connection.platform !== "MT5" || connection.userId !== userId || !connection.credentialEncrypted) return null;
  const password = decryptMt5Credential(connection.credentialEncrypted);
  if (!password) throw new MarketDataProviderError("Reconnect this MT5 account to load its candle history.", 503);

  try {
    const result = await runMt5Bridge({
      operation: "candles",
      server: connection.server,
      login: connection.login,
      password,
      symbol,
      timeframe,
      to: end,
      bars: limit,
      live,
      timeoutMs: 55_000,
    });
    if (result.account.login !== connection.login ||
      result.account.server?.toLowerCase() !== connection.server.toLowerCase() ||
      !Array.isArray(result.candles)) {
      throw new MarketDataProviderError("The MT5 history service could not verify the selected account.", 503);
    }
    return result.candles;
  } catch (error) {
    if (!(error instanceof Mt5BridgeError)) throw error;
    if (error.code === "MT5_SYMBOL_UNAVAILABLE") {
      throw new MarketDataProviderError("This instrument is unavailable from the selected MT5 broker.", 422);
    }
    if (error.code === "MT5_ACCOUNT_NOT_ACTIVE" || error.code === "MT5_TERMINAL_AMBIGUOUS") {
      throw new MarketDataProviderError("The selected account is not active in MT5. Select the active broker in Replay setup or sign in to the selected account in MT5.", 503);
    }
    if (error.code === "MT5_TERMINAL_CLOSED") {
      throw new MarketDataProviderError("Open MetaTrader 5 manually to load Market Replay.", 409);
    }
    if (error.code === "MT5_BRIDGE_UNAVAILABLE" || error.code === "MT5_INITIALIZE_FAILED") {
      throw new MarketDataProviderError("The MT5 history connection is unavailable. Try loading the replay again once MT5 is ready.", 503);
    }
    if (error.code === "MT5_AUTH_FAILED") {
      throw new MarketDataProviderError("The broker rejected this MT5 login. Reconnect the account in Trading accounts and try again.", 503);
    }
    throw new MarketDataProviderError("The selected MT5 account could not provide candles. Check the broker connection and try loading the replay again.", 503);
  }
}
