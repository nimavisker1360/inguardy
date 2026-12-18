import { startRun } from "@/lib/checklists/repository";
import { linkTrade, LinkConflict } from "@/lib/checklists/link-trade";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteAllUserTrades } from "@/lib/journal/delete-trades";
import { closeTriggeredPropFirmChallenges } from "@/lib/prop-firms";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import {
  buildManualTradeCreateData,
  buildTradeWhere,
  ensureManualTradingAccount,
  getPagination,
  journalTradeInclude,
  serializeJournalTrade,
} from "@/lib/journal/prisma-trades";
import { attachDefaultChecklistsToTrade } from "@/lib/checklists/trade-checklists";

export const dynamic = "force-dynamic";

function validationResponse(errors: string[]) {
  return NextResponse.json(
    {
      success: false,
      message: "Validation failed",
      errors,
    },
    { status: 400 },
  );
}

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
      return validationResponse(errors);
    }

    const { page, limit, skip, totalPages } = getPagination(searchParams);
    const [total, trades] = await prisma.$transaction([
      prisma.trade.count({ where }),
      prisma.trade.findMany({
        where,
        include: journalTradeInclude,
        orderBy: [{ openedAt: "desc" }, { createdAt: "desc" }],
        skip,
        take: limit,
      }),
    ]);
    const pages = totalPages(total);

    return NextResponse.json({
      success: true,
      trades: trades.map(serializeJournalTrade),
      pagination: {
        page,
        limit,
        total,
        totalPages: pages,
        hasMore: page < pages,
      },
    });
  } catch {
    return NextResponse.json({ success: false, message: "Failed to load journal trades" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const body = (await request.json()) as Record<string, unknown>;
    const journalRequestId =
      typeof body.journalRequestId === "string" &&
      body.journalRequestId.length <= 100 &&
      body.journalRequestId
        ? body.journalRequestId
        : undefined;
    if (journalRequestId) {
      const previous = await prisma.trade.findFirst({
        where: { userId, journalRequestId },
        include: journalTradeInclude,
      });
      if (previous) return NextResponse.json({ success: true, trade: serializeJournalTrade(previous) });
    }
    await requireFeatureAccess(userId, "trades");
    const built = buildManualTradeCreateData({ ...body, userId });

    if (built.errors) {
      return validationResponse(built.errors);
    }

    if (built.data.accountId) {
      const account = await prisma.tradingAccount.findFirst({
        where: { id: built.data.accountId, userId },
        select: { id: true },
      });

      if (!account) {
        return validationResponse(["accountId does not match an existing trading account"]);
      }
    }

    const trade = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      if (journalRequestId) {
        const previous = await tx.trade.findFirst({
          where: { userId, journalRequestId },
          include: journalTradeInclude,
        });
        if (previous) return previous;
      }
      const accountId = built.data.accountId || (await ensureManualTradingAccount(userId, tx));
      const timeframe =
        typeof body.timeframe === "string" ? body.timeframe.trim().slice(0, 80) || null : null;
      let checkId = body.checkId,
        revision = body.checkRevision;
      if (!checkId && body.playbookId) {
        if (typeof body.playbookId !== "string") throw new LinkConflict("Invalid playbook");
        const run = await startRun(
          userId,
          {
            accountId,
            playbookId: body.playbookId,
            playbookVersion: body.playbookVersion,
            symbol: built.data.symbol,
            direction: built.data.direction,
            session: built.data.session || "Other",
            timeframe: timeframe || "N/A",
          },
          tx,
        );
        if (!run) throw new LinkConflict("Playbook changed or unavailable. Reload before saving.");
        checkId = run.id;
        revision = run.revision;
      }
      const createdTrade = await tx.trade.create({
        data: { ...built.data, journalRequestId, timeframe, accountId },
      });
      if (typeof checkId === "string" && checkId)
        await linkTrade(tx, userId, createdTrade.id, checkId, revision, body.decisionReason, true);
      else await attachDefaultChecklistsToTrade(tx, createdTrade.id, userId);
      return tx.trade.findUniqueOrThrow({
        where: { id: createdTrade.id },
        include: journalTradeInclude,
      });
    });

    if (trade.status === "CLOSED") {
      await closeTriggeredPropFirmChallenges(userId, { accountId: trade.accountId });
    }

    return NextResponse.json(
      {
        success: true,
        trade: serializeJournalTrade(trade),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof LinkConflict) return validationResponse([error.message]);
    const accessResponse = subscriptionAccessResponse(error);

    if (accessResponse) {
      return accessResponse;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return validationResponse(["accountId does not match an existing trading account"]);
    }

    return NextResponse.json({ success: false, message: "Failed to create journal trade" }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const result = await deleteAllUserTrades(userId);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to delete all journal trades" },
      { status: 500 },
    );
  }
}
