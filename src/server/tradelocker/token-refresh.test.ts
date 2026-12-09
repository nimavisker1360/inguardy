import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@/lib/prisma";
import { getValidTradeLockerAccessToken } from "./sync-service";
import { encryptTradeLockerToken } from "./token-vault";

test("TradeLocker transient token failures release the lease without requiring new credentials", async (t) => {
  const previousKey = process.env.TRADE_CONNECTION_ENCRYPTION_KEY;
  process.env.TRADE_CONNECTION_ENCRYPTION_KEY = "test-key";
  const originals = [prisma.tradeLockerConnection.findUnique, prisma.tradeLockerConnection.findUniqueOrThrow, prisma.tradeLockerConnection.updateMany];
  const originalFetch = global.fetch;
  t.after(() => {
    [prisma.tradeLockerConnection.findUnique, prisma.tradeLockerConnection.findUniqueOrThrow, prisma.tradeLockerConnection.updateMany] = originals as any;
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.TRADE_CONNECTION_ENCRYPTION_KEY; else process.env.TRADE_CONNECTION_ENCRYPTION_KEY = previousKey;
  });
  const connection = { id: "connection", enabled: true, environment: "DEMO", accessTokenExpiresAt: new Date(0), refreshTokenEncrypted: encryptTradeLockerToken("refresh") };
  const updates: any[] = [];
  (prisma.tradeLockerConnection as any).findUnique = async () => connection;
  (prisma.tradeLockerConnection as any).findUniqueOrThrow = async () => connection;
  (prisma.tradeLockerConnection as any).updateMany = async ({ data }: any) => { updates.push(data); return { count: 1 }; };
  global.fetch = async () => new Response("unavailable", { status: 503, headers: { "retry-after": "0" } });
  await assert.rejects(getValidTradeLockerAccessToken("connection"), /UNAVAILABLE/);
  assert.equal(updates.at(-1).status, "ERROR");
  assert.equal(updates.at(-1).tokenRefreshUntil, null);
});
