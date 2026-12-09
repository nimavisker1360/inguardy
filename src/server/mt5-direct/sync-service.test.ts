import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "@/lib/prisma";
import { encryptMt5Credential } from "./credential-vault";
import { acquireMt5ConnectionLease, synchronizeMt5Connection } from "./sync-service";

test("MT5 leases cannot be reacquired by a second call from the same worker", async t => {
  let held = false;
  const original = prisma.mt5DirectConnection.updateMany;
  (prisma.mt5DirectConnection as any).updateMany = async ({ where }: any) => {
    assert.ok(where.OR.every((clause: any) => !("leaseOwner" in clause)));
    if (held) return { count: 0 };
    held = true;
    return { count: 1 };
  };
  t.after(() => { prisma.mt5DirectConnection.updateMany = original; });
  assert.equal(await acquireMt5ConnectionLease("connection", "worker"), true);
  assert.equal(await acquireMt5ConnectionLease("connection", "worker"), false);
});

test("MT5 sync rejects a lost lease before contacting the broker", async t => {
  const original = prisma.mt5DirectConnection.updateMany;
  (prisma.mt5DirectConnection as any).updateMany = async () => ({ count: 0 });
  t.after(() => { prisma.mt5DirectConnection.updateMany = original; });
  await assert.rejects(synchronizeMt5Connection("connection", "worker"), /lease/);
});

test("MT5 reconciliation sends tracked open IDs and rejects a mismatched broker snapshot without committing", async t => {
  const originalUpdate = prisma.mt5DirectConnection.updateMany;
  const originalConnection = prisma.mt5DirectConnection.findUnique;
  const originalTrades = prisma.trade.findMany;
  const originalTransaction = prisma.$transaction;
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.MT5_BRIDGE_URL;
  const originalKey = process.env.MT5_CREDENTIAL_ENCRYPTION_KEY;
  t.after(() => {
    prisma.mt5DirectConnection.updateMany = originalUpdate;
    prisma.mt5DirectConnection.findUnique = originalConnection;
    prisma.trade.findMany = originalTrades;
    prisma.$transaction = originalTransaction;
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.MT5_BRIDGE_URL;
    else process.env.MT5_BRIDGE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.MT5_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.MT5_CREDENTIAL_ENCRYPTION_KEY = originalKey;
  });
  process.env.MT5_BRIDGE_URL = "http://bridge.invalid";
  process.env.MT5_CREDENTIAL_ENCRYPTION_KEY = "test-only";
  const progressUpdates: Array<Record<string, unknown>> = [];
  (prisma.mt5DirectConnection as any).updateMany = async ({ data }: { data: Record<string, unknown> }) => {
    progressUpdates.push(data);
    return { count: 1 };
  };
  (prisma.mt5DirectConnection as any).findUnique = async () => ({
    id: "connection", enabled: true, login: "123", server: "Broker", accountId: "account",
    credentialEncrypted: encryptMt5Credential("test"), cursorAt: new Date("2026-01-01"),
  });
  (prisma.trade as any).findMany = async ({ where }: any) => {
    assert.equal(where.accountId, "account");
    assert.equal(where.status, "OPEN");
    return [{ mt5Ticket: "42" }];
  };
  let committed = false;
  (prisma as any).$transaction = async () => { committed = true; };
  globalThis.fetch = async (_url, input) => {
    assert.deepEqual(JSON.parse(String(input?.body)).positionIds, ["42"]);
    const attempt = progressUpdates.find(update => update.lastAttemptAt);
    assert.ok(attempt);
    assert.equal("status" in attempt, false);
    assert.equal("lastError" in attempt, false);
    return Response.json({ ok: true, terminal: { connected: true }, account: { login: "999", server: "Broker" }, deals: [] });
  };
  await assert.rejects(synchronizeMt5Connection("connection", "worker"), /different broker account/);
  assert.equal(committed, false);
});
