import {billedRequest} from "@/server/ai/meter"
import { NextResponse } from "next/server";
import { z } from "zod";
import { claimMarketRadarAnalysis } from "@/lib/market-radar-access";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { subscriptionAccessResponse } from "@/lib/subscription";
import { aiQuotaResponse } from "@/server/ai/daily-quota";
import { OpenAiClientError } from "@/server/ai/openai-client";
import { analyzeMarket } from "@/server/ai/market-radar-service";
import { MarketDataProviderError } from "@/server/market/market-data-service";
import { twelveDataLicensed } from "@/server/market/twelve-data-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  symbol: z.string().trim().min(1).max(48).regex(/^[A-Za-z0-9:._\/!#-]+$/),
  timeframe: z.string().trim().min(1).max(12),
});

function jsonError(error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request){
 return billedRequest(request,()=>runPost(request))
}
async function runPost(request: Request) {
  try {
    const user = await requireUser();
    if (!twelveDataLicensed("ai-market-radar")) {
      return jsonError("Provider analysis is unavailable. Use an authorized historical CSV in AI Market Radar.", 403);
    }

    const body = requestSchema.safeParse(await request.json().catch(() => null));

    if (!body.success) {
      return jsonError("Invalid symbol or timeframe", 400);
    }

    const analysisAccess = await claimMarketRadarAnalysis(user.id, "Market Radar");
    const result = await analyzeMarket({ userId: user.id, ...body.data });

    return NextResponse.json({
      ok: true,
      symbol: result.symbol,
      timeframe: result.timeframe,
      indicators: result.indicators,
      analysis: result.analysis,
      analysisAccess,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const quotaResponse = aiQuotaResponse(error);
    if (quotaResponse) return quotaResponse;

    const authResponse = authErrorResponse(error);

    if (authResponse) {
      return authResponse;
    }

    const accessResponse = subscriptionAccessResponse(error);

    if (accessResponse) {
      return accessResponse;
    }

    if (error instanceof Error && error.message.startsWith("Stale market data.")) return jsonError(error.message, 422);
    if (error instanceof MarketDataProviderError) {
      return jsonError(error.message, error.status);
    }

    if (error instanceof OpenAiClientError) {
      const status = error.status;
      return jsonError(error.message, status);
    }

    if (error instanceof Error && error.message === "Insufficient candle data for analysis") {
      return jsonError("Market data is not available for this symbol yet.", 400);
    }

    if (error instanceof Error && error.message === "Unsupported timeframe") {
      return jsonError("Unsupported timeframe", 400);
    }


    return jsonError("AI analysis failed. Please try again.", 500);
  }
}
