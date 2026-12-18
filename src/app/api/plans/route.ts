import { offers } from "@/server/payments/whop/catalog";
import { whopEnabled } from "@/lib/billing";
import { prisma } from "@/lib/prisma";
import { apiJson, handleApiError, serializePlan } from "@/lib/payments-api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (whopEnabled()) return apiJson({ success: true, plans: await offers() });
    const db = prisma as any;
    const plans = await db.plan.findMany({
      where: {
        tier: null,
        isActive: true,
        isTrial: false,
      },
      orderBy: [{ priceUSDT: "asc" }, { durationDays: "asc" }],
    });

    return apiJson({
      success: true,
      plans: plans.map(serializePlan),
    });
  } catch (error) {
    return handleApiError(error, "Failed to load plans");
  }
}
