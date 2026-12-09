"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { density, volatility } from "@/lib/market-intelligence/analytics";
import { sampleCandles, sampleConditions, sampleInstruments, type SampleCondition } from "@/lib/market-intelligence/education-samples";
import type { Frame } from "@/lib/market-intelligence/types";
import { MarketChart } from "./MarketChart";
import { Badge, Panel, activeControl, control, muted, number, numeric, signed, useMarketLanguage } from "./shared";

type SampleView = "overview" | "volatility" | "price-density";

const ExploreDemoContext = createContext<(() => void) | null>(null);

export function ExploreEducationalDemo() {
  const explore = useContext(ExploreDemoContext);
  const { tr } = useMarketLanguage();
  return explore && <button type="button" className={control + " " + activeControl + " mt-3"} onClick={explore}>
    {tr("Explore Educational Demo", "ورود به نمایش آموزشی")}
  </button>;
}

export function MarketDataMode({ view, preferenceKey, children }: { view: SampleView; preferenceKey: string; children: ReactNode }) {
  const { tr } = useMarketLanguage();
  const [demo, setDemo] = useState<boolean | null>(null);
  const key = preferenceKey + ":data-mode";
  useEffect(() => {
    try { setDemo(localStorage.getItem(key) === "demo"); } catch { setDemo(false); }
  }, [key]);
  function selectMode(selected: boolean) {
    setDemo(selected);
    try { localStorage.setItem(key, selected ? "demo" : "authorized"); } catch { /* Storage is optional. */ }
  }
  return <>
    <div role="group" aria-label={tr("Market data mode", "حالت دادهٔ بازار")} className="flex flex-wrap gap-2">
      <button className={control + (demo === false ? " " + activeControl : "")} type="button" aria-pressed={demo === false} disabled={demo === null} onClick={() => selectMode(false)}>{tr("Authorized Market Data", "دادهٔ مجاز بازار")}</button>
      <button className={control + (demo ? " " + activeControl : "")} type="button" aria-pressed={demo === true} disabled={demo === null} onClick={() => selectMode(true)}>{tr("Educational Demo", "نمایش آموزشی")}</button>
    </div>
    {demo ? <>
      <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] p-3">
        <Badge tone="amber">DEMO — SIMULATED DATA</Badge>
        <p className={`text-xs ${muted}`}>{tr("Educational simulation. Values are fictional and must not be used for trading decisions.", "شبیه‌سازی آموزشی. اعداد ساختگی هستند و نباید مبنای تصمیم معاملاتی قرار گیرند.")}</p>
      </div>
      {view === "price-density" ? <DensitySample /> : <SampleWatchlist heatmap={view === "volatility"} />}
    </> : demo === false ? <ExploreDemoContext.Provider value={() => selectMode(true)}>{children}</ExploreDemoContext.Provider> : null}
  </>;
}

const heatColors: Record<string, string> = { Low: "rgba(46,182,205,.19)", Medium: "rgba(44,139,247,.24)", High: "rgba(143,103,244,.29)", "Very high": "rgba(238,108,90,.33)" };
function SampleWatchlist({ heatmap }: { heatmap: boolean }) {
  const { tr } = useMarketLanguage();
  const [frame, setFrame] = useState<Frame>("15m");
  const [period, setPeriod] = useState(14);
  const [condition, setCondition] = useState<SampleCondition>("Mixed");
  return <>
    {heatmap && <div className="flex flex-wrap gap-3">
      <label className={`grid gap-1 text-xs ${muted}`}>{tr("Timeframe", "بازه زمانی")}
        <select className={control} value={frame} onChange={event => setFrame(event.target.value as Frame)}>
          {(["5m", "15m", "1h", "4h", "1D"] as const).map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label className={`grid gap-1 text-xs ${muted}`}>{tr("ATR period", "دوره ATR")}
        <select className={control} value={period} onChange={event => setPeriod(Number(event.target.value))}>
          {[5, 10, 14, 20, 30, 60].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label className={`grid gap-1 text-xs ${muted}`}>{tr("Simulated conditions", "شرایط شبیه‌سازی")}
        <select className={control} value={condition} onChange={event => setCondition(event.target.value as SampleCondition)}>
          {sampleConditions.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
    </div>}
    <Panel title={heatmap ? tr("Simulated volatility heatmap", "نقشهٔ نوسان شبیه‌سازی‌شده") : tr("Example watchlist", "فهرست نمونه")}>
      <div className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-4">
        {sampleInstruments.map((name, index) => {
          const candles = sampleCandles(index, frame, condition);
          const bar = candles.at(-1)!;
          const day = candles.slice(-96);
          const measured = volatility(candles, period)!;
          return <article key={name} className="space-y-3 rounded-lg border border-[var(--mi-border)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{name}</h3>
              <span className="rounded px-2 py-1 text-xs font-semibold" style={{ backgroundColor: heatColors[measured.intensity] }}>{measured.intensity === "Medium" ? "Moderate" : measured.intensity}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              {(heatmap ? [
                ["Move", signed(measured.change), "Percentage change from the close before the ATR window."],
                ["ATR", number(measured.atr, 2), "Mean true range across the selected period, including price gaps."],
                ["Range", number(measured.range, 2), "Highest high minus lowest low in the selected window."],
                ["Relative ATR", number(measured.relative, 2) + "×", "Recent ATR divided by the historical baseline."],
              ] : [
                ["Last", number(bar.close, 2), "The latest fictional close."],
                ["Day change", signed(100 * (bar.close / day[0].open - 1)), "Percentage change from the sample day's opening price."],
                ["Daily low / high", number(Math.min(...day.map(item => item.low)), 2) + " / " + number(Math.max(...day.map(item => item.high)), 2), "The extremes of the last 96 fifteen-minute bars."],
                ["Relative ATR", number(measured.relative, 2) + "×", "Recent ATR divided by the historical baseline."],
              ]).map(([label, value, hint]) => <div key={label}>
                <dt className={muted}><abbr title={hint}>{label}</abbr></dt><dd className={`break-words font-medium ${numeric}`}>{value}</dd>
              </div>)}
            </dl>
          </article>;
        })}
      </div>
      <p className={`px-4 pb-4 text-xs leading-5 ${muted}`}>{heatmap
        ? tr("ATR measures price movement including gaps. A range measures the distance from low to high. Relative ATR compares recent movement with earlier bars.", "ATR حرکت قیمت را همراه با شکاف‌ها می‌سنجد. دامنه فاصلهٔ سقف و کف است. ATR نسبی حرکت اخیر را با کندل‌های پیشین مقایسه می‌کند.")
        : tr("Last is the sample closing price. Day change compares it with the sample opening price. Daily low and high are the sample extremes. Relative ATR measures volatility against its baseline.", "آخرین قیمت، قیمت بسته‌شدن نمونه است. تغییر روزانه با قیمت بازگشایی مقایسه می‌شود. کف و سقف روز حدهای نمونه هستند.")}</p>
    </Panel>
  </>;
}

function DensitySample() {
  const { tr } = useMarketLanguage();
  const [period, setPeriod] = useState(180);
  const [bins, setBins] = useState(16);
  const [session, setSession] = useState(0);
  const [overlay, setOverlay] = useState(true);
  const candles = useMemo(() => sampleCandles(0, "1m", "Active", 360, session).slice(-period), [period, session]);
  const histogram = density(candles.map(item => item.close), bins);
  const peak = histogram.reduce((best, bin) => bin.count > best.count ? bin : best);
  return <>
    <div className="flex flex-wrap items-end gap-3">
      <label className={`grid gap-1 text-xs ${muted}`}>{tr("Sample period", "دوره نمونه")}<select className={control} value={period} onChange={event => setPeriod(Number(event.target.value))}>
        {[60, 180, 360].map(value => <option key={value} value={value}>{value / 60}h</option>)}
      </select></label>
      <label className={`grid gap-1 text-xs ${muted}`}>{tr("Price bins", "بازه‌های قیمت")}<select className={control} value={bins} onChange={event => setBins(Number(event.target.value))}>
        {[8, 12, 16, 24, 32].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label className={`grid gap-1 text-xs ${muted}`}>{tr("Simulated session", "نشست شبیه‌سازی‌شده")}<select className={control} value={session} onChange={event => setSession(Number(event.target.value))}>
        {["Sydney", "Tokyo", "London", "New York"].map((value, index) => <option key={value} value={index}>{value}</option>)}
      </select></label>
      <button type="button" className={control + (overlay ? " " + activeControl : "")} aria-pressed={overlay} onClick={() => setOverlay(!overlay)}>{tr("Density overlay", "پوشش تراکم")}</button>
    </div>
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
      <Panel title={tr("Atlas sample candles", "کندل‌های نمونهٔ اطلس")}>
        <MarketChart candles={candles} bands={overlay ? histogram.filter(bin => bin.count > 0).map(bin => ({ ...bin, color: "#31a7ee", alpha: 0.08 + 0.34 * bin.count / peak.count })) : []}
          precision={2} fitKey={session + ":" + period} badge="DEMO — SIMULATED DATA" />
      </Panel>
      <Panel title={tr("Closing-price distribution", "توزیع قیمت‌های پایانی")} aside={<Badge>{candles.length} observations</Badge>}>
        <div className="space-y-1 p-3" dir="ltr">
          <p className="pb-2 text-xs font-semibold">Peak range {number(peak.low, 2)}–{number(peak.high, 2)} · {peak.count} closes</p>
          {[...histogram].reverse().map(bin => <div key={bin.low} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-1 text-[10px]">
            <span className={numeric}>{number(bin.low, 2)}–{number(bin.high, 2)}</span>
            <div className="h-3 rounded bg-[var(--mi-soft)]"><div className="h-full rounded bg-[var(--mi-accent)]" style={{ width: 100 * bin.count / peak.count + "%" }} /></div>
            <span className={numeric + " text-end"}>{bin.count}</span>
          </div>)}
        </div>
      </Panel>
    </div>
    <p className={`rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] p-3 text-xs leading-5 ${muted}`}>{tr(
      "Price density represents the distribution of sampled closing prices. It does not represent actual market orders, traded volume, or institutional liquidity.",
      "تراکم قیمت توزیع قیمت‌های پایانی نمونه را نشان می‌دهد و بیانگر سفارش‌های واقعی، حجم معاملات یا نقدینگی نهادی نیست.")}</p>
  </>;
}
