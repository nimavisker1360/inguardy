import { NextResponse } from "next/server";
import { serializePriceAlertPrices } from "@/lib/price-alerts";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/server-auth";

export async function GET() {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const where = { userId, triggeredAt: { not: null } };
  const [notifications, unreadCount] = await Promise.all([
    prisma.priceAlert.findMany({
      where, orderBy: { triggeredAt: "desc" }, take: 20,
      select: { id: true, symbol: true, targetPrice: true, upperPrice: true, triggeredAt: true, readAt: true },
    }),
    prisma.priceAlert.count({ where: { ...where, readAt: null } }),
  ]);

  return NextResponse.json({ notifications: notifications.map(serializePriceAlertPrices), unreadCount },
    { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (body?.all !== true && typeof body?.id !== "string") {
    return NextResponse.json({ error: "INVALID_NOTIFICATION" }, { status: 400 });
  }

  const { count } = await prisma.priceAlert.updateMany({
    where: { userId, triggeredAt: { not: null }, readAt: null, ...(body.all === true ? {} : { id: body.id }) },
    data: { readAt: new Date() },
  });
  return NextResponse.json({ markedRead: count });
}
