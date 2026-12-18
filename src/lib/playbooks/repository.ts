import { prisma } from "@/lib/prisma";
import { netTradePnl } from "@/lib/prop-firm-rule-sync";
import { calculateStrategyAnalytics, type StrategyAnalyticsTradeInput } from "./calculateStrategyAnalytics";
import { type normalizePlaybookPayload, playbookStrategyInclude, serializePlaybookStrategy } from "./api";
import type { PlaybookStrategyDto } from "@/types/playbooks";

// Both the HTTP endpoint and server-rendered pages use the same ownership check and wire dates.
export async function readOwnedPlaybook(userId: string, id: string): Promise<PlaybookStrategyDto | null> {
  const book = await prisma.playbookStrategy.findFirst({
    where: { id, userId },
    include: playbookStrategyInclude,
  });
  if (!book) return null;
  return JSON.parse(JSON.stringify(serializePlaybookStrategy(book, (await analyticsFor(userId, [id]))(id))));
}

// Prefer the review when old imports and the direct trade link disagree.
export async function analyticsFor(userId: string, ids: string[]) {
  const groups = new Map<string, StrategyAnalyticsTradeInput[]>(ids.map((id) => [id, []]));
  if (ids.length) {
    const trades = await prisma.trade.findMany({
      where: {
        userId,
        status: { not: "CANCELLED" },
        OR: [{ playbookId: { in: ids } }, { strategyReview: { strategyId: { in: ids } } }],
      },
      select: {
        id: true,
        playbookId: true,
        checklistRun: { select: { reviewType: true, completed: true, compliance: true } },
        symbol: true,
        status: true,
        profitLoss: true,
        commission: true,
        swap: true,
        source: true,
        rr: true,
        openedAt: true,
        closedAt: true,
        createdAt: true,
        account: { select: { currency: true } },
        strategyReview: {
          select: {
            strategyId: true,
            followedPlan: true,
            totalRules: true,
            followedRules: true,
            violatedRules: true,
            compliancePercent: true,
          },
        },
      },
    });
    for (const trade of trades) {
      const id = trade.strategyReview?.strategyId ?? trade.playbookId;
      if (id)
        groups.get(id)?.push({
          ...trade,
          strategyReview: trade.strategyReview?.strategyId === id ? trade.strategyReview : null,
          currency: trade.account.currency,
          profitLoss: trade.profitLoss == null ? null : netTradePnl(trade),
        });
    }
  }
  return (id: string) => calculateStrategyAnalytics(groups.get(id) ?? []);
}

export function strategyData(data: ReturnType<typeof normalizePlaybookPayload>["data"]) {
  const { name, rules, checklistItems, checklistTemplateIds: _ids, checklistLinks, ...fields } = data;
  if (_ids.length !== checklistLinks.length) throw Error("Checklist mismatch");
  if (!name) throw new Error("Missing name");
  return {
    ...fields,
    name,
    rules: {
      create: rules.map(
        ({ title, description, section, isRequired, titleTemplate, descriptionTemplate }, sortOrder) => ({
          title,
          description,
          section,
          isRequired,
          titleTemplate,
          descriptionTemplate,
          sortOrder,
        }),
      ),
    },
    checklistItems: {
      create: checklistItems.map(({ title, description, isRequired }, sortOrder) => ({
        title,
        description,
        isRequired,
        sortOrder,
      })),
    },
    checklistLinks: { create: checklistLinks },
  };
}
