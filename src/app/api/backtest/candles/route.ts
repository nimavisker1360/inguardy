import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { buildReplayWindow, buildReplayWithChartHistory, replayChartWindow, replayFetchLimit, replayHistoryLimit } from "@/lib/backtest-replay";
import { twelveDataLicensed } from "@/server/market/twelve-data-access";
import { getActiveReplayAccountIds, getMt5ReplayCandles } from "@/server/mt5-direct/replay-history";
import {
  getHistoricalCandles,
  MarketDataProviderError,
  normalizeMarketSymbol,
  normalizeMarketTimeframe,
  normalizeProviderCandles,
} from "@/server/market/market-data-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const marketQuerySchema = z.object({
  symbol: z.string().trim().min(1).max(48).regex(/^[A-Za-z0-9:._\/!#-]+$/),
  timeframe: z.string().trim().min(1).max(12),
  accountId: z.string().trim().min(1).max(128),
});

const querySchema = marketQuerySchema.extend({
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((value) => !Number.isNaN(Date.parse(`${value}T23:59:59Z`))),
  limit: z.coerce.number().int().min(120).max(1000).default(500),
  historyDays: z.coerce.number().pipe(z.union([z.literal(0), z.literal(7)])).default(7),
  anchorTime: z.string().datetime().optional(),
  accountId: marketQuerySchema.shape.accountId.optional(),
  source: z.enum(["broker", "provider"]).optional(),
});

function errorResponse(message: string, status: number) {
  return NextResponse.json({ ok: false, message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  try {
    const user = await requireUser();

    const url = new URL(request.url);
    if (url.searchParams.get("view") === "active-accounts") {
      return NextResponse.json({ ok: true, accountIds: await getActiveReplayAccountIds(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (url.searchParams.get("view") === "live") {
      const query = marketQuerySchema.safeParse(Object.fromEntries(url.searchParams));
      if (!query.success) return errorResponse("Invalid live chart settings.", 400);
      const symbol = normalizeMarketSymbol(query.data.symbol);
      const timeframe = normalizeMarketTimeframe(query.data.timeframe);
      if (!timeframe) return errorResponse("Unsupported timeframe.", 400);
      const candles = await getMt5ReplayCandles({ userId: user.id, accountId: query.data.accountId, symbol, timeframe, limit: 400, live: true });
      if (!candles?.length) return errorResponse("The selected MT5 account could not provide live candles.", 422);
      return NextResponse.json({ ok: true, symbol, timeframe, source: "broker", candles: normalizeProviderCandles(candles) }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const parsed = querySchema.safeParse({
      symbol: url.searchParams.get("symbol"),
      timeframe: url.searchParams.get("timeframe"),
      endDate: url.searchParams.get("endDate"),
      limit: url.searchParams.get("limit") || undefined,
      historyDays: url.searchParams.get("historyDays") ?? undefined,
      anchorTime: url.searchParams.get("anchorTime") ?? undefined,
      accountId: url.searchParams.get("accountId") ?? undefined,
      source: url.searchParams.get("source") ?? undefined,
    });

    if (!parsed.success) {
      return errorResponse("Invalid symbol, timeframe, date, or history size.", 400);
    }
    if (parsed.data.source !== "provider" && !parsed.data.accountId) {
      return errorResponse("Open MetaTrader 5 manually and select the active account to load Market Replay.", 409);
    }

    const symbol = normalizeMarketSymbol(parsed.data.symbol);
    const timeframe = normalizeMarketTimeframe(parsed.data.timeframe);

    if (!timeframe) {
      return errorResponse("Unsupported timeframe.", 400);
    }

    const requestedReplayCandles = parsed.data.limit;
    const end = Date.parse(`${parsed.data.endDate}T23:59:59Z`);
    const anchor = parsed.data.anchorTime ? Date.parse(parsed.data.anchorTime) : null;
    if (anchor !== null && (!Number.isFinite(anchor) || anchor < 0 || anchor > end + 86_400_000)) {
      return errorResponse("Invalid replay chart time.", 400);
    }
    const chartWindow = anchor === null ? null : replayChartWindow(anchor, end, timeframe, parsed.data.historyDays, requestedReplayCandles);
    const useBroker = Boolean(parsed.data.accountId && parsed.data.source !== "provider");
    const limit = chartWindow?.limit ?? (useBroker
      ? replayFetchLimit(timeframe, parsed.data.historyDays, requestedReplayCandles)
      : requestedReplayCandles + replayHistoryLimit(timeframe, parsed.data.historyDays));
    const requestedEnd = chartWindow?.end ?? end;
    const brokerCandles = parsed.data.accountId && parsed.data.source !== "provider"
      ? await getMt5ReplayCandles({
        userId: user.id,
        accountId: parsed.data.accountId,
        symbol,
        timeframe,
        end: new Date(requestedEnd === end ? end + 1000 : requestedEnd),
        limit,
      })
      : null;
    if (!brokerCandles && (parsed.data.source === "broker" || !twelveDataLicensed("backtesting"))) {
      return errorResponse("Historical candles are unavailable for this account. Select a connected MT5 account or use an authorized OHLC file.", 403);
    }
    const source = brokerCandles ? "broker" : "provider";
    const availableCandles = normalizeProviderCandles(
      brokerCandles ?? await getHistoricalCandles({
        symbol,
        timeframe,
        endDate: chartWindow ? new Date(chartWindow.end).toISOString().slice(0, 19) : `${parsed.data.endDate}T23:59:59`,
        limit,
      })
    );

    if (chartWindow) {
      if (!availableCandles.length) return errorResponse("No historical candles are available for this timeframe.", 422);
      return NextResponse.json(
        { ok: true, symbol, timeframe, source, candles: availableCandles, refreshAfter: chartWindow.refreshAfter },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    if (availableCandles.length < 40) {
      return errorResponse("Not enough historical candles are available for this replay.", 422);
    }

    const { candles, replayStartIndex, chartHistory } = source === "broker"
      ? buildReplayWithChartHistory(availableCandles, timeframe, requestedReplayCandles, parsed.data.historyDays)
      : { ...buildReplayWindow(availableCandles, requestedReplayCandles, parsed.data.historyDays), chartHistory: [] };

    return NextResponse.json(
      {
        ok: true,
        symbol,
        timeframe,
        source,
        endDate: parsed.data.endDate,
        candles,
        chartHistory,
        replayStartIndex,
        replayCandleCount: candles.length - replayStartIndex,
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);

    if (authResponse) {
      return authResponse;
    }

    if (error instanceof MarketDataProviderError) {
      return errorResponse(error.message, error.status);
    }

    return errorResponse("Failed to load historical market data.", 500);
  }
}
