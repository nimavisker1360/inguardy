import type { Prisma } from "@prisma/client";
import type { Blueprint } from "./blueprint";
import type { playbookStrategyInclude } from "./api";
type DB = Prisma.TransactionClient;
type Book = Prisma.PlaybookStrategyGetPayload<{ include: typeof playbookStrategyInclude }>;
const json = (data: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(data));
export function snapshot(s: Book) {
  const {
    name,
    description,
    marketType,
    symbols,
    timeframes,
    direction,
    riskPerTrade,
    minRiskReward,
    maxTradesPerDay,
    maxDailyRisk,
    maxOpenPositions,
    tradingStyle,
    sessionFilter,
    newsFilter,
    htfBias,
    entryRules,
    exitRules,
    riskRules,
    setupRules,
    managementRules,
    psychologyRules,
  } = s;
  return {
    checklistLinks: s.checklistLinks.map(
      ({ checklistTemplateId, stage, isDefault, sortOrder, checklistTemplate: t }) => ({
        checklistTemplateId,
        stage,
        isDefault,
        sortOrder,
        title: t.title,
        version: t.version,
        items: t.items,
      }),
    ),
    name,
    description,
    marketType,
    symbols,
    timeframes,
    direction,
    riskPerTrade,
    minRiskReward,
    maxTradesPerDay,
    maxDailyRisk,
    maxOpenPositions,
    tradingStyle,
    sessionFilter,
    newsFilter,
    htfBias,
    entryRules,
    exitRules,
    riskRules,
    setupRules,
    managementRules,
    psychologyRules,
    rules: s.rules.map(({ title, section, description, isRequired }) => ({
      section,
      title,
      description,
      isRequired,
    })),
    confirmations: s.checklistItems.map(({ title, isRequired }) => ({ title, isRequired })),
  };
}
export async function preserve(db: DB, b: Book, blueprint?: Blueprint, origin?: string) {
  return db.playbookEdition.upsert({
    where: { strategyId_version: { strategyId: b.id, version: b.version } },
    create: {
      strategyId: b.id,
      userId: b.userId,
      version: b.version,
      snapshot: json(snapshot(b)),
      blueprint: blueprint ? json(blueprint) : undefined,
      origin,
    },
    update: {},
  });
}
