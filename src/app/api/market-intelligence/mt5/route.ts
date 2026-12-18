import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { marketAccess } from "@/server/market-intelligence/access";
import { getMt5RadarFeed } from "@/server/market-intelligence/mt5-market";
import { mt5Symbol } from "@/server/market-intelligence/mt5-market-state";

export const dynamic = "force-dynamic";
const query = z.object({ accountId: z.string().regex(/^[\w-]{1,64}$/), symbol: mt5Symbol.optional() }).strict();
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const params = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success) return json({ error: "Select an MT5 account and an exact Market Watch symbol." }, 400);
    if (!(await marketAccess(user)).ownedFeed) return json({ error: "Liquidity Radar is unavailable for this account." }, 403);
    const feed = await getMt5RadarFeed(user.id, params.data.accountId, params.data.symbol);
    return feed ? json(feed) : json({ error: "The selected MT5 connection is unavailable." }, 404);
  } catch (error) {
    return authErrorResponse(error) ?? json({ error: "The MT5 market-data request could not be completed." }, 503);
  }
}
