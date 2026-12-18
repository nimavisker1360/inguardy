import { checkAction } from "@/server/ai/action-access";
import { SubscriptionAccessError } from "@/lib/subscription";

// The free radar is read-only. Never mark a free analysis as spent before
// the paid zones/scan entitlement has been checked. Only the AI meter debits.
export async function claimMarketRadarAnalysis(
  userId: string,
  feature: "Market Zones" | "Market Radar" = "Market Zones",
) {
  if (!(await checkAction(userId, feature))) {
    throw new SubscriptionAccessError("Market analysis is unavailable.", 403);
  }
  return { aiAnalysisEnabled: true, hasUsedFreeAnalysis: false, canAnalyze: true };
}
