import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "@/lib/prisma";
import { getValidCtraderAccessToken, synchronizeCtraderConnection } from "./sync-service";
import { encryptCtraderToken } from "./token-vault";

test("connections sharing a cTrader grant refresh it once and use the rotated token", async (t) => {
  const env = { CTRADER_TOKEN_ENCRYPTION_KEY: "test-key", CTRADER_CLIENT_ID: "test-id", CTRADER_CLIENT_SECRET: "test-secret", CTRADER_REDIRECT_URI: "https://example.test/callback" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const originalTransaction = prisma.$transaction;
  const originalFind = prisma.ctraderOAuthGrant.findUnique;
  const originalFetch = global.fetch;
  t.after(() => {
    prisma.$transaction = originalTransaction; prisma.ctraderOAuthGrant.findUnique = originalFind; global.fetch = originalFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  let grant = { id: "grant", accessTokenExpiresAt: new Date(0), accessTokenEncrypted: encryptCtraderToken("expired"), refreshTokenEncrypted: encryptCtraderToken("refresh") };
  let refreshes = 0;
  let lockReads = 0;
  (prisma.ctraderOAuthGrant as any).findUnique = async () => ({ ...grant });
  let tail = Promise.resolve();
  (prisma as any).$transaction = (run: any) => {
    const result = tail.then(() => run({
      $queryRaw: async (sql: TemplateStringsArray) => { assert.match(sql.join(""), /FOR UPDATE/); lockReads++; return []; },
      ctraderOAuthGrant: {
        findUniqueOrThrow: async () => ({ ...grant }),
        update: async ({ data }: any) => { grant = { ...grant, ...data }; return grant; },
      },
    }));
    tail = result.then(() => undefined); return result;
  };
  global.fetch = async () => {
    refreshes++;
    return new Response(JSON.stringify({ accessToken: "fresh", refreshToken: "rotated", expiresIn: 3600 }));
  };
  assert.deepEqual(await Promise.all([getValidCtraderAccessToken("grant"), getValidCtraderAccessToken("grant")]), ["fresh", "fresh"]);
  assert.equal(refreshes, 1);
  assert.equal(lockReads, 2);
});

test("cTrader authentication failures update sync diagnostics without advancing history", async (t) => {
  const originals = [prisma.ctraderDirectConnection.findUnique, prisma.ctraderDirectConnection.update, prisma.ctraderOAuthGrant.findUnique];
  t.after(() => {
    [prisma.ctraderDirectConnection.findUnique, prisma.ctraderDirectConnection.update, prisma.ctraderOAuthGrant.findUnique] = originals as any;
  });
  const updates: any[] = [];
  (prisma.ctraderDirectConnection as any).findUnique = async () => ({ id: "connection", enabled: true, grantId: "missing", historyStartAt: new Date("2026-01-01"), cursorAt: null });
  (prisma.ctraderDirectConnection as any).update = async ({ data }: any) => { updates.push(data); return data; };
  (prisma.ctraderOAuthGrant as any).findUnique = async () => null;
  await assert.rejects(synchronizeCtraderConnection("connection"), /grant is unavailable/);
  assert.equal(updates.at(-1).status, "ERROR");
  assert.equal(updates.some(data => data.cursorAt !== undefined), false);
});
