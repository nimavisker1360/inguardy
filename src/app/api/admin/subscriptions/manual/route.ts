import { whopEnabled } from "@/lib/billing";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/server-auth";
import {
  addDays,
  apiError,
  apiJson,
  handleApiError,
  serializeSubscription,
} from "@/lib/payments-api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = (await request.json()) as Record<string, unknown>;
    const subscriptionId =
      typeof body.subscriptionId === "string" ? body.subscriptionId.trim() : "";
    let userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const planId = typeof body.planId === "string" ? body.planId.trim() : "";
    const durationDays =
      body.durationDays === undefined || body.durationDays === null
        ? null
        : Number(body.durationDays);
    const note =
      typeof body.note === "string" && body.note.trim()
        ? body.note.trim()
        : null;

    if ((!userId && !subscriptionId) || !planId) {
      return apiError("userId or subscriptionId and planId are required", 400);
    }

    if (
      durationDays !== null &&
      (!Number.isInteger(durationDays) || durationDays <= 0)
    ) {
      return apiError("durationDays must be a positive integer", 400);
    }

    const db = prisma as any;
    const targetSubscription = subscriptionId
      ? await db.subscription.findUnique({
          where: { id: subscriptionId },
          select: {
            id: true,
            userId: true,
            status: true,
            startedAt: true,
            expiresAt: true,
          },
        })
      : null;

    if (subscriptionId && !targetSubscription) {
      return apiError("Subscription not found", 404);
    }

    userId = targetSubscription?.userId || userId;

    const [user, plan] = await Promise.all([
      db.user.findUnique({ where: { id: userId }, select: { id: true } }),
      db.plan.findFirst({ where: { id: planId, isActive: true } }),
    ]);

    if (!user) {
      return apiError("User not found", 404);
    }

    if (!plan) {
      return apiError("Plan not found", 404);
    }

    if (
      whopEnabled() &&
      (!plan.tier ||
        (await prisma.subscription.count({
          where: {
            userId,
            checkoutOrder: { is: { winner: { is: { provider: "whop" } } } },
            status: "ACTIVE",
            expiresAt: { gt: new Date() },
          },
        })))
    )
      return apiError("Cannot replace purchased periods", 409);
    if (plan.isFree || plan.isTrial) {
      return apiError("Manual extensions must use an active paid plan", 400);
    }

    const effectiveDurationDays = durationDays ?? Number(plan.durationDays);

    if (
      !Number.isInteger(effectiveDurationDays) ||
      effectiveDurationDays <= 0
    ) {
      return apiError("durationDays is required for this plan", 400);
    }

    const now = new Date();
    const subscription = await prisma.$transaction(async (tx) => {
      // Always append. Replacing a historical row would detach it from its purchase.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const last = await tx.subscription.findFirst({
        where: {
          userId,
          status: { in: ["ACTIVE", "MANUAL", "TRIAL"] },
          expiresAt: { gt: now },
        },
        orderBy: { expiresAt: "desc" },
      });
      if (note)
        await tx.adminNote.create({
          data: { userId, adminId: admin.id, note },
        });
      const startedAt = last?.expiresAt ?? now;
      return tx.subscription.create({
        data: {
          userId,
          planId,
          status: "MANUAL",
          startedAt,
          expiresAt: addDays(startedAt, effectiveDurationDays),
        },
        include: { plan: true, payment: true },
      });
    });

    return apiJson(
      {
        success: true,
        subscription: serializeSubscription(subscription),
      },
      201,
    );
  } catch (error) {
    return handleApiError(error, "Failed to create manual subscription");
  }
}
