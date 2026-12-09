import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/server-auth";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const { id } = await params;
  // A cancellation and a trigger compete for the same pending row.
  const { count } = await prisma.priceAlert.deleteMany({ where: { id, userId, triggeredAt: null } });
  return count ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: "NOT_PENDING" }, { status: 404 });
}
