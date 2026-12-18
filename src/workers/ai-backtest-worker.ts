import {processNextSync} from "@/server/market/sync"
import { setTimeout as delay } from "node:timers/promises";
import { prisma } from "@/lib/prisma";
import { processNextBacktestJob } from "@/server/ai-backtest/jobs";

let stopping = false;
process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

async function main() {
  console.info("AI Backtest worker started.");
  while (!stopping) {
    try {
      if (!await processNextBacktestJob() && !await processNextSync()) await delay(2000);
    } catch (error) {
      console.error("AI Backtest worker could not claim or finish a task.", error instanceof Error ? error.name : "UnknownError");
      await delay(5000);
    }
  }
  await prisma.$disconnect();
}

void main().catch(() => { process.exitCode = 1; });
