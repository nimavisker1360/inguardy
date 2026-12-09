import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/server-auth";
import { apiJson, handleApiError, serializePayment } from "@/lib/payments-api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const billing = new URL(request.url).searchParams.get("pendingAutomatic");
    const pendingAutomatic = billing === "yearly" || billing === "monthly";
    const payments = await prisma.payment.findMany({
      where: pendingAutomatic ? {
        userId: user.id,
        status: "PENDING",
        tronAddressIndex: { not: null },
        quotedDurationDays: billing === "yearly" ? { gte: 360, lte: 366 } : { lt: 360 },
      } : { userId: user.id },
      take: pendingAutomatic ? 1 : undefined,
      include: {
        plan: true,
        subscription: {
          include: {
            plan: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return apiJson({
      success: true,
      payments: payments.map(serializePayment),
    });
  } catch (error) {
    return handleApiError(error, "Failed to load payments");
  }
}
