import {canAccessFeature} from "@/server/entitlements"
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { observationNoteLimit, parseJournalLiquidityObservation, type JournalLiquidityObservation } from "@/lib/market-intelligence/liquidity-observation";
import { marketAccess } from "@/server/market-intelligence/access";
import { resolveMt5Observation } from "@/server/market-intelligence/mt5-market";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    if (Number(request.headers.get("content-length")) > 16_384) return NextResponse.json({ success: false }, { status: 413 });
    const body: unknown = await request.json().catch(() => null);
    const now = Date.now();
    if (!body || typeof body !== "object") return NextResponse.json({ success: false }, { status: 400 });
    if(!await canAccessFeature(user.id,"daily"))return NextResponse.json({success:false},{status:403})
    const access = await marketAccess(user);
    const input = body as { id?: unknown; mode?: unknown; note?: unknown; reference?: unknown; journalDate?: unknown };
    let observation: JournalLiquidityObservation | null;
    if (input.mode === "mt5") {
      if (!access.ownedFeed) return NextResponse.json({ success: false }, { status: 403 });
      if (typeof input.id !== "string" || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(input.id) ||
        typeof input.note !== "string" || !input.note.trim() || input.note.length > observationNoteLimit) return NextResponse.json({ success: false }, { status: 400 });
      const context = await resolveMt5Observation(user.id, input.reference, now);
      if (!context) return NextResponse.json({ success: false, code: "OBSERVATION_UNAVAILABLE" }, { status: 409 });
      observation = { id: input.id, note: input.note.trim(), mode: "mt5", scenario: null, frame: "1m", ...context };
    } else {
      observation = parseJournalLiquidityObservation(body, now);
      if (!observation || observation.mode === "mt5") return NextResponse.json({ success: false }, { status: 400 });
      if (!access[observation.mode]) return NextResponse.json({ success: false }, { status: 403 });
    }

    const { journalDate } = input;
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
