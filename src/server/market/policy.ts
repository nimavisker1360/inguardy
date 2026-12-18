import {getUserEntitlements} from "@/server/entitlements"
import {historyFloor,type Frame} from "@/lib/market-history"
import { archiveRanges } from "./archive-ranges";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getActiveSubscription } from "@/lib/active-subscription";
import {
  configSchema,
  defaults,
  referenceId,
  day,
  dateOf,
  type Offer,
  type Config,
  type Entry,
  type Limits,
  type ProviderId,
} from "@/lib/market-history";
import { historicalFrameMs } from "@/lib/historical-csv";
import type { Settings } from "@/lib/ai-backtest/rules";
import { twelveDataLicensed } from "./twelve-data-access";
import { providerReport, refreshProviderUsage } from "@/server/market-intelligence/provider-transport";
export const configId = "market-history-v1";
export async function marketConfig() {
  const row = await prisma.marketIntelligenceConfig.findUnique({ where: { id: configId } });
  return configSchema.parse(row?.settings ?? defaults);
}
export async function planLimits(userId: string, c?: Config): Promise<Limits> {
  const [sub, cfg] = await Promise.all([getActiveSubscription(userId), c ?? marketConfig()]);
  const {rights}=await getUserEntitlements(userId,sub)
  return {...(sub?cfg.plans[sub.planId]:{}),years:rights.history.mode==="quota"?rights.history.limit:undefined,standard:rights.backtest.mode==="basic"};
}
export function checkLimits(s: Settings, limits: Limits) {
  if ((limits.symbols && !limits.symbols.includes(s.symbol)) || (limits.frames && !limits.frames.includes(s.timeframe)))
    throw Error("This symbol or timeframe is outside your plan.");
  if (limits.advanced === false && (s.validation || s.outOfSample))
    throw Error("Advanced validation and out-of-sample runs are unavailable on this plan.");
  if(limits.standard && s.validation) throw Error("Walk-forward optimization requires advanced analysis.")
  if(limits.years){
    const last=s.outOfSample?.endDate??s.endDate
    if(s.startDate<historyFloor(s.dataSource.kind==="mt5"?dateOf(Date.now()-day):last,limits.years))throw Error("Outside your historical window.")
  }
  let candles = 0;
  for (const p of [s, s.outOfSample])
    if (p) {
      const days = (Date.parse(p.endDate) - Date.parse(p.startDate)) / day + 1;
      if (days > (limits.days ?? Infinity)) throw Error("The selected history exceeds the plan period.");
      candles += (days * day) / historicalFrameMs[s.timeframe];
    }
  if (candles > (limits.candles ?? Infinity)) throw Error("Too many timeframe slots for this plan.");
}
export function rightsPermit(c: Config, p: ProviderId, chart = false) {
  const r = c[p];
  return (
    r.commercial &&
    r.shared &&
    r.derived &&
    (!r.attribution || !!r.credit.trim()) &&
    (!chart || (r.charts && r.redistribution)) &&
    (p === "twelve" || r.storage)
  );
}
export async function checkLicense(c: Config, p: ProviderId, chart = false) {
  if (!rightsPermit(c, p, chart)) throw Error("Market data license does not permit this use.");
  if (p === "twelve") {
    if (!process.env.TWELVE_DATA_API_KEY?.trim()) throw Error("Twelve Data server key missing.");
    if (!twelveDataLicensed("backtesting")) throw Error("Twelve Data backtesting authorization missing.");
    let { usage } = await providerReport();
    if (usage && Date.now() - Date.parse(usage.checkedAt) > day) usage = (await refreshProviderUsage()).data;
    if (!usage?.plan || usage.plan.toLowerCase() === "basic")
      throw Error("Twelve Data commercial plan unavailable. Verify provider status.");
  }
}
export function revision(e: Entry, c: Config) {
  return createHash("sha256")
    .update(JSON.stringify(configSchema.parse({ ...c, entries: [e], plans: {} }).entries[0]))
    .update(JSON.stringify(c[e.provider]))
    .update(e.provider !== "twelve" ? referenceId(e.symbol) : (process.env.TWELVE_DATA_LICENSE_REFERENCE ?? ""))
    .digest("hex")
    .slice(0, 20);
}
export async function offers(userId: string) {
  const c = await marketConfig(),
    limits = await planLimits(userId, c);
  const result: Offer[] = [];
  for (const e of c.entries) {
    if (!e.frames.length || (limits.symbols && !limits.symbols.includes(e.symbol))) continue;
    try {
      await checkLicense(c, e.provider);
    } catch {
      continue;
    }
    const coverage:Offer["coverage"]={}
    let first = "1970-01-01",
      last = dateOf(Date.now() - day);
    let frames = e.frames.filter((f) => !limits.frames || limits.frames.includes(f));
    if (e.provider !== "twelve") {
      const data = await prisma.replayReferenceCandle.groupBy({
        by: ["timeframe"],
        where: { dataset: referenceId(e.symbol), symbol: e.symbol, timeframe: { in: ["M1", "M5"] } },
        _min: { time: true },
        _max: { time: true },
      });
      const base = data.find((x) => x.timeframe === (e.symbol === "BTCUSD" ? "M1" : "M5"));
      if (!base?._min.time || !base._max.time) continue;
      first = dateOf(+base._min.time);
      last = dateOf(+base._max.time);
      for(const f of frames){
        const series=data.find(x=>x.timeframe===(e.symbol==="BTCUSD"||f==="M1"?"M1":"M5"))
        if(!series?._min.time||!series._max.time)continue
        const last=dateOf(+series._max.time)
        coverage[f]={first:[dateOf(+series._min.time),historyFloor(last,limits.years)].sort()[1],last}
      }
      frames=frames.filter(f=>coverage[f])
      first=[first,historyFloor(last,limits.years)].sort()[1]
    }
    if (frames.length)
      result.push({
        ...e,
        frames,
        coverage,
        version: revision(e, c),
        first,
        last,
        limits,
        credit: c[e.provider].credit,
        description:
          e.provider === "reference"
            ? e.symbol === "XAUUSD"
              ? "Spot gold CFD · OTC bid"
              : "Bitcoin CFD · OTC bid"
            : e.provider === "fxArchive"
              ? "FX archive · simulated " + e.profile.priceBasis
              : "Twelve Data · " + e.symbol + " · " + e.profile.priceBasis + " simulation",
      });
  }
  await Promise.all(
    result
      .filter((o) => o.provider !== "twelve")
      .map(async (o) => {
        o.unavailable = await archiveRanges(o);
      }),
  );
  return result.sort((a, b) => Number(b.provider === c.preferred) - Number(a.provider === c.preferred));
}
export async function lastDay(symbol:string,frame:Frame,provider:ProviderId){
 if(provider==="twelve")return dateOf(Date.now()-day)
 const id=symbol as Entry["symbol"]
 const latest=await prisma.replayReferenceCandle.findFirst({where:{symbol,dataset:referenceId(id),timeframe:symbol==="BTCUSD"||frame==="M1"?"M1":"M5"},orderBy:{time:"desc"},select:{time:true}})
 if(!latest)throw Error("Historical coverage unavailable.")
 return dateOf(+latest.time)
}
export async function authorize(s: Settings, userId?: string) {
  const source = s.dataSource;
  if (source.kind !== "inguardy") throw Error("A public feed is required.");
  const c = await marketConfig();
  if (userId) {
    const limits=await planLimits(userId,c)
    checkLimits(s, limits)
    if(limits.years){
      const last=await lastDay(s.symbol,s.timeframe,source.provider)
      if(s.startDate<historyFloor(last,limits.years)||(s.outOfSample?.endDate??s.endDate)>last||s.endDate>last)throw Error("Outside your licensed history window.")
    }
  }
  const e = c.entries.find((x) => x.symbol === s.symbol && x.provider === source.provider);
  if (!e || !e.frames.some((f) => f === s.timeframe) || s.market !== e.profile.market)
    throw Error("Unsupported instrument or timeframe.");
  await checkLicense(c, source.provider);
  if (revision(e, c) !== source.version) throw Error("Market profile changed. Reload the page and review settings.");
  if (s.instrument && s.instrument.quoteCurrency !== e.profile.instrument.quoteCurrency)
    throw Error("The quote currency must match the selected instrument.");
  if (s.priceBasis !== e.profile.priceBasis || s.spreadMode !== "fixed")
    throw Error("Use the provider price model and a fixed estimated spread.");
  return { e, c, version: source.version };
}
