import os from "os";
import { boundedHistoryBatch } from "@/server/history-import";
import {
  Mt5DirectConnectionStatus,
  Prisma,
  type Mt5DirectConnection,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptMt5Credential } from "@/server/mt5-direct/credential-vault";
import { persistMt5Deals, positionIdentity, projectMt5Positions } from "@/server/mt5-direct/projector";
import { Mt5BridgeError, runMt5Bridge } from "@/server/mt5-direct/python-bridge";
import { captureMt5TradeScreenshots } from "@/server/mt5-direct/screenshots";
import { persistMt5AccountTelemetry } from "@/server/mt5-direct/telemetry";
import { evaluateStoredAccountSafely } from "@/server/risk-guardian/service";

const RECONCILIATION_OVERLAP_MS = 5 * 60 * 1000;
const LEASE_MS = 15 * 60 * 1000;

export const MT5_SYNC_WORKER_ID = `${os.hostname()}:${process.pid}`;

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown MT5 synchronization error";
  return message.replace(/[\r\n]+/g, " ").slice(0, 1000);
}

export async function acquireMt5ConnectionLease(connectionId: string, owner = MT5_SYNC_WORKER_ID) {
  const now = new Date();
  const result = await prisma.mt5DirectConnection.updateMany({
    where: {
      id: connectionId,
      enabled: true,
      credentialEncrypted: { not: null },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    },
    data: {
      leaseOwner: owner,
      leaseUntil: new Date(now.getTime() + LEASE_MS),
    },
  });
  return result.count === 1;
}

export async function releaseMt5ConnectionLease(connectionId: string, owner = MT5_SYNC_WORKER_ID) {
  await prisma.mt5DirectConnection.updateMany({
    where: { id: connectionId, leaseOwner: owner },
    data: { leaseOwner: null, leaseUntil: null },
  });
}

function syncStart(connection: Mt5DirectConnection, now: Date) {
  const cursor = connection.cursorAt || connection.historyStartAt;
  const continuingMt4Backfill = connection.platform === "MT4" && connection.status === Mt5DirectConnectionStatus.INITIAL_SYNC;
  if (continuingMt4Backfill || cursor.getTime() < now.getTime() - RECONCILIATION_OVERLAP_MS) return cursor;

  const overlapStart = cursor.getTime() - RECONCILIATION_OVERLAP_MS;
  return new Date(connection.platform === "MT4"
    ? overlapStart
    : Math.max(overlapStart, connection.historyStartAt.getTime()));
}

export async function synchronizeMt5Connection(connectionId: string, owner = MT5_SYNC_WORKER_ID) {
  const startedAt = new Date();
  const renewed = await prisma.mt5DirectConnection.updateMany({
    where: { id: connectionId, enabled: true, leaseOwner: owner, leaseUntil: { gt: startedAt } },
    data: { leaseUntil: new Date(startedAt.getTime() + LEASE_MS) },
  });
  if (renewed.count !== 1) throw new Error("MT5 synchronization lease is no longer owned by this request");
  const connection = await prisma.mt5DirectConnection.findUnique({ where: { id: connectionId } });
  if (!connection || !connection.enabled) {
    throw new Error("MT5 direct connection is not enabled");
  }

  const password = decryptMt5Credential(connection.credentialEncrypted);
  if (!password) {
    throw new Error("MT5 credential is unavailable");
  }

  const through = new Date();
  const from = syncStart(connection, through);
  const platform = connection.platform === "MT4" ? "MT4" : "MT5";
  const trackedPositions = await prisma.trade.findMany({
    where: { accountId: connection.accountId, source: platform === "MT4" ? "MT4" : "MT5_DIRECT", status: "OPEN", mt5Ticket: { not: null } },
    select: { mt5Ticket: true },
    orderBy: { openedAt: "asc" },
    take: 100,
  });
  await prisma.mt5DirectConnection.updateMany({
    where: { id: connection.id, leaseOwner: owner },
    data: { lastAttemptAt: new Date() },
  });

  try {
    const fetchSnapshot = (to: Date) => runMt5Bridge({
      operation: "sync", platform, server: connection.server, login: connection.login, password,
      from, to, positionIds: trackedPositions.map(position => position.mt5Ticket!),
    });
    const batch = platform === "MT4"
      ? { snapshot: await fetchSnapshot(through), to: through }
      : await boundedHistoryBatch({
          from, to: through, size: snapshot => snapshot.deals.length, fetch: fetchSnapshot,
        });
    const snapshot = batch.snapshot;
    if (String(snapshot.account.login) !== connection.login ||
        snapshot.account.server?.toLowerCase() !== connection.server.toLowerCase()) {
      throw new Error(`${platform} snapshot belongs to a different broker account`);
    }
    const allDeals = [...snapshot.deals, ...(snapshot.reconciliation?.deals ?? [])];
    const allOrders = [...snapshot.historyOrders, ...(snapshot.reconciliation?.historyOrders ?? [])];
    const checkpoint = platform === "MT4" && snapshot.historyThrough ? new Date(snapshot.historyThrough) : batch.to;
    if (!Number.isFinite(checkpoint.getTime()) || checkpoint <= from || checkpoint > batch.to) {
      throw new Error(`${platform} returned an invalid history checkpoint`);
    }
    const willBeActive = platform === "MT4"
      ? !snapshot.historyThrough && checkpoint.getTime() >= Date.now() - RECONCILIATION_OVERLAP_MS
      : checkpoint.getTime() === through.getTime();
    if (platform === "MT5" && snapshot.deals.length > 0 && snapshot.symbols.length === 0) {
      console.warn(JSON.stringify({
        timestamp: new Date().toISOString(),
        event: "mt5_sync_missing_symbols",
        connectionId: connection.id,
        deals: snapshot.deals.length,
      }));
    }
    const now = new Date();
    const result = await prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Mt5DirectConnection" WHERE "id" = ${connection.id}
            AND "leaseOwner" = ${owner} AND "leaseUntil" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND "enabled" = true
          FOR UPDATE
        `;
        if (!locked.length) throw new Error("MT5 synchronization lease expired before commit");
        const persisted = await persistMt5Deals(tx, connection, allDeals);
        const accountInfo = snapshot.account;
        const telemetryPersisted = await persistMt5AccountTelemetry(tx, {
          accountId: connection.accountId,
          currency: accountInfo.currency || "USD",
          capturedAt: now,
          account: accountInfo,
          deals: snapshot.deals,
          symbols: snapshot.symbols,
        });
        const positionIds = [
          ...persisted.positionIds,
          ...snapshot.positions.map(positionIdentity),
          ...(snapshot.reconciliation?.positionIds ?? []),
        ].filter(Boolean);
        const projected = await projectMt5Positions(
          tx,
          connection,
          positionIds,
          snapshot.positions,
          allOrders
        );
        await tx.tradingAccount.update({
          where: { id: connection.accountId },
          data: {
            name: accountInfo.name || undefined,
            broker: accountInfo.company || connection.server,
            platform,
            currency: accountInfo.currency || undefined,
            balance:
              accountInfo.balance === undefined
                ? undefined
                : new Prisma.Decimal(accountInfo.balance),
            accountType:
              accountInfo.trade_mode === 0
                ? "DEMO"
                : accountInfo.trade_mode === 1
                  ? "CONTEST"
                  : accountInfo.trade_mode === 2
                    ? "REAL"
                    : undefined,
            mt5AccountNumber: connection.login,
            ingestionMode: platform === "MT4" ? "DIRECT_MT4" : "DIRECT_MT5",
            lastConnectedAt: now,
            lastSyncAt: now,
          },
        });
        const updatedConnection = await tx.mt5DirectConnection.update({
          where: { id: connection.id },
          data: {
            status: willBeActive
              ? Mt5DirectConnectionStatus.ACTIVE
              : Mt5DirectConnectionStatus.INITIAL_SYNC,
            cursorAt: checkpoint,
            lastConnectedAt: now,
            lastSyncAt: now,
            lastError: null,
            importedDealCount: { increment: persisted.created },
            leaseUntil: new Date(Date.now() + LEASE_MS),
          },
        });
        return {
          createdDeals: persisted.created,
          projectedTrades: projected,
          symbolSpecificationsPersisted: telemetryPersisted.symbolSpecificationsPersisted,
          counts: {
            positions: snapshot.positions.length,
            deals: snapshot.deals.length,
            orders: snapshot.orders.length,
            historyOrders: snapshot.historyOrders.length,
            symbols: snapshot.symbols.length,
          },
          connection: updatedConnection,
        };
      },
      { timeout: 60_000 }
    );

    let screenshotResult = { captured: 0, errors: [] as string[] };
    try {
      if (platform === "MT5" && willBeActive) screenshotResult = await captureMt5TradeScreenshots(connection, password);
    } catch (error) {
      screenshotResult.errors.push(errorMessage(error));
    }
    await evaluateStoredAccountSafely(connection.accountId);
    return {
      ...result,
      capturedScreenshots: screenshotResult.captured,
      screenshotErrors: screenshotResult.errors,
    };
  } catch (error) {
    if (error instanceof Mt5BridgeError && ["MT4_TERMINAL_BUSY", "MT5_TERMINAL_BUSY"].includes(error.code)) {
      throw error;
    }
    await prisma.mt5DirectConnection.updateMany({
      where: { id: connection.id, leaseOwner: owner },
      data: {
        status: Mt5DirectConnectionStatus.ERROR,
        lastError: errorMessage(error),
      },
    });
    throw error;
  }
}

export async function testMt5Credentials(input: {
  platform?: "MT4" | "MT5";
  server: string;
  login: string;
  password: string;
}) {
  try {
    return await runMt5Bridge({ operation: "snapshot", ...input, timeoutMs: 115_000 });
  } catch (error) {
    if (error instanceof Mt5BridgeError) {
      throw error;
    }
    throw new Mt5BridgeError(errorMessage(error));
  }
}
