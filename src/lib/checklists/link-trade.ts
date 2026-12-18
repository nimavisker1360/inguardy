import type { Prisma } from "@prisma/client";
import { distance, timing, type FrozenTemplate } from "./discipline";
export class LinkConflict extends Error {}
export async function linkTrade(
  tx: Prisma.TransactionClient,
  userId: string,
  tradeId: string,
  checkId: string,
  revision: unknown,
  reason: unknown,
  manual = false,
) {
  await tx.$queryRaw`SELECT id FROM "Trade" WHERE id=${tradeId} AND "userId"=${userId} FOR UPDATE`;
  const trade = await tx.trade.findFirst({
    where: { id: tradeId, userId },
    include: { checklistRun: { select: { id: true } }, strategyReview: { select: { strategyId: true } } },
  });
  const run = await tx.checklistRun.findFirst({ where: { id: checkId, userId } });
  if (!trade || !run) throw new LinkConflict("Check or trade unavailable");
  if (run.tradeId === tradeId) return;
  if (
    trade.status === "CANCELLED" ||
    trade.checklistRun ||
    run.tradeId ||
    run.revision !== revision ||
    !(run.outcome === "SAVED" || (manual && run.outcome === "DRAFT")) ||
    distance(trade, run) === null ||
    (trade.strategyReview?.strategyId && run.playbookId && trade.strategyReview.strategyId !== run.playbookId)
  )
    throw new LinkConflict("Check already used, changed or does not match this trade");
  const result = await tx.checklistRun.updateMany({
    where: { id: run.id, userId, revision: run.revision, tradeId: null },
    data: {
      tradeId,
      outcome: "JOURNALED",
      completed: run.outcome === "SAVED" && run.completed,
      entryAt: trade.openedAt,
      reviewType: timing(run.checkedAt, trade.openedAt),
      reason: typeof reason === "string" ? reason.trim().slice(0, 2000) || null : run.reason,
      revision: { increment: 1 },
    },
  });
  if (!result.count) throw new LinkConflict("Check changed or already linked");
  const book = run.playbookId
    ? await tx.playbookStrategy.findFirst({ where: { id: run.playbookId, userId }, select: { id: true } })
    : null;
  await tx.trade.update({
    where: { id: tradeId, userId },
    data: {
      playbookId: book?.id,
      timeframe: trade.timeframe || run.timeframe,
      checklistCompletedAt: run.completed ? run.checkedAt : undefined,
    },
  });
  // During/after answers are separate observations. Use the edition frozen at decision time.
  for (const t of (run.checklistSnapshot ?? []) as FrozenTemplate[]) {
    if (t.stage === "BEFORE" || !t.items.length) continue;
    const attached = await tx.tradeChecklist.findFirst({ where: { tradeId, checklistTemplateId: t.id } });
    if (attached) {
      if (attached.fromDefault)
        await tx.tradeChecklist.update({
          where: { id: attached.id },
          data: { stage: t.stage, fromDefault: false },
        });
      continue;
    }
    await tx.tradeChecklist.create({
      data: {
        tradeId,
        checklistTemplateId: t.id,
        templateVersion: t.version,
        stage: t.stage,
        titleSnapshot: t.title,
        categorySnapshot: t.category,
        totalCount: t.items.length,
        requiredTotalCount: t.items.filter((i) => i.isRequired).length,
        answers: {
          create: t.items.map((i) => ({
            checklistItemId: i.id,
            titleSnapshot: i.title,
            sectionSnapshot: i.section,
            descriptionSnapshot: i.description,
            isRequiredSnapshot: i.isRequired,
            isCriticalSnapshot: i.isCritical,
            expectedAnswerSnapshot: i.expectedAnswer,
            sortOrder: i.sortOrder,
          })),
        },
      },
    });
  }
}
