import { prisma } from "@/lib/prisma";
import { historicalFrameMs } from "@/lib/historical-csv";
import type { Settings } from "@/lib/ai-backtest/rules";
import { day, iso } from "@/lib/market-history";
import { authorize } from "./policy";
import { providerReport } from "@/server/market-intelligence/provider-transport";
import { InternalHistoricalDataProvider, TwelveDataProvider, type HistoricalProvider, type Progress } from "./central";
import type { Candle } from "./market-data-service";
import { quality, type Window } from "./history-quality";

type PrivateRead = (w: Window, active: Progress) => Promise<Candle[]>;
// Per-request only. The loader captures a verified account or the owner's parsed upload.
class PrivateProvider implements HistoricalProvider {
  constructor(readonly getHistoricalCandles: PrivateRead) {}
  getCapabilities() {
    return { private: true, storage: false, download: false, coverage: false, charts: true, rawExport: false };
  }
}
export class MT5Provider extends PrivateProvider {
  getCapabilities() {
    return { ...super.getCapabilities(), download: true };
  }
}
export class CSVProvider extends PrivateProvider {}
export class MarketDataService {
  constructor(private provider: HistoricalProvider) {}
  getHistoricalCandles(w: Window, active: Progress) {
    return this.provider.getHistoricalCandles(w, active);
  }
  static async shared(s: Settings, userId?: string) {
    const access = await authorize(s, userId);
    const provider =
      access.e.provider !== "twelve" ? new InternalHistoricalDataProvider(access) : new TwelveDataProvider(access);
    const { e, c } = access;
    const rights = c[e.provider];
    return {
      access,
      provider,
      rights,
      label:
        "Inguardy Market Data · " +
        (e.provider === "reference"
          ? "OTC CFD"
          : e.provider === "fxArchive"
            ? "FX archive · simulated " + s.priceBasis
            : "Twelve Data") +
        " · " +
        s.symbol +
        " · " +
        access.version +
        " · " +
        rights.credit,
      async read(w: Window, active: Progress, preview = false) {
        if (
          w.frame !== s.timeframe ||
          w.end > Date.now() ||
          w.end <= w.start ||
          (w.end - w.start) / historicalFrameMs[w.frame] > 32000 ||
          !Number.isFinite(w.end + w.start)
        )
          throw Error("Invalid UTC history range.");
        const bars =
          preview && provider instanceof TwelveDataProvider
            ? await provider.cached(w)
            : await provider.getHistoricalCandles(w, active);
        await active("validating");
        const { count, missing, quality: state, gaps } = quality(bars, w, e);
        const key = {
          provider: e.provider,
          symbol: e.symbol,
          timeframe: w.frame,
          start: new Date(w.start),
          end: new Date(w.end),
        };
        if (!preview)
          await prisma.historicalDataCoverage.upsert({
            where: { provider_symbol_timeframe_start_end: key },
            create: { ...key, count, missing, quality: state },
            update: { count, missing, quality: state },
          });
        if (!preview && missing)
          throw Error(
            "Missing " +
              missing +
              " candle(s), first at " +
              iso(gaps[0].start) +
              ". Choose another period or repair the history.",
          );
        return { bars, count, missing, state, canFetch: provider.getCapabilities().download };
      },
    };
  }
  static async preview(userId: string, s: Settings) {
    const service = await this.shared(s, userId);
    const w = { start: Date.parse(s.startDate), end: Date.parse(s.endDate) + day, frame: s.timeframe };
    const { count, missing, state, canFetch } = await service.read(w, async () => {}, true);
    if (canFetch && missing) {
      const health = await providerReport();
      if (health.retryAt || health.minuteLeft === 0 || health.totalToday >= health.limits.day)
        return { count, missing, state: "Provider Limit Reached", canFetch: false, ready: false };
    }
    if(s.outOfSample){
      const sample=await service.read({frame:s.timeframe,start:Date.parse(s.outOfSample.startDate),end:Date.parse(s.outOfSample.endDate)+day},async()=>{},true)
      if((sample.missing&&!sample.canFetch)||(!sample.missing&&sample.count<2))return {count,missing:sample.missing,state:"Out-of-sample history incomplete",canFetch:false,ready:false}
    }
    return { count, missing, state, canFetch, ready: missing ? canFetch : count >= 2 };
  }
}
