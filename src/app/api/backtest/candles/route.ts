import {historyFloor,dateOf,day} from "@/lib/market-history"
import {marketConfig,planLimits,rightsPermit} from "@/server/market/policy"
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import {
  buildReplayWindow, buildReplayWithChartHistory, LEGACY_REPLAY_SIZE, loadReplayBatches,
  MAX_REPLAY_SIZE, replayChartWindow, replayFetchLimit, replayHistoryLimit,
} from "@/lib/backtest-replay";
import { historicalFrameMs } from "@/lib/historical-csv";
import { replayReference } from "@/lib/replay-reference";
import { twelveDataLicensed } from "@/server/market/twelve-data-access";
import { getActiveReplayAccountIds, getMt5ReplayCandles } from "@/server/mt5-direct/replay-history";
import {
  getHistoricalCandles,
  MarketDataProviderError,
  normalizeMarketSymbol,
  normalizeMarketTimeframe,
  normalizeProviderCandles,
  type Candle,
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
  limit: z.coerce.number().int().min(120).max(MAX_REPLAY_SIZE).default(500),
  historyDays: z.coerce.number().pipe(z.union([z.literal(0), z.literal(7)])).default(7),
  anchorTime: z.string().datetime().optional(),
  accountId: marketQuerySchema.shape.accountId.optional(),
  source: z.enum(["auto", "broker", "provider", "reference"]).optional(),
  referenceDataset: z.literal(replayReference.id).optional(),
  allowLatestReference: z.literal("1").optional(),
});

function errorResponse(message: string, status: number) {
  return NextResponse.json({ ok: false, message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  try {
    const user = await requireUser();

    const config=await marketConfig()
    const limits=await planLimits(user.id,config)
    if(limits.replay===false)return errorResponse("Replay is unavailable on this plan.",403)
    const url = new URL(request.url);
    if (url.searchParams.get("view") === "active-accounts") {
      const [accountIds, historicalAccounts] = await Promise.all([
        getActiveReplayAccountIds(user.id).catch(() => []),
        prisma.tradingAccount.findMany({
          where: { userId: user.id, OR: [{ replayBrokerHistory: { some: {} } }, { replayBrokerCandles: { some: {} } }] },
          select: { id: true, replayBrokerCandles: { take: 1, select: { accountId: true } } },
        }),
      ]);
      return NextResponse.json({
        ok: true,
        accountIds,
        historicalAccountIds: historicalAccounts.map(account => account.id),
        archivedAccountIds: historicalAccounts.filter(account => account.replayBrokerCandles.length).map(account => account.id),
      }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (url.searchParams.get("view") === "live") {
      const query = marketQuerySchema.safeParse(Object.fromEntries(url.searchParams));
      if (!query.success) return errorResponse("Invalid live chart settings.", 400);
      const symbol = normalizeMarketSymbol(query.data.symbol);
      const timeframe = normalizeMarketTimeframe(query.data.timeframe);
      if (!timeframe) return errorResponse("Unsupported timeframe.", 400);
      if(limits.symbols&&!limits.symbols.includes(symbol)||limits.frames&&!limits.frames.includes(timeframe))return errorResponse("Plan restriction.",403)
      const candles = await getMt5ReplayCandles({ userId: user.id, accountId: query.data.accountId, symbol, timeframe, limit: 400, live: true });
      if (!candles?.length) return errorResponse("The selected MT5 account could not provide live candles.", 422);
      return NextResponse.json({ ok: true, symbol, timeframe, source: "broker", candles: normalizeProviderCandles(candles).filter(b=>b.time.slice(0,10)>=historyFloor(dateOf(Date.now()),limits.years)) }, {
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
      referenceDataset: url.searchParams.get("referenceDataset") ?? undefined,
      allowLatestReference: url.searchParams.get("allowLatestReference") ?? undefined,
    });

    if (!parsed.success) {
      return errorResponse("Invalid symbol, timeframe, date, or history size.", 400);
    }
    if (parsed.data.source !== "provider" && !parsed.data.accountId) {
      return errorResponse("Select a trading account to load Market Replay.", 409);
    }
    if (parsed.data.accountId && !await prisma.tradingAccount.findFirst({
      where: { id: parsed.data.accountId, userId: user.id },
      select: { id: true },
    })) {
      return errorResponse("The selected trading account is unavailable.", 404);
    }

    const symbol = normalizeMarketSymbol(parsed.data.symbol);
    const timeframe = normalizeMarketTimeframe(parsed.data.timeframe);

    if (!timeframe) {
      return errorResponse("Unsupported timeframe.", 400);
    }

    if(limits.symbols&&!limits.symbols.includes(symbol)||limits.frames&&!limits.frames.includes(timeframe))return errorResponse("Plan restriction.",403)
    const requestedReplayCandles = parsed.data.limit;
    const extended = requestedReplayCandles > LEGACY_REPLAY_SIZE;
    const end = Date.parse(`${parsed.data.endDate}T23:59:59Z`);
    const anchor = parsed.data.anchorTime ? Date.parse(parsed.data.anchorTime) : null;
    if (anchor !== null && (!Number.isFinite(anchor) || anchor < 0 || anchor > end + 86_400_000)) {
      return errorResponse("Invalid replay chart time.", 400);
    }
    const chartWindow = anchor === null ? null : replayChartWindow(anchor, end, timeframe, parsed.data.historyDays, requestedReplayCandles);
    const useBroker = Boolean(parsed.data.accountId && parsed.data.source !== "provider" && parsed.data.source !== "reference");
    const useReference = parsed.data.source === "auto" || parsed.data.source === "reference";
    const limit = chartWindow?.limit ?? (useBroker || useReference || extended
      ? replayFetchLimit(timeframe, parsed.data.historyDays, requestedReplayCandles)
      : requestedReplayCandles + replayHistoryLimit(timeframe, parsed.data.historyDays));
    const requestedEnd = chartWindow?.end ?? end;
    const { accountId, endDate } = parsed.data;
    const historyKey = accountId && useBroker && !chartWindow && end + 1000 <= Date.now()
      ? { accountId, symbol, timeframe, endDate: new Date(endDate + "T00:00:00.000Z") }
      : null;
    const savedHistory = historyKey ? await prisma.replayBrokerHistory.findFirst({
      where: { ...historyKey, account: { userId: user.id } },
      select: { candles: true },
    }) : null;
    let brokerCandles: Candle[] | null = savedHistory ? (savedHistory.candles as Candle[]) : null;
    if (accountId && useBroker && (!brokerCandles || (extended && brokerCandles.length < limit))) {
      const archiveScope = { accountId, symbol, timeframe, account: { userId: user.id } };
      const cutoff = Math.min(requestedEnd === end ? end + 1000 : requestedEnd, Date.now());
      const archiveEnd = await prisma.replayBrokerCandle.findFirst({
        where: archiveScope,
        orderBy: { time: "desc" },
        select: { time: true },
      });
      const requestedDay = new Date(cutoff - 1).toISOString().slice(0, 10);
      if (archiveEnd && archiveEnd.time.toISOString().slice(0, 10) >= requestedDay) {
        const rows = await prisma.replayBrokerCandle.findMany({
          where: { ...archiveScope, time: { lte: new Date(cutoff - historicalFrameMs[timeframe]) } },
          orderBy: { time: "desc" },
          take: limit,
          select: { time: true, open: true, high: true, low: true, close: true, volume: true },
        });
        if (rows.length >= (chartWindow ? 1 : 40)) {
          const archived = rows.reverse().map(({ time, volume, ...candle }) => ({
            ...candle, time: time.toISOString(), volume: volume ?? undefined,
          }));
          if (!brokerCandles) brokerCandles = archived;
          else {
            const oldest = Date.parse(brokerCandles[0].time);
            brokerCandles = [...archived.filter(row => Date.parse(row.time) < oldest), ...brokerCandles];
          }
        }
      }
    }
    if (accountId && useBroker && parsed.data.source !== "auto" &&
        (!brokerCandles || (extended && brokerCandles.length < limit))) {
      const target = historyKey ? Math.max(limit, replayFetchLimit(timeframe, 7, LEGACY_REPLAY_SIZE)) : limit;
      const before = brokerCandles?.length ? Date.parse(brokerCandles[0].time) : requestedEnd === end ? end + 1000 : requestedEnd;
      let fetched: Candle[] | null = null;
      try {
        fetched = await loadReplayBatches(new Date(before), target - (brokerCandles?.length ?? 0), async (end, limit) => {
          const batch = await getMt5ReplayCandles({ userId: user.id, accountId, symbol, timeframe, end, limit });
          return batch && normalizeProviderCandles(batch);
        });
      } catch (error) {
        if (!(error instanceof MarketDataProviderError) || (error.status !== 409 && error.status !== 503)) throw error;
        if (!brokerCandles && !historyKey) throw error;
        if (!brokerCandles) return errorResponse("There are no saved candles for this symbol, timeframe, and ending date. Choose a previously loaded range or import a historical candle file.", error.status);
      }
      if (fetched?.length) {
        brokerCandles = [...fetched, ...(brokerCandles ?? [])];
        if (historyKey && savedHistory) {
          // Only prepend older rows, and never replace a concurrently enlarged snapshot.
          await prisma.replayBrokerHistory.updateMany({
            where: { ...historyKey, candles: { equals: savedHistory.candles as Candle[] } },
            data: { candles: brokerCandles },
          });
        } else if (historyKey && brokerCandles.length >= 40) {
          const history = await prisma.replayBrokerHistory.upsert({
            where: { accountId_symbol_timeframe_endDate: historyKey },
            create: { ...historyKey, candles: brokerCandles },
            update: {},
            select: { candles: true },
          }).catch(() => null);
          if (history && (history.candles as Candle[]).length >= brokerCandles.length) brokerCandles = history.candles as Candle[];
        }
      }
    }
    let referenceCandles: Candle[] | null = null;
    let effectiveEndDate = endDate;
    if (!brokerCandles && useReference && symbol === replayReference.symbol) {
      if(!rightsPermit(config,"reference",true))return errorResponse("Reference chart unavailable.",403)
      if (endDate > replayReference.lastDate) {
        if (!chartWindow && parsed.data.allowLatestReference) effectiveEndDate = replayReference.lastDate;
        else return errorResponse(`The XAUUSD reference archive ends on ${replayReference.lastDate}. Choose that date or an earlier date.`, 422);
      }
      const cutoff = chartWindow
        ? (requestedEnd === end ? end + 1000 : requestedEnd)
        : Date.parse(effectiveEndDate + "T23:59:59.000Z") + 1000;
      const rows = await prisma.replayReferenceCandle.findMany({
        where: {
          dataset: parsed.data.referenceDataset ?? replayReference.id,
          symbol,
          timeframe,
          time: { lte: new Date(cutoff - historicalFrameMs[timeframe]) },
        },
        orderBy: { time: "desc" },
        take: limit,
        select: { time: true, open: true, high: true, low: true, close: true, volume: true },
      });
      referenceCandles = rows.reverse().map(({ time, volume, ...candle }) => ({
        ...candle, time: time.toISOString(), volume: volume ?? undefined,
      }));
    }
    if (!brokerCandles && !referenceCandles && (
      parsed.data.source === "broker" || useReference || !rightsPermit(config,"twelve",true) || !twelveDataLicensed("backtesting")
    )) {
      return errorResponse("No archived candles are available for this symbol and date. Select XAUUSD for reference history, or import an OHLC file.", 403);
    }
    const source = brokerCandles ? "broker" : referenceCandles ? "reference" : "provider";
    const attribution = source === "reference" ? { referenceDataset: replayReference.id } : {};
    const floor=historyFloor(source==="reference"?replayReference.lastDate:dateOf(Date.now()-day),limits.years)
    if(effectiveEndDate<floor|| (anchor!==null && anchor<Date.parse(floor)))return errorResponse("Outside your historical range.",403)
    const availableCandles = normalizeProviderCandles(
      brokerCandles?.slice(-limit) ?? referenceCandles ?? await getHistoricalCandles({
        symbol,
        timeframe,
        endDate: chartWindow ? new Date(chartWindow.end).toISOString().slice(0, 19) : `${parsed.data.endDate}T23:59:59`,
        limit,
      })
    ).filter(bar=>bar.time.slice(0,10)>=floor);

    if (chartWindow) {
      if (!availableCandles.length) return errorResponse("No historical candles are available for this timeframe.", 422);
      return NextResponse.json(
        { ok: true, symbol, timeframe, source, ...attribution, candles: availableCandles, refreshAfter: chartWindow.refreshAfter },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    if (availableCandles.length < 40) {
      return errorResponse("Not enough historical candles are available for this replay.", 422);
    }

    const { candles, replayStartIndex, chartHistory } = source !== "provider" || extended
      ? buildReplayWithChartHistory(availableCandles, timeframe, requestedReplayCandles, parsed.data.historyDays, source === "reference")
      : { ...buildReplayWindow(availableCandles, requestedReplayCandles, parsed.data.historyDays), chartHistory: [] };

    return NextResponse.json(
      {
        ok: true,
        symbol,
        timeframe,
        source,
        ...attribution,
        endDate: effectiveEndDate,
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


