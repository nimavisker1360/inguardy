import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { frames, instruments } from "@/lib/market-intelligence/types";
import { marketAccess } from "@/server/market-intelligence/access";
import { providerFor, twelveDataChartFeed, unavailable } from "@/server/market-intelligence/provider";

export const dynamic = "force-dynamic";
const response = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const date = z.string().refine(isDate);
const querySchema = z.object({
  view: z.enum(["overview", "chart", "volatility", "price-density", "sessions"]),
  symbol: z.enum(instruments).optional(),
  frame: z.enum(frames).optional(),
  start: date.optional(),
  end: date.optional(),
});

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { settings, market } = await marketAccess(user);
    if (!market) return response({ error: "Market Intelligence is unavailable for this account." }, 403);
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return response({ error: "Invalid market request." }, 400);

    const { view, frame = "15m", symbol, start, end } = parsed.data;
    const chartFeed = view === "chart" ? twelveDataChartFeed(settings) : null;
    const provider = view === "chart" ? chartFeed?.provider : providerFor(settings, "market-intelligence");
    const catalog = provider ? chartFeed?.instruments ?? settings.instruments : [];
    const timeframes = provider ? chartFeed?.timeframes ?? settings.timeframes : [];
    const updateSeconds = !provider ? 300 : settings.updateSeconds;
    const base = { catalog, timeframes, updateSeconds, hours: settings.hours, provider: provider?.name ?? null };
    if (view === "overview") {
      const preference = await prisma.marketWatchlist.findUnique({ where: { userId: user.id } });
      const quotes = provider ? await Promise.all(catalog.map(async instrument => ({
        instrument, quote: await provider.quote(instrument),
      }))) : [];
      return response({ ...base, quotes, watchlist: (preference?.instruments ?? catalog.slice(0, 5)).filter(instrument => catalog.some(item => item === instrument)) });
    }

    if (view === "volatility") {
      const series = provider && timeframes.includes(frame)
        ? await Promise.all(catalog.map(async instrument => ({ instrument, series: await provider.series(instrument, frame, 310) }))) : [];
      return response({ ...base, series });
    }
    const instrument = symbol ?? catalog[0];
    const empty = { ...base, source: unavailable(instrument), series: null, quote: null, daily: null };
    if (!provider || !instrument || !catalog.includes(instrument)) return response(empty);

    if (view === "price-density") {
      if (!timeframes.includes("1m")) return response(empty);
      if (!start || !end) return response({ error: "Select a date range of up to three UTC days." }, 400);
      const from = Date.parse(start) / 1000;
      const until = Date.parse(end) / 1000 + 86400;
      if (until <= from || until - from > 3 * 86400 || from > Date.now() / 1000) return response({ error: "Select a date range of up to three UTC days." }, 400);
      const series = await provider.series(instrument, "1m", 4320, from, until);
      return response({ ...empty, series, source: series?.source ?? empty.source });
    }
    if (view === "sessions") {
      if (!timeframes.includes("5m")) return response(empty);
      const series = await provider.series(instrument, "5m", 2500);
      return response({ ...empty, series, source: series?.source ?? empty.source });
    }

    if (!timeframes.includes(frame)) return response(empty);
    const [quote, series, daily, intraday] = await Promise.all([
      provider.quote(instrument), provider.series(instrument, frame, 310),
      timeframes.includes("1D") ? provider.series(instrument, "1D", 3) : null,
      timeframes.includes("5m") ? provider.series(instrument, "5m", 2500) : null,
    ]);
    return response({ ...empty, quote, series, daily, intraday,
      updateSeconds: quote?.source.marketStatus === "closed" || (!quote && !series) ? Math.max(300, updateSeconds) : updateSeconds,
      source: series?.source.freshness === "stale" ? series.source : quote?.source ?? series?.source ?? empty.source });
  } catch (error) {
    return authErrorResponse(error) ?? response({ error: "Market data is temporarily unavailable." }, 503);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser();
    const { settings, market } = await marketAccess(user);
    if (!market) return response({ error: "Market Intelligence is unavailable for this account." }, 403);
    const parsed = z.object({ watchlist: z.array(z.enum(instruments)).max(instruments.length) }).strict().safeParse(await request.json().catch(() => null));
    if (!parsed.success || parsed.data.watchlist.some(item => !settings.instruments.includes(item)) || !providerFor(settings, "market-intelligence")) {
      return response({ error: "Select supported instruments from the market catalog." }, 400);
    }
    const watchlist = [...new Set(parsed.data.watchlist)];
    await prisma.marketWatchlist.upsert({
      where: { userId: user.id }, create: { userId: user.id, instruments: watchlist }, update: { instruments: watchlist },
    });
    return response({ watchlist });
  } catch (error) {
    return authErrorResponse(error) ?? response({ error: "Could not save your watchlist." }, 503);
  }
}
