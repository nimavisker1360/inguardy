import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isAdminUser } from "@/lib/server-auth";
import { getUserPlanLimits, SubscriptionAccessError } from "@/lib/subscription";

export type MarketRadarAccessState = {
  aiAnalysisEnabled: boolean;
  hasUsedFreeAnalysis: boolean;
  canAnalyze: boolean;
};

export async function getMarketRadarAccess(userId: string): Promise<MarketRadarAccessState> {
  const [access, user, usage] = await Promise.all([
    getUserPlanLimits(userId),
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true },
    }),
    prisma.marketRadarAnalysisUsage.findUnique({
      where: { userId },
      select: { id: true },
    }),
  ]);

  const aiAnalysisEnabled = isAdminUser(user) || access.limits.aiAnalysis;
  const hasUsedFreeAnalysis = Boolean(usage);

  return {
    aiAnalysisEnabled,
    hasUsedFreeAnalysis,
    canAnalyze: aiAnalysisEnabled || !hasUsedFreeAnalysis,
  };
}

export async function claimMarketRadarAnalysis(userId: string): Promise<MarketRadarAccessState> {
  const access = await getMarketRadarAccess(userId);

  if (access.aiAnalysisEnabled) {
    return access;
  }

  if (access.hasUsedFreeAnalysis) {
    throw new SubscriptionAccessError(
      "You have used your free AI market analysis. Upgrade to Pro for daily AI access.",
      403
    );
  }

  try {
    await prisma.marketRadarAnalysisUsage.create({
      data: { userId },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new SubscriptionAccessError(
        "You have used your free AI market analysis. Upgrade to Pro for daily AI access.",
        403
      );
    }

    throw error;
  }

  return {
    aiAnalysisEnabled: false,
    hasUsedFreeAnalysis: true,
    canAnalyze: false,
  };
}
