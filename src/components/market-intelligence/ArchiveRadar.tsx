import { rangeStudy } from "@/lib/market-intelligence/archive-radar";
import {
  marketConfig,
  rightsPermit,
  revision,
  planLimits,
} from "@/server/market/policy";
import { replayReference } from "@/lib/replay-reference";
import { selectOffer, day } from "@/lib/market-history";
import type { Settings } from "@/lib/ai-backtest/rules";
import { MarketDataService } from "@/server/market/history-service";
import { canAccessFeature } from "@/server/entitlements";
export async function ArchiveRadar({ id }: { id: string }) {
  try {
    if (
      !(await canAccessFeature(id, "radar", "basic")) ||
      !(await canAccessFeature(id, "history"))
    )
      return null;
    const config = await marketConfig();
    const e = config.entries.find(
      (x) =>
        x.provider === "reference" &&
        x.symbol === replayReference.symbol &&
        x.frames.includes("M5"),
    );
    if (!e || !rightsPermit(config, "reference", true)) return null;
    const last = replayReference.lastDate,
      start = Date.parse(last);
    const settings = selectOffer(
      { initialCapital: 10000 } as Settings,
      {
        ...e,
        first: last,
        last,
        credit: config.reference.credit,
        description: "",
        version: revision(e, config),
        limits: await planLimits(id),
      },
      "M5",
    );
    const market = await MarketDataService.shared(settings, id);
    const { bars, missing } = await market.read(
      { frame: "M5", start, end: start + day },
      async () => {},
      true,
    );
    if (missing || !bars.length) return null;
    const advanced = await canAccessFeature(id, "radar", "advanced");
    const windows = rangeStudy(bars, advanced);
    if (!windows.length) return null;
    return (
      <section
        dir="ltr"
        className="mb-5 space-y-3 rounded-2xl border border-slate-300 bg-white p-4 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">
            {advanced ? "Advanced" : "Basic"} liquidity radar · XAUUSD M5
          </h2>
          <span className="rounded-lg bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-950">
            Historical estimate · {last} UTC
          </span>
        </header>
        <p className="text-sm">
          Price levels inferred from archived bid candles. No live data, resting
          orders or order book. Broker depth appears separately only when
          supplied by MT5.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          {windows.map((w) => (
            <div
              key={w.n}
              className="rounded-xl bg-slate-100 p-3 text-sm tabular-nums dark:bg-slate-800"
            >
              <b>Prior {w.n} bars</b>
              <p>
                {w.low.toFixed(3)} – {w.high.toFixed(3)}
              </p>
              <p>Last close {w.close.toFixed(3)}</p>
              {"upper" in w && (
                <>
                  <p>
                    Closed back inside ·{" "}
                    {[w.upper ? "above high" : "", w.lower ? "below low" : ""]
                      .filter(Boolean)
                      .join(" + ") || "neither side"}
                  </p>
                  <p>
                    Range vs mean ·{" "}
                    {w.rangeRatio == null ? "—" : w.rangeRatio.toFixed(2) + "×"}
                  </p>
                </>
              )}
            </div>
          ))}
        </div>
        <div className="text-xs">
          <a className="underline" href={replayReference.url}>
            Sepaul Research
          </a>{" "}
          · <a href={replayReference.licenseUrl}>CC BY 4.0</a> · Derived OTC
          price ranges · 0 AI credits
        </div>
      </section>
    );
  } catch {
    return null;
  }
}
