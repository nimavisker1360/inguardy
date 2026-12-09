import { setTimeout } from "node:timers/promises";
import { loadEnvConfig } from "@next/env";
import { prisma } from "../lib/prisma";
import { deriveTronDepositAddress, getTronDepositWallet } from "../server/payments/tron-wallet";
import { quoteTronSweep, readTreasurySnapshot } from "../server/payments/tron-treasury";

loadEnvConfig(process.cwd());

const shutdown = new AbortController();
const minute = 60_000;
let nextBackfillAt = 0;
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

async function syncAddresses() {
  if (Date.now() >= nextBackfillAt) {
    await prisma.$executeRaw`
      INSERT INTO "TronTreasuryAddress" ("address", "derivationIndex", "issuedAt")
      SELECT payment."walletAddress", payment."tronAddressIndex", payment."createdAt"
      FROM "Payment" AS payment
      WHERE payment."tronAddressIndex" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "TronTreasuryAddress" AS treasury WHERE treasury."address" = payment."walletAddress"
      ) LIMIT 1000 ON CONFLICT DO NOTHING
    `;
    nextBackfillAt = Date.now() + 10 * minute;
  }
  const due = await prisma.tronTreasuryAddress.findMany({
    where: { nextCheckAt: { lte: new Date() } }, orderBy: { nextCheckAt: "asc" }, take: 12,
  });
  const wallet = getTronDepositWallet();

  for (const row of due) {
    if (shutdown.signal.aborted) break;
    try {
      const destination = row.destination ?? (wallet && deriveTronDepositAddress(wallet, row.derivationIndex).base58 === row.address
        ? deriveTronDepositAddress(wallet, 0).base58 : null);
      const snapshot = await readTreasurySnapshot(row.address, destination, row.issuedAt);
      const quote = snapshot.balanceUnits > BigInt(0) && destination
        ? await quoteTronSweep(row.address, destination, snapshot.balanceUnits).catch(() => null) : null;
      const checkedAt = new Date();
      const age = +checkedAt - +row.issuedAt;
      const interval = snapshot.balanceUnits > BigInt(0) || age < 2 * 60 * minute ? 2 * minute : age < 3 * 24 * 60 * minute ? 20 * minute : 12 * 60 * minute;
      await prisma.tronTreasuryAddress.update({ where: { address: row.address }, data: {
        ...snapshot, destination, checkedAt, checkFailed: false, estimatedFeeSun: quote?.estimatedFeeSun ?? null,
        nextCheckAt: new Date(+checkedAt + interval),
      } });
    } catch (error) {
      console.error(`TRON treasury address check failed (${row.derivationIndex}):`, error instanceof Error ? error.message : "unknown error");
      await prisma.tronTreasuryAddress.update({ where: { address: row.address }, data: {
        checkFailed: true, nextCheckAt: new Date(Date.now() + (row.checkFailed ? 5 : 1) * minute),
      } });
    }
    await setTimeout(500, undefined, { signal: shutdown.signal }).catch(() => undefined);
  }
}

async function run() {
  console.info("TRON treasury monitor started");
  try {
    while (!shutdown.signal.aborted) {
      await syncAddresses().catch(error => console.error("TRON treasury check failed:", error instanceof Error ? error.message : "unknown error"));
      await setTimeout(15_000, undefined, { signal: shutdown.signal }).catch(() => undefined);
    }
  } finally {
    await prisma.$disconnect();
  }
}

void run();
