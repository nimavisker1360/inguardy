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
  const session = await prisma.backtestSession.findFirst({ where: { id, userId }, select: { chartAnalysis: true } });
  if (!session) return NextResponse.json({ message: "Replay session not found" }, { status: 404 });
  return NextResponse.json({ analysis: session.chartAnalysis }, { headers: { "Cache-Control": "private, no-store" } });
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
  const result = await prisma.backtestSession.updateMany({ where: { id, userId }, data: { chartAnalysis: parsed.data } });
  if (!result.count) return NextResponse.json({ message: "Replay session not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}
