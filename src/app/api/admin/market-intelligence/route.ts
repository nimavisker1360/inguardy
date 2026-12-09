import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { frames, instruments } from "@/lib/market-intelligence/types";
import { readDemoState } from "@/server/market-intelligence/demo-state";
import { checkInstrument } from "@/server/market-intelligence/provider";
import { providerReport, refreshProviderUsage } from "@/server/market-intelligence/provider-transport";
import { getMarketSettings, marketLicense, saveMarketSettings, settingsSchema } from "@/server/market-intelligence/settings";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET() {
  try {
    await requireAdmin();
    const settings = await getMarketSettings();
    const [price, demo] = await Promise.all([
      providerReport(),
      settings.lmax ? readDemoState(settings.retentionMinutes, settings.demoUpdateSeconds) : null,
    ]);
    return json({
      settings, licenses: marketLicense(),
      health: { price, demo: demo?.status ?? "Disabled", instruments: demo?.instruments ?? [] },
    });
  } catch (error) {
    return authErrorResponse(error) ?? json({ error: "Settings are unavailable." }, 503);
  }
}

const diagnostic = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connection") }).strict(),
  z.object({ action: z.literal("instrument"), symbol: z.enum(instruments), frame: z.enum(frames) }).strict(),
]);

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const parsed = diagnostic.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Select a known diagnostic action, instrument and timeframe." }, 400);
    const key = process.env.TWELVE_DATA_API_KEY?.trim();
    if (!key) return json({ issue: "missing-key" }, 422);
    if (parsed.data.action === "connection") {
      if (!marketLicense().internalAllowed) return json({ issue: "disabled" }, 422);
      const result = await refreshProviderUsage();
      return result.data ? json({ connected: true, usage: result.data }) : json({ issue: result.issue }, 422);
    }
    const settings = await getMarketSettings();
    const license = marketLicense();
    if (!settings.enabled || !(settings.twelveDataInternal && license.internalAllowed) && !license.twelveData) {
      return json({ issue: "disabled" }, 422);
    }
    const result = await checkInstrument(parsed.data.symbol, parsed.data.frame);
    return json({ result });
  } catch (error) {
    return authErrorResponse(error) ?? json({ error: "Provider diagnostics are unavailable." }, 503);
  }
}

export async function PUT(request: Request) {
  try {
    await requireAdmin();
    const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Check the settings, session hours, and update intervals." }, 400);
    const license = marketLicense();
    if (parsed.data.lmaxPublic && !license.lmaxPublic) return json({ error: "Confirm LMAX redistribution rights and enable the server permission first." }, 400);
    if (parsed.data.provider === "twelve-data" && !license.twelveData) return json({ error: "An authorized Twelve Data display entitlement and server credential are required." }, 400);
    await saveMarketSettings(parsed.data);
    return json({ settings: await getMarketSettings() });
  } catch (error) {
    return authErrorResponse(error) ?? json({ error: "Could not save settings." }, 503);
  }
}
