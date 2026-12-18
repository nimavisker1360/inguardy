import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { linkTrade, LinkConflict } from "@/lib/checklists/link-trade";
import { distance, realizedR, timing } from "@/lib/checklists/discipline";
import { netTradePnl } from "@/lib/prop-firm-rule-sync";
import { summaryFields } from "@/lib/checklists/repository";

type Context = { params: Promise<{ id: string }> };
export async function GET(_req: Request, context: Context) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const trade = await prisma.trade.findFirst({
    where: { id, userId },
    include: {
      account: { select: { currency: true } },
      strategyReview: { include: { ruleReviews: true } },
      checklistRun: true,
      checklists: { include: { answers: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!trade) return NextResponse.json({ message: "Trade not found" }, { status: 404 });
  const run = trade.checklistRun;
  const risk = Number(trade.riskAmount);
  const net = trade.status === "CLOSED" && trade.profitLoss !== null ? netTradePnl(trade) : null;
  const choices =
    run || trade.status === "CANCELLED"
      ? []
      : await prisma.checklistRun.findMany({
          where: {
            userId,
            tradeId: null,
            outcome: "SAVED",
            completed: true,
            direction: trade.direction,
            symbol: { equals: trade.symbol, mode: "insensitive" },
            OR: [{ accountId: trade.accountId }, { accountId: null }],
          },
          select: summaryFields,
        });
  const candidates = choices
    .flatMap((r) => {
      const score = distance(trade, r);
      if (
        score === null ||
        (trade.strategyReview?.strategyId && r.playbookId && trade.strategyReview.strategyId !== r.playbookId)
      )
        return [];
      return [{ ...r, score, reviewType: timing(r.checkedAt, trade.openedAt) }];
    })
    .sort((a, b) => a.score - b.score);
  return NextResponse.json({
    run,
    candidates,
    review: trade.strategyReview,
    net,
    currency: trade.account.currency,
    risk: risk > 0 && Number.isFinite(risk) ? risk : null,
    realized: realizedR(net, risk),
    openedAt: trade.openedAt,
    checklists: trade.checklists.filter(
      (t) => !run || !t.fromDefault || t.answers.some((a) => a.answeredAt || a.checked || a.note),
    ),
  });
}
export async function POST(request: Request, context: Context) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const body = await request.json();
  if (typeof body?.checkId !== "string" || body.confirm !== true)
    return NextResponse.json({ message: "Confirm the selected trade" }, { status: 400 });
  try {
    await prisma.$transaction((tx) => linkTrade(tx, userId, id, body.checkId, body.revision, body.reason));
    return NextResponse.json({ success: true });
  } catch (e) {
    if (e instanceof LinkConflict) return NextResponse.json({ message: e.message }, { status: 409 });
    throw e;
  }
}
