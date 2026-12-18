import { loadEnvConfig } from "@next/env";
import { prisma } from "@/lib/prisma";
import {
  configuration,
  PaymentError,
} from "@/server/payments/nowpayments/config";
import { checkMerchant } from "@/server/payments/nowpayments/client";

loadEnvConfig(process.cwd());
async function run() {
  const config = configuration();
  if (
    !config ||
    config.environment !== "production" ||
    !config.fixed ||
    config.callback !== "https://inguardy.com/api/payments/nowpayments/ipn"
  )
    throw new PaymentError("production_config_missing");
  const plan = await prisma.plan.findFirst({
    where: {
      isFree: false,
      isTrial: false,
      isActive: true,
      priceUSDT: { gt: 0 },
      durationDays: { gt: 0 },
    },
    orderBy: { priceUSDT: "asc" },
    select: { priceUSDT: true },
  });
  if (!plan) throw new PaymentError("plan_missing");
  const result = await checkMerchant(config, plan.priceUSDT);
  console.log(JSON.stringify({ merchantCurrency: "usdttrc20", ...result }));
}
run()
  .catch((error: unknown) => {
    console.error(error instanceof PaymentError ? error.code : "check_failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
