import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { chartAnalysisSchema } from "@/lib/chart-analysis";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  const trade = await prisma.trade.findFirst({ where: { id, userId }, select: { journalMetadata: { select: { chartAnalysis: true } } } });
  if (!trade) return NextResponse.json({ message: "Trade not found" }, { status: 404 });
  return NextResponse.json({ analysis: trade.journalMetadata?.chartAnalysis ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request, context: Context) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const { id } = await context.params;
  if (Number(request.headers.get("content-length")) > 1_000_000) return NextResponse.json({ message: "Analysis is too large" }, { status: 413 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ message: "Invalid JSON" }, { status: 400 }); }
  if (JSON.stringify(body).length > 1_000_000) return NextResponse.json({ message: "Analysis is too large" }, { status: 413 });
  const parsed = chartAnalysisSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ message: "Invalid chart analysis" }, { status: 400 });
  const trade = await prisma.trade.findFirst({ where: { id, userId }, select: { id: true } });
  if (!trade) return NextResponse.json({ message: "Trade not found" }, { status: 404 });
  await prisma.tradeJournalMetadata.upsert({
    where: { tradeId: id },
    create: { tradeId: id, userId, chartAnalysis: parsed.data },
    update: { chartAnalysis: parsed.data },
  });
  return NextResponse.json({ success: true });
}
