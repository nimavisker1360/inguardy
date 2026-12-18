import { historicalFrameMs } from "@/lib/historical-csv";
import { mappedSymbols, symbols, type Frame } from "@/lib/market-history";
import { quality } from "./history-quality";
import { TwelveDataProvider } from "./central";
import { marketConfig, revision, checkLicense } from "./policy";
import { twelveDataLicensed, type PriceConsumer } from "./twelve-data-access";

// Exact bounded requests only. Never label an archive observation as a live quote.
export async function sharedSeries(consumer: PriceConsumer, symbol: string, frame: Frame, start: number, end: number) {
  const key = mappedSymbols.find((s) => symbols[s] === symbol);
  if (
    !key ||
    !twelveDataLicensed(consumer) ||
    end > Date.now() ||
    start >= end ||
    (end - start) / historicalFrameMs[frame] > 5000
  )
    return null;
  const c = await marketConfig();
  const e = c.entries.find((x) => x.provider === "twelve" && x.symbol === key && x.frames.some((f) => f === frame));
  if (!e) return null;
  try {
    await checkLicense(c, "twelve", true);
    const provider = new TwelveDataProvider({ e, c, version: revision(e, c) });
    const window = { start, end, frame };
    const bars = await provider.cached(window);
    return bars.length && !quality(bars, window, e).missing ? bars : null;
  } catch {
    return null;
  }
}
