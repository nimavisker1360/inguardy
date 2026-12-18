import { z } from "zod";
import { frames, instrumentSchema, settingsSchema, type Settings } from "./ai-backtest/rules";
import { historicalFrameMs } from "./historical-csv";
import { replayReference } from "./replay-reference";
export const day = 86400000;
export const intraday = ["M1", "M5", "M15", "M30", "H1"] as const;
export const priorities = ["XAUUSD", "EURUSD", "GBPUSD", "BTCUSD"] as const;
export const mappedSymbols = [
  ...priorities,
  "USDJPY",
  "USDCHF",
  "AUDUSD",
  "USDCAD",
  "NZDUSD",
  "EURJPY",
  "GBPJPY",
  "EURGBP",
  "XAGUSD",
  "ETHUSD",
  "SOLUSD",
  "XRPUSD",
  "BNBUSD",
] as const;
export type SymbolId = (typeof mappedSymbols)[number];
export type Frame = Settings["timeframe"];
export type ProviderId = "reference" | "twelve" | "fxArchive";
export const symbols = Object.fromEntries(mappedSymbols.map((k) => [k, k.slice(0, 3) + "/" + k.slice(3)])) as Record<
  SymbolId,
  string
>;
export const referenceId = (symbol: SymbolId) =>
  symbol === "EURUSD" || symbol === "GBPUSD"
    ? "yllvar-4e69488"
    : symbol === "XAUUSD"
      ? replayReference.id
      : "sepaul-" + symbol.toLowerCase() + "-8a133f5";
export const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const iso = (ms: number) => new Date(ms).toISOString();
export const rightsSchema = z.strictObject({
  commercial: z.boolean(),
  storage: z.boolean(),
  temporary: z.boolean(),
  shared: z.boolean(),
  charts: z.boolean(),
  derived: z.boolean(),
  rawExport: z.boolean(),
  redistribution: z.boolean(),
  attribution: z.boolean(),
  credit: z.string().max(500),
  ttl: z.number().int().min(0).max(31536000),
  retentionDays: z.number().int().min(0).max(3650),
});
export const profileSchema = z.strictObject({
  instrument: instrumentSchema,
  spread: settingsSchema.shape.spread,
  commission: settingsSchema.shape.commission,
  slippage: settingsSchema.shape.slippage,
  swap: settingsSchema.shape.swap,
  priceBasis: settingsSchema.shape.priceBasis,
  market: settingsSchema.shape.market,
  customMarketHours: settingsSchema.shape.customMarketHours,
  extraHours: settingsSchema.shape.extraHours,
  marketClosures: settingsSchema.shape.marketClosures,
});
export const entrySchema = z.strictObject({
  symbol: z.enum(mappedSymbols),
  provider: z.enum(["reference", "twelve", "fxArchive"]),
  frames: z.array(z.enum(intraday)).max(5),
  profile: profileSchema,
  autoMinutes: z.number().int().min(0).max(43200),
});
export type Entry = z.infer<typeof entrySchema>;
export const planSchema = z.strictObject({
  days: z.number().int().positive().optional(),
  candles: z.number().int().positive().optional(),
  runs: z.number().int().nonnegative().optional(),
  concurrent: z.number().int().positive().optional(),
  ai: z.number().int().nonnegative().optional(),
  advanced: z.boolean().optional(),
  replay: z.boolean().optional(),
  symbols: z.array(z.string().max(48)).optional(),
  frames: z.array(z.enum(frames)).optional(),
});
export type Limits = z.infer<typeof planSchema> & {years?:number;standard?:boolean};
export function historyFloor(last:string,years?:number){
 if(!years)return "0001-01-01"
 const end=new Date(Date.parse(last)+day)
 const year=Math.max(1,end.getUTCFullYear()-years),month=end.getUTCMonth()
 end.setUTCFullYear(year,month,Math.min(end.getUTCDate(),new Date(Date.UTC(year,month+1,0)).getUTCDate()))
 return dateOf(+end)
}
export function frameRange(o:Offer,f:Frame){return o.coverage?.[f]??{first:o.first,last:o.last}}
export const configSchema = z
  .strictObject({
    preferred: z.enum(["reference", "twelve", "fxArchive"]),
    reference: rightsSchema,
    fxArchive: rightsSchema,
    twelve: rightsSchema,
    entries: z.array(entrySchema).max(21),
    plans: z.record(z.string().max(100), planSchema),
    minute: z.number().int().positive().optional(),
    daily: z.number().int().positive().optional(),
  })
  .refine(
    (c) =>
      new Set(c.entries.map((x) => x.provider + x.symbol)).size === c.entries.length &&
      c.entries.every((x) =>
        x.provider === "fxArchive"
          ? ["EURUSD", "GBPUSD"].includes(x.symbol) && !x.frames.includes("M1")
          : x.provider !== "reference" || (["XAUUSD", "BTCUSD"].includes(x.symbol) && x.profile.priceBasis === "bid"),
      ),
  );
export type Config = z.infer<typeof configSchema>;
const off = {
  commercial: false,
  storage: false,
  temporary: false,
  shared: false,
  charts: false,
  derived: false,
  rawExport: false,
  redistribution: false,
  attribution: true,
  credit: "Twelve Data · https://twelvedata.com",
  ttl: 0,
  retentionDays: 0,
};
export function defaultEntry(symbol: SymbolId, provider: ProviderId): Entry {
  const gold = symbol === "XAUUSD" || symbol === "XAGUSD",
    btc = ["BTCUSD", "ETHUSD", "XRPUSD", "SOLUSD", "BNBUSD"].includes(symbol),
    ref = provider === "reference",
    yen = symbol.endsWith("JPY");
  const tickSize = gold || yen ? 0.001 : symbol === "XRPUSD" ? 0.00001 : btc ? 0.01 : 0.00001;
  return {
    symbol,
    provider,
    frames: ref ? ["M5", "M15", "M30", "H1", "M1"] : [],
    autoMinutes: 0,
    profile: {
      market: gold ? "other" : btc ? "crypto" : "forex",
      priceBasis: provider === "twelve" ? "mid" : "bid",
      instrument: {
        contractSize: symbol === "XAGUSD" ? 5000 : gold ? 100 : btc ? 1 : 100000,
        tickSize,
        pointSize: tickSize,
        pipSize: gold || yen ? 0.01 : btc ? 1 : 0.0001,
        quoteCurrency: symbol.slice(3),
        volumeMin: 0.01,
        volumeStep: 0.01,
        volumeMax: 100,
      },
      spread: gold ? 20 : btc ? 1000 : 12,
      commission: btc ? 10 : 3.5,
      slippage: btc ? 100 : 1,
      swap: {
        long: gold ? -20 : btc ? -15 : -5,
        short: gold ? -5 : btc ? -15 : -3,
        timezone: "America/New_York",
        rollover: "17:00",
        tripleDay: 3,
      },
      customMarketHours: gold
        ? { days: [0, 1, 2, 3, 4], timezone: "America/New_York", start: "18:00", end: "17:00" }
        : null,
      extraHours: [],
      marketClosures:
        gold && ref
          ? [
              { from: "2026-06-19T17:00:00Z", to: "2026-06-19T21:00:00Z" },
              { from: "2026-07-03T17:00:00Z", to: "2026-07-03T21:00:00Z" },
              { from: "2026-09-07T18:30:00Z", to: "2026-09-07T21:00:00Z" },
            ]
          : [],
    },
  };
}
export const defaults: Config = {
  preferred: "reference",
  plans: {},
  fxArchive: {
    ...off,
    credit:
      "Yllvar · FX historical data (ForexSB / Dukascopy) · UTC subset / resampled · https://huggingface.co/datasets/Yllvar/fx-historical-data/tree/4e694887c7f63d7e2c15a66aeebc4f45450cb381 · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/",
  },
  reference: {
    ...off,
    commercial: true,
    storage: true,
    shared: true,
    charts: true,
    derived: true,
    redistribution: true,
    credit:
      "© 2026 Sepaul Research · UTC subset / resampled · " +
      replayReference.url +
      " · CC BY 4.0 " +
      replayReference.licenseUrl,
  },
  twelve: off,
  entries: [
    defaultEntry("XAUUSD", "reference"),
    defaultEntry("BTCUSD", "reference"),
    defaultEntry("EURUSD", "fxArchive"),
    defaultEntry("GBPUSD", "fxArchive"),
    ...mappedSymbols.map((s) => defaultEntry(s, "twelve")),
  ],
};
export type Offer = Entry & {
  version: string;
  credit: string;
  first: string;
  last: string;
  limits: Limits;
  coverage?: Partial<Record<Frame,{first:string;last:string}>>;
  description: string;
  unavailable?: Partial<Record<Frame, number[]>>;
};
export function ranges(o: Offer, frame: Frame) {
  const {first,last}=frameRange(o,frame)
  const end = Date.parse(last) + day;
  return [7, 30, -3, -6, -12, -24, -60].map((n) => {
    const d = new Date(end);
    if (n > 0) d.setUTCDate(d.getUTCDate() - n);
    else {
      const date = d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() + n);
      d.setUTCDate(Math.min(date, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    }
    const slots = (end - d.getTime()) / historicalFrameMs[frame];
    // Offer a contiguous audited sample separately from arbitrary custom dates.
    const sample =
      frame !== "M1" &&
      n === -3 &&
      o.provider === "reference" &&
      o.symbol === "XAUUSD" &&
      o.last >= "2026-09-12" &&
      first <= "2026-06-09";
    return {
      n,
      startDate: sample ? "2026-06-13" : dateOf(d.getTime()),
      endDate: sample ? "2026-09-12" : o.last,
      allowed:
        !o.unavailable?.[frame]?.includes(n) &&
        d.getTime() >= Date.parse(first) &&
        slots <= Math.min(29000, o.limits.candles ?? Infinity) &&
        (end - d.getTime()) / day <= (o.limits.days ?? Infinity),
    };
  });
}
export function selectOffer(base: Settings, o: Offer, frame: Frame = o.frames.includes("M5") ? "M5" : o.frames[0]) {
  const choices = ranges(o, frame).filter((x) => x.allowed);
  const choice = choices.find((x) => x.n === -3) ?? choices.find((x) => x.n === 30) ?? choices.find((x) => x.n === 7);
  return {
    ...base,
    ...o.profile,
    dataSource: { kind: "inguardy", provider: o.provider, version: o.version },
    symbol: o.symbol,
    timeframe: frame,
    startDate: choice?.startDate ?? o.last,
    endDate: choice?.endDate ?? o.last,
    outOfSample: null,
    quoteToAccountRate: null,
    marginPerLot: null,
    commissionSource: "manual",
    spreadMode: "fixed",
    calendarMode: "estimated",
    accountCurrency: "USD",
  } satisfies Settings;
}
