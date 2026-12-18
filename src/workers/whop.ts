import { reconcile, refreshPayments } from "@/server/payments/whop/events";
import { syncCatalog } from "@/server/payments/whop/catalog";
import { reminders, deliver } from "@/server/payments/whop/notices";
import prisma from "@/lib/prisma";
async function main() {
  if (process.argv.includes("--sync")) {
    const n = await syncCatalog();
    console.log("Verified offers", n);
    if (n !== 8) process.exitCode = 1;
    return;
  }
  await reconcile();
  await reminders();
  if (process.env.WHOP_MAIL_ENABLED === "true") await deliver();
  await refreshPayments();
}
main()
  .catch(() => {
    console.error("Whop reconciliation failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
