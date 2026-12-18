import { loadEnvConfig } from "@next/env";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "@/lib/prisma";
import { batch } from "@/server/payments/nowpayments/reconciliation";
loadEnvConfig(process.cwd());
let stopped = false;
process.once("SIGINT", () => {
  stopped = true;
});
process.once("SIGTERM", () => {
  stopped = true;
});
async function run() {
  try {
    while (!stopped) {
      try {
        await batch();
      } catch {
        console.error("NOWPayments reconciliation unavailable");
      }
      if (!stopped) await sleep(5000);
    }
  } finally {
    await prisma.$disconnect();
  }
}
void run();
