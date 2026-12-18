import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { requireActiveSubscription, subscriptionAccessResponse } from "@/lib/subscription";
import { offers, marketConfig, rightsPermit } from "@/server/market/policy";
import { MarketDataService } from "@/server/market/history-service";
import { frameRange, day, intraday, selectOffer } from "@/lib/market-history";
import { historicalFrameMs } from "@/lib/historical-csv";
import type { Settings } from "@/lib/ai-backtest/rules";
import { featureValues } from "@/lib/ai-backtest/features";
import { calendarFor } from "@/lib/market-calendar";
export const dynamic = "force-dynamic";
const reply = (v: unknown, status = 200) =>
  NextResponse.json(v, { status, headers: { "Cache-Control": "private, no-store" } });
const schema = z.strictObject({
  version: z.string().length(20),
  frame: z.enum(intraday),
  at: z.iso.datetime(),
  next: z.literal("1").optional(),
});
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    await requireActiveSubscription();
    const c = await marketConfig();
    const items = (await offers(user.id)).filter(
      (o) => o.limits.replay !== false && o.provider !== "twelve" && rightsPermit(c, o.provider, true),
    );
    const query = new URL(req.url).searchParams;
    if (!query.size) return reply({ items });
    const parsed = schema.safeParse(Object.fromEntries(query));
    if (!parsed.success) return reply({ error: "Invalid chart request." }, 400);
    const { version, frame, at, next } = parsed.data;
    const o = items.find((x) => x.version === version && x.frames.includes(frame));
    if (!o) return reply({ error: "Replay unavailable for this plan or instrument." }, 403);
    const available=frameRange(o,frame)
    if(Date.parse(at)<Date.parse(available.first))return reply({error:"Outside the available history."},403)
    const step = historicalFrameMs[frame],
      open = calendarFor({ ...o.profile, timeframe: frame });
    let end = Math.floor(Date.parse(at) / step) * step;
    if (next) {
      const max = end + day * 5;
      while (!open(end) && end < max) end += step;
      end += step;
    }
    const start = Math.max(
      Date.parse(available.first),
      end - Math.min(5, o.limits.days ?? 5) * day,
      end - (o.limits.candles ?? 32000) * step,
    );
    if (start >= end || end > Date.parse(available.last) + day || end > Date.now())
      return reply({ error: "Outside the archive." }, 422);
    const service = await MarketDataService.shared(
      selectOffer({ initialCapital: 10000 } as Settings, o, frame),
      user.id,
    );
    const { bars, missing } = await service.read({ frame, start, end }, async () => {}, true);
    if (missing || bars.length < 5)
      return reply({ error: missing ? "Incomplete history · " + missing + " missing" : "Insufficient history." }, 422);
    const rows = bars.map((b) => ({ ...b, openTime: Date.parse(b.time), closeTime: Date.parse(b.time) + step }));
    const features = [
      "swingHigh",
      "swingLow",
      "FVG",
      "orderBlock",
      "sweep",
      "previousDayHigh",
      "previousDayLow",
      "sessionHigh",
      "sessionLow",
    ] as const;
    const levels = Object.fromEntries(
      features.map((f) => [
        f,
        featureValues(
          rows,
          f,
          f.startsWith("swing") ? 3 : 20,
          { timezone: "Europe/London", session: { start: "08:00", end: "16:00", closeAtEnd: false } },
          o.profile.instrument.tickSize,
        ).at(-1),
      ]),
    );
    return reply({ bars: bars.slice(-240), at: new Date(end).toISOString(), levels });
  } catch (e) {
    return (
      authErrorResponse(e) ?? subscriptionAccessResponse(e) ?? reply({ error: "History unavailable or invalid." }, 422)
    );
  }
}
