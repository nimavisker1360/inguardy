import { setTimeout as delay } from "node:timers/promises";
import prisma from "@/lib/prisma";
import { concurrency, processNextVideo } from "@/server/academy/video-worker";
import { processValidation } from "@/server/academy/publication";

let stopping = false;
process.once("SIGINT", () => {
  stopping = true;
});
process.once("SIGTERM", () => {
  stopping = true;
});
async function loop(task: () => Promise<boolean>, slot = 0) {
  while (!stopping) {
    if (slot >= concurrency() || !(await task())) await delay(3000);
  }
}
async function run() {
  if (process.argv.includes("--once")) {
    if (!(await processNextVideo())) await processValidation();
    return;
  }
  const slots = concurrency();
  console.info("Academy worker slots", slots);
  await Promise.all([
    loop(() => processValidation()),
    ...Array.from({ length: slots }, (_, i) => loop(processNextVideo, i)),
  ]);
}
run()
  .catch((e) => {
    stopping = true;
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
