import {billedRequest} from "@/server/ai/meter"
import { NextResponse } from "next/server";
import { z } from "zod";
import { claimMarketRadarAnalysis } from "@/lib/market-radar-access";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { subscriptionAccessResponse } from "@/lib/subscription";
import { aiQuotaResponse } from "@/server/ai/daily-quota";
import { analyzeMarketZones } from "@/server/ai/market-zones-service";
import { OpenAiClientError } from "@/server/ai/openai-client";
import { MarketDataProviderError, normalizeMarketTimeframe } from "@/server/market/market-data-service";
import { twelveDataLicensed } from "@/server/market/twelve-data-access";
import { historicalCandlesFitFrame, historicalFrameMs } from "@/lib/historical-csv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  symbol: z.string().trim().min(1).max(48).regex(/^[A-Za-z0-9:._\/!#-]+$/),
  timeframe: z.string().trim().min(1).max(12),
  language: z.enum(["fa", "en"]).default("fa"),
  historical: z.object({
    authorized: z.literal(true),
    candles: z.array(z.object({
      time: z.string().datetime(), open: z.number().positive().finite(), high: z.number().positive().finite(),
      low: z.number().positive().finite(), close: z.number().positive().finite(), volume: z.number().nonnegative().finite().optional(),
    }).strict().refine(bar => bar.low <= Math.min(bar.open, bar.close) && bar.high >= Math.max(bar.open, bar.close))).min(40).max(220),
  }).strict().optional(),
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
    const body = requestSchema.safeParse(await request.json().catch(() => null));

    if (!body.success) {
      return jsonError("Invalid analysis settings or historical candles.", 400);
    }

    const { historical, ...settings } = body.data;
    if (!historical && !twelveDataLicensed("ai-market-radar")) return jsonError("Provider analysis is unavailable. Upload an authorized historical OHLC CSV.", 403);
    const frame = normalizeMarketTimeframe(settings.timeframe);
    if (!frame || (historical && (!historicalCandlesFitFrame(historical.candles, frame) ||
      Date.parse(historical.candles.at(-1)!.time) + historicalFrameMs[frame] > Date.now()))) {
      return jsonError("Choose a supported timeframe and upload complete historical candles at that interval.", 400);
    }
    const analysisAccess = await claimMarketRadarAnalysis(user.id);
    const zones = await analyzeMarketZones({ userId: user.id, ...settings, historicalCandles: historical?.candles });

    return NextResponse.json({
      ok: true,
      ...zones,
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

    if (error instanceof MarketDataProviderError) {
      return jsonError(error.message, error.status);
    }

    if (error instanceof OpenAiClientError) {
      const status = error.status;
      return jsonError(error.message, status);
    }

    if (error instanceof Error && error.message === "Insufficient candle data for analysis") {
      return jsonError("داده کافی برای تحلیل وجود ندارد.", 400);
    }

    if (error instanceof Error && error.message === "Unsupported timeframe") {
      return jsonError("Unsupported timeframe", 400);
    }


    return jsonError("AI zones analysis failed. Please try again.", 500);
  }
}

