import { setTimeout } from "node:timers/promises";
import { loadEnvConfig } from "@next/env";
import { decodeBase58 } from "ethers";
import { prisma } from "../lib/prisma";
import { activatePayment } from "../server/payments/activate-payment";
import { findConfirmedTronPayment } from "../server/payments/tron-verification";

loadEnvConfig(process.cwd());

const shutdown = new AbortController();
const minute = 60_000;
const confirmationGrace = 2 * 60 * minute;

process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

async function reconcilePayments() {
  const due = await prisma.payment.findMany({
    where: { network: "TRC20", status: "PENDING", nextVerificationAt: { lte: new Date() } },
    orderBy: { nextVerificationAt: "asc" },
    take: 20,
  });

  for (const payment of due) {
    if (shutdown.signal.aborted) return;
    if (payment.tronAddressIndex === null || !payment.expiresAt) continue;

    const age = Date.now() - payment.createdAt.getTime();
    const interval = age < 15 * minute ? 30_000 : age < 2 * 60 * minute ? 3 * minute : 10 * minute;
    let retryAt = new Date(Date.now() + interval);
    let expired = false;

    try {
      const hexAddress = decodeBase58(payment.walletAddress).toString(16).slice(0, 42);
      const txid = await findConfirmedTronPayment({
        address: payment.walletAddress,
        hexAddress,
        amount: payment.amount.toFixed(2),
        createdAt: payment.createdAt,
        expiresAt: payment.expiresAt,
      });

      if (txid) {
        const result = await activatePayment(payment.id, txid);
        if (result.kind === "confirmed") console.info(`Confirmed TRC20 payment ${payment.id}`);
        if (result.kind === "confirmed" || result.kind === "alreadyConfirmed") continue;
        throw new Error(`Activation returned ${result.kind}`);
      }
      expired = Date.now() >= payment.expiresAt.getTime() + confirmationGrace;
    } catch (error) {
      retryAt = new Date(Date.now() + Math.max(interval, minute));
      console.error(`TRC20 verification failed for ${payment.id}`, error);
    } finally {
      await setTimeout(350, undefined, { signal: shutdown.signal }).catch(() => undefined);
    }

    await prisma.payment.updateMany({
      where: { id: payment.id, status: "PENDING", nextVerificationAt: payment.nextVerificationAt },
      data: expired ? { status: "EXPIRED", nextVerificationAt: null } : { nextVerificationAt: retryAt },
    });
  }
}

async function run() {
  console.info("TRC20 payment monitor started");
  try {
    while (!shutdown.signal.aborted) {
      try {
        await reconcilePayments();
      } catch (error) {
        console.error("TRC20 payment monitoring failed", error);
      }
      await setTimeout(10_000, undefined, { signal: shutdown.signal }).catch(() => undefined);
    }
  } finally {
    await prisma.$disconnect();
  }
}

void run();
