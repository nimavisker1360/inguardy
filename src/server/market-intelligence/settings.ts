import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { frames, instruments } from "@/lib/market-intelligence/types";
import { sessionDefinitions } from "@/lib/market-intelligence/analytics";
import { twelveDataLicensed } from "@/server/market/twelve-data-access";

const unique = <T>(items: T[]) => new Set(items).size === items.length;
const hours = z.object({ open: z.number().int().min(0).max(23), close: z.number().int().min(0).max(23) })
  .refine(value => value.open !== value.close, "Opening and closing hours must differ");

export const settingsSchema = z.object({
  enabled: z.boolean(),
  radar: z.boolean(),
  simulation: z.boolean(),
  lmax: z.boolean(),
  lmaxPublic: z.boolean(),
  access: z.enum(["authenticated", "paid", "admin"]),
  radarAccess: z.enum(["authenticated", "paid", "admin"]),
  futurePremium: z.enum(["paid", "admin"]),
  provider: z.enum(["none", "twelve-data"]),
  twelveDataInternal: z.boolean(),
  instruments: z.array(z.enum(instruments)).max(instruments.length).refine(unique),
  timeframes: z.array(z.enum(frames)).max(frames.length).refine(unique),
  updateSeconds: z.number().int().min(15).max(300),
  demoUpdateSeconds: z.number().int().min(1).max(10),
  retentionMinutes: z.number().int().min(1).max(60),
  hours: z.array(hours).length(sessionDefinitions.length),
}).strict();
export type MarketSettings = z.infer<typeof settingsSchema>;

const flag = (name: string, fallback: boolean) => process.env[name] === undefined ? fallback : process.env[name] === "true";

export function marketLicense() {
  const granted = process.env.MARKET_TWELVE_DATA_DISPLAY_AUTHORIZED === "true" && twelveDataLicensed("market-intelligence");
  const twelveDataKey = Boolean(process.env.TWELVE_DATA_API_KEY?.trim());
  return {
    twelveData: granted && twelveDataKey,
    commercial: granted,
    twelveDataKey,
    internalAllowed: flag("MARKET_TWELVE_DATA_INTERNAL_TESTING", false),
    // Mark the feed live only when the contract explicitly guarantees live entitlement.
    live: granted && process.env.MARKET_TWELVE_DATA_LIVE === "true",
    lmaxPublic: process.env.LMAX_DEMO_REDISTRIBUTION_AUTHORIZED === "true" && flag("LMAX_DEMO_PUBLIC_ACCESS", false),
  };
}

export async function getMarketSettings(): Promise<MarketSettings> {
  const defaults: MarketSettings = {
    enabled: true, radar: true, simulation: true, lmax: false, lmaxPublic: false,
    access: "authenticated", radarAccess: "authenticated", futurePremium: "paid",
    provider: "none", twelveDataInternal: marketLicense().internalAllowed, instruments: [], timeframes: [...frames], updateSeconds: 60,
    demoUpdateSeconds: 1, retentionMinutes: 15,
    hours: sessionDefinitions.map(({ open, close }) => ({ open, close })),
  };
  const row = await prisma.marketIntelligenceConfig.findUnique({ where: { id: "market" } });
  const saved = row?.settings as Partial<MarketSettings> | undefined;
  const candidate = { ...defaults, ...saved };
  if (Array.isArray(saved?.hours) && saved.hours.length === sessionDefinitions.length - 1) {
    candidate.hours = [...saved.hours, defaults.hours.at(-1)!];
  }
  const stored = settingsSchema.safeParse(candidate);
  const settings = stored.success ? stored.data : defaults;
  return {
    ...settings,
    enabled: settings.enabled && flag("MARKET_INTELLIGENCE_ENABLED", true),
    radar: settings.radar && flag("LIQUIDITY_RADAR_ENABLED", true),
    simulation: settings.simulation && flag("PUBLIC_SIMULATION_ENABLED", true),
    lmax: (row ? settings.lmax : flag("LMAX_DEMO_ENABLED", false)) && flag("LMAX_DEMO_ENABLED", true),
  };
}

export async function saveMarketSettings(settings: MarketSettings) {
  return prisma.marketIntelligenceConfig.upsert({
    where: { id: "market" }, create: { id: "market", settings }, update: { settings },
  });
}
