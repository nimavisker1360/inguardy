import { createHash } from "node:crypto";
import { z } from "zod";
import { distance, timing } from "@/lib/checklists/discipline";
import { NextResponse } from "next/server";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { prisma } from "@/lib/prisma";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { startRun, summaryFields } from "@/lib/checklists/repository";
import { respond, score, statistics, type Rule } from "@/lib/checklists/run";

export const dynamic = "force-dynamic";
function error(message: string, status = 400) {
  return NextResponse.json({ message }, { status });
}
const conflict = () => error("This check changed. Reload before continuing.", 409);
export async function GET(request: Request) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const params = new URL(request.url).searchParams;
  if (params.get("available") === "1") {
    const checks = await prisma.checklistRun.findMany({
      where: { userId, tradeId: null, outcome: "SAVED", completed: true },
      orderBy: { checkedAt: "desc" },
      select: { ...summaryFields, strategySnapshot: true, checklistSnapshot: true },
    });
    return NextResponse.json({ checks });
  }
  const suggest = params.get("suggest");
  if (suggest) {
    const r = await prisma.checklistRun.findFirst({
      where: { userId, id: suggest, outcome: "SAVED", tradeId: null, completed: true },
    });
    if (!r) return error("Check not found", 404);
    const matches = await prisma.trade.findMany({
      where: {
        userId,
        accountId: r.accountId || undefined,
        direction: r.direction === "SELL" ? "SELL" : "BUY",
        symbol: { equals: r.symbol, mode: "insensitive" },
        status: { not: "CANCELLED" },
        checklistRun: null,
      },
      select: {
        id: true,
        direction: true,
        symbol: true,
        accountId: true,
        openedAt: true,
        timeframe: true,
        source: true,
        playbookId: true,
        account: { select: { name: true } },
        strategyReview: { select: { strategyId: true } },
      },
    });
    const trades = matches
      .flatMap((t) => {
        const score = distance(t, r);
        if (
          score == null ||
          (t.strategyReview?.strategyId && r.playbookId && t.strategyReview.strategyId !== r.playbookId)
        )
          return [];
        return [{ ...t, score, reviewType: timing(r.checkedAt, t.openedAt) }];
      })
      .sort((a, b) => a.score - b.score);
    return NextResponse.json({ trades });
  }
  const id = params.get("id"),
    tradeId = params.get("tradeId");
  if (id || tradeId) {
    const run = await prisma.checklistRun.findFirst({ where: { userId, ...(id ? { id } : { tradeId }) } });
    return run || tradeId ? NextResponse.json({ run }) : error("Check not found", 404);
  }
  const page = Math.max(0, Math.min(1000000, Math.floor(Number(params.get("page")) || 0)));
  const draftView = params.get("tab") === "drafts";
  const [history, drafts, rows] = await Promise.all([
    prisma.checklistRun.findMany({
      where: { userId, outcome: draftView ? "DRAFT" : { not: "DRAFT" } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: summaryFields,
      skip: page * 20,
      take: 21,
    }),
    prisma.checklistRun.findMany({
      where: { userId, outcome: "DRAFT" },
      orderBy: { updatedAt: "desc" },
      select: summaryFields,
      take: 5,
    }),
    prisma.checklistRun.findMany({
      where: { userId, outcome: { not: "DRAFT" } },
      select: { outcome: true, completed: true, criticalFailures: true, completion: true, failures: true },
    }),
  ]);
  return NextResponse.json({
    history: history.slice(0, 20),
    more: history.length > 20,
    drafts,
    stats: statistics(rows),
  });
}

export async function POST(request: Request) {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return unauthorizedResponse();
    await requireFeatureAccess(userId, "checklists");
    const body = await request.json().catch(() => null);
    if (body?.requestId !== undefined && !z.string().uuid().safeParse(body.requestId).success)
      return error("Invalid request ID");
    const requestId = body?.requestId
      ? createHash("sha256")
          .update(JSON.stringify([userId, body]))
          .digest("hex")
      : undefined;
    const run = await prisma.$transaction(async (tx) => {
      if (requestId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${requestId},0))`;
        const existing = await tx.checklistRun.findFirst({ where: { userId, id: requestId } });
        if (existing) return existing;
      }
      return startRun(userId, body, tx, requestId);
    });
    return run
      ? NextResponse.json({ run }, { status: 201 })
      : error("Choose an available checklist or a playbook with rules and complete the trade details.");
  } catch (e) {
    return subscriptionAccessResponse(e) ?? error("Could not start check", 500);
  }
}
export async function PATCH(request: Request) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const body = await request.json().catch(() => null);
  if (
    typeof body?.id !== "string" ||
    !["DRAFT", "SAVED", "SKIPPED"].includes(body.outcome) ||
    typeof body.reason !== "string" ||
    body.reason.length > 2000
  )
    return error("Invalid check");
  const current = await prisma.checklistRun.findFirst({ where: { id: body.id, userId } });
  if (!current) return error("Check not found", 404);
  const linked = !!current.tradeId && current.outcome === "JOURNALED" && !current.completed;
  if (linked) {
    if (body.outcome === "SKIPPED" || current.revision !== body.revision) return conflict();
    const rules = respond(current.rules as Rule[], body.answers);
    if (!rules) return error("Invalid answers");
    const result = score(rules);
    if (body.outcome === "SAVED" && !result.completed) return error("Answer all required rules");
    const checkedAt = body.outcome === "SAVED" ? new Date() : null;
    const run = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Trade" WHERE id=${current.tradeId} AND "userId"=${userId} FOR UPDATE`;
      const trade = await tx.trade.findFirst({
        where: { userId, id: current.tradeId! },
        select: { openedAt: true },
      });
      if (!trade) return null;
      const changed = await tx.checklistRun.updateMany({
        where: { id: current.id, userId, tradeId: current.tradeId, revision: current.revision },
        data: {
          rules,
          ...result,
          completed: !!checkedAt,
          checkedAt,
          entryAt: trade.openedAt,
          reviewType: timing(checkedAt, trade.openedAt),
          reason: body.reason.trim() || null,
          revision: { increment: 1 },
        },
      });
      if (!changed.count) return null;
      return tx.checklistRun.findFirst({ where: { id: current.id, userId } });
    });
    return run ? NextResponse.json({ run }) : conflict();
  }
  if (
    current.revision !== body.revision ||
    current.tradeId ||
    !(current.outcome === "DRAFT" || (current.outcome === "SAVED" && body.outcome === "SKIPPED"))
  )
    return conflict();
  const frozen = current.rules as Rule[];
  const rules = current.outcome === "DRAFT" ? respond(frozen, body.answers) : frozen;
  if (!rules) return error("Invalid answer or N/A is not permitted");
  const result = score(rules);
  if (body.outcome === "SAVED" && !result.completed)
    return error("Answer all required rules or save a draft.");
  const saved = await prisma.checklistRun.updateMany({
    where: { id: current.id, userId, revision: current.revision, tradeId: null },
    data: {
      rules,
      ...result,
      outcome: body.outcome,
      checkedAt: body.outcome === "SAVED" ? new Date() : current.checkedAt,
      reason: body.reason.trim() || null,
      revision: { increment: 1 },
    },
  });
  if (!saved.count) return conflict();
  return NextResponse.json({
    run: await prisma.checklistRun.findFirstOrThrow({ where: { id: current.id, userId } }),
  });
}

export async function DELETE(request: Request) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const body = await request.json().catch(() => null);
  if (
    typeof body?.id !== "string" ||
    !body.id ||
    body.id.length > 128 ||
    !Number.isSafeInteger(body.revision) ||
    body.revision < 0 ||
    body.revision > 2147483647
  )
    return error("Invalid draft");
  const result = await prisma.checklistRun.deleteMany({
    where: { id: body.id, userId, revision: body.revision, outcome: "DRAFT", tradeId: null, checkedAt: null },
  });
  return result.count ? NextResponse.json({ deleted: true }) : conflict();
}
