import { setTimeout } from "node:timers/promises";
import { loadEnvConfig } from "@next/env";
import { prisma } from "../lib/prisma";
import { dispatchCurrencyPriceAlertEmails, monitorCurrencyPriceAlerts } from "../server/market/price-alert-service";

loadEnvConfig(process.cwd());

const shutdown = new AbortController();
const lastScan = new Map<string, number>();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

async function run(job: () => Promise<unknown>, label: string, interval: number) {
  while (!shutdown.signal.aborted) {
    try { await job(); }
    catch (error) { console.error(`${label} failed`, error); }
    await setTimeout(interval, undefined, { signal: shutdown.signal }).catch(() => undefined);
  }
}

console.info("Currency price alert monitor started");
void Promise.all([
  run(async () => {
    const count = await monitorCurrencyPriceAlerts(lastScan);
    if (count) console.info(`Triggered ${count} currency price alert(s)`);
  }, "Price alert monitoring", 30_000),
  run(dispatchCurrencyPriceAlertEmails, "Price alert email dispatch", 15_000),
]).finally(() => prisma.$disconnect());
