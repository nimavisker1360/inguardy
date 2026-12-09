import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { MAX_ACTIVE_PRICE_ALERTS, isPriceAlertSymbol, parsePriceAlertPrice, serializePriceAlertPrices } from "@/lib/price-alerts";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/server-auth";

const alertFields = {
  id: true, symbol: true, targetPrice: true, upperPrice: true, createdAt: true,
  triggeredAt: true, emailEnabled: true, emailSentAt: true,
} satisfies Prisma.PriceAlertSelect;

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET() {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const [active, triggered, user] = await Promise.all([
    prisma.priceAlert.findMany({
      where: { userId, triggeredAt: null }, select: alertFields, orderBy: { createdAt: "desc" },
    }),
    prisma.priceAlert.findMany({
      where: { userId, triggeredAt: { not: null } }, select: alertFields,
      orderBy: { triggeredAt: "desc" }, take: 50,
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { emailVerified: true } }),
  ]);

  return NextResponse.json({
    active: active.map(serializePriceAlertPrices), triggered: triggered.map(serializePriceAlertPrices),
    emailVerified: user?.emailVerified ?? false,
  }, { headers: privateHeaders });
}

export async function POST(request: Request) {
  const userId = await getCurrentUserId();
  if (!userId) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const symbol = typeof body?.symbol === "string" ? body.symbol : "";
  const lower = parsePriceAlertPrice(body?.targetPrice);
  const hasUpper = body?.upperPrice !== undefined && body.upperPrice !== null;
  const upper = hasUpper ? parsePriceAlertPrice(body.upperPrice) : null;
  if (!isPriceAlertSymbol(symbol) || !lower || (hasUpper && !upper)) {
    return NextResponse.json({ error: "INVALID_ALERT" }, { status: 400 });
  }

  const targetPrice = new Prisma.Decimal(lower);
  const upperPrice = upper ? new Prisma.Decimal(upper) : null;
  if (upperPrice?.lte(targetPrice)) {
    return NextResponse.json({ error: "INVALID_RANGE" }, { status: 400 });
  }

  const emailEnabled = body.emailEnabled === true;
  const result = await prisma.$transaction(async tx => {
    // Serialize registrations by owner so concurrent requests respect the active limit.
    const [user] = await tx.$queryRaw<{ emailVerified: boolean }[]>`
      SELECT "emailVerified" FROM "User" WHERE id = ${userId} FOR UPDATE
    `;
    if (!user) return { error: "UNAUTHORIZED", status: 401 } as const;
    if (emailEnabled && !user.emailVerified) return { error: "EMAIL_UNVERIFIED", status: 400 } as const;

    const active = await tx.priceAlert.count({ where: { userId, triggeredAt: null } });
    if (active >= MAX_ACTIVE_PRICE_ALERTS) return { error: "ACTIVE_LIMIT", status: 409 } as const;

    const alert = await tx.priceAlert.create({
      data: { userId, symbol, targetPrice, upperPrice, emailEnabled, createdAt: new Date() }, select: alertFields,
    });
    return { alert } as const;
  });

  if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ alert: serializePriceAlertPrices(result.alert) }, { status: 201, headers: privateHeaders });
}
