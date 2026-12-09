import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { netTradePnl } from "@/lib/prop-firm-rule-sync";
import {
  buildTradeWhere,
  journalTradeInclude,
  serializeJournalTrade,
} from "@/lib/journal/prisma-trades";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const { searchParams } = new URL(request.url);
    const { where, errors } = buildTradeWhere(searchParams);
    where.userId = userId;

    if (errors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          message: "Validation failed",
          errors,
        },
        { status: 400 }
      );
    }

    const trades = await prisma.trade.findMany({
      where,
      include: journalTradeInclude,
      orderBy: [{ openedAt: "desc" }, { createdAt: "desc" }],
    });
    const closedTrades = trades.filter((trade) => trade.status === "CLOSED");
    const openTrades = trades.filter((trade) => trade.status === "OPEN");
    const closedResults = closedTrades
      .filter((trade) => trade.profitLoss !== null)
      .map((trade) => ({ trade, pnl: netTradePnl(trade) }));
    const wins = closedResults.filter(({ pnl }) => pnl > 0);
    const losses = closedResults.filter(({ pnl }) => pnl < 0);
    const breakEven = closedResults.filter(({ pnl }) => pnl === 0);
    const grossProfit = wins.reduce((total, { pnl }) => total + pnl, 0);
    const grossLoss = losses.reduce((total, { pnl }) => total - pnl, 0);
    const bestTrade = closedResults.reduce<(typeof closedResults)[number] | null>(
      (best, result) => !best || result.pnl > best.pnl ? result : best,
      null
    );
    const worstTrade = closedResults.reduce<(typeof closedResults)[number] | null>(
      (worst, result) => !worst || result.pnl < worst.pnl ? result : worst,
      null
    );
    const closeTime = (trade: (typeof trades)[number]) =>
      (trade.closedAt ?? trade.openedAt ?? trade.createdAt).getTime();
    closedResults.sort((a, b) => closeTime(a.trade) - closeTime(b.trade));
    const pnlCurve = [0];
    const sampleEvery = Math.max(1, Math.ceil(closedResults.length / 60));
    let runningPnl = 0;
    closedResults.forEach(({ pnl }, index) => {
      runningPnl += pnl;
      if ((index + 1) % sampleEvery === 0 || index === closedResults.length - 1) {
        pnlCurve.push(Number(runningPnl.toFixed(2)));
      }
    });

    return NextResponse.json({
      success: true,
      summary: {
        totalTrades: trades.length,
        winningTrades: wins.length,
        losingTrades: losses.length,
        breakEvenTrades: breakEven.length,
        winRate:
          closedResults.length > 0 ? (wins.length / closedResults.length) * 100 : 0,
        totalPnL: pnlCurve[pnlCurve.length - 1],
        pnlCurve,
        averageWin: wins.length > 0 ? grossProfit / wins.length : 0,
        averageLoss: losses.length > 0 ? -grossLoss / losses.length : 0,
        profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
        bestTrade: bestTrade ? serializeJournalTrade(bestTrade.trade) : null,
        worstTrade: worstTrade ? serializeJournalTrade(worstTrade.trade) : null,
        openTrades: openTrades.length,
        closedTrades: closedTrades.length,
      },
    });
  } catch {

    return NextResponse.json(
      { success: false, message: "Failed to load journal summary" },
      { status: 500 }
    );
  }
}
