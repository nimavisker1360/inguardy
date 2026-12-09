import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { parseJournalLiquidityObservation } from "@/lib/market-intelligence/liquidity-observation";
import { marketAccess } from "@/server/market-intelligence/access";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body: unknown = await request.json().catch(() => null);
    const now = Date.now();
    const observation = parseJournalLiquidityObservation(body, now);
    if (!observation) return NextResponse.json({ success: false }, { status: 400 });

    const access = await marketAccess(user);
    if (!access[observation.mode]) return NextResponse.json({ success: false }, { status: 403 });

    const { journalDate } = body as { journalDate?: string };
    const today = new Date(now).toISOString().slice(0, 10);
    const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
    if (journalDate !== today && journalDate !== yesterday) return NextResponse.json({ success: false }, { status: 400 });
    const date = new Date(`${journalDate}T00:00:00.000Z`);
    const record = JSON.stringify([observation]);
    const identity = JSON.stringify([{ id: observation.id }]);

    // A single statement appends concurrent saves and makes retries with the same ID idempotent.
    await prisma.$executeRaw`
      INSERT INTO "DailyJournal" ("id", "userId", "date", "updatedAt", "liquidityObservations")
      VALUES (${crypto.randomUUID()}, ${user.id}, ${date}, NOW(), ${record}::jsonb)
      ON CONFLICT ("userId", "date") DO UPDATE
      SET "liquidityObservations" = "DailyJournal"."liquidityObservations" || EXCLUDED."liquidityObservations",
          "updatedAt" = NOW()
      WHERE NOT ("DailyJournal"."liquidityObservations" @> ${identity}::jsonb)
    `;

    return NextResponse.json({ success: true, journalDate });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ success: false }, { status: 500 });
  }
}
