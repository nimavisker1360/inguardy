import {runBalance} from "@/server/ai-backtest/allowance"
import { jobScope } from "@/server/ai-backtest/job-scope";
import {planLimits} from "@/server/market/policy"
import prisma from "@/lib/prisma";
import {
  claimAiRequest,
  readAiAllowance,
  type AiRequestOwner,
} from "@/server/ai/daily-quota";
import { toolMap, allowed, type Key } from "@/lib/entitlements";
import { getUserEntitlements, jobLimits } from "./index";
// Existing ledgers own reservations. Never increment a second counter in the access check.
export const consumeUsage = (owner: AiRequestOwner) => claimAiRequest(owner);
export async function getRemainingUsage(userId: string, feature: Key) {
  const { rights } = await getUserEntitlements(userId);
  if (!allowed(rights, feature)) return 0;
  if (feature === "runs" || feature === "drafts" || feature === "parallel") {
    const limits = await jobLimits(userId);
    if(feature==="runs")return (await runBalance(prisma,userId,Math.min(limits.runs,(await planLimits(userId)).runs??Infinity))).remaining
    const cap =
      feature === "drafts"
          ? limits.draftsPerMinute
          : limits.concurrent;
    const used = await prisma.aiBacktestJob.count({
      where: {
        ...jobScope(userId),
        ...(feature === "parallel"
          ? { status: { in: ["running", "queued"] } }
          : {
              kind: "compose",
              createdAt: {
                gte: new Date(
                  Date.now() - 60000,
                ),
              },
            }),
      },
    });
    return cap === Number.MAX_SAFE_INTEGER ? null : Math.max(0, cap - used);
  }
  const tool = Object.keys(toolMap).find((n) => toolMap[n] === feature);
  if (!tool) return null;
  const usage = await readAiAllowance(userId);
  const current = usage.features?.[tool] ?? usage;
  return current.isUnlimited ? null : current.remaining;
}
export async function checkUsageLimit(userId: string, feature: Key) {
  return (await getRemainingUsage(userId, feature)) !== 0;
}
