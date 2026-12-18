"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, ArrowUpRight, BarChart3, CandlestickChart, ChartNoAxesCombined, Clock3, Grid3X3, Layers2, ListFilter, Star } from "lucide-react";
import { density, sessionDefinitions, sessionSummary, sessionWindows, volatility, type SessionHours } from "@/lib/market-intelligence/analytics";
import { frameMinutes, marketPath, type Candle, type Frame, type Instrument, type MarketView, type Source, type VerifiedQuote, type VerifiedSeries } from "@/lib/market-intelligence/types";
import type { Mt5RadarSource } from "@/lib/market-intelligence/mt5-market";
import { LiquidityRadar } from "./LiquidityRadar";
import { MarketChart, type PriceBand } from "./MarketChart";
import { MarketEducation } from "./MarketEducation";
import { ExploreEducationalDemo, MarketDataMode } from "./MarketSamples";
import { TradingViewChart } from "./TradingViewChart";
import { Badge, Empty, Fullscreen, Loading, Metric, Panel, SourceBadge, activeControl, control, muted, number, numeric, signed, useMarketLanguage } from "./shared";

const sections = [
  { view: "overview", icon: ListFilter, en: "Market Overview", fa: "نمای کلی بازار", about: "Manage your watchlist and track price, volatility, and regional sessions.", aboutFa: "فهرست پیگیری، قیمت‌ها، نوسان و نشست‌های بازار را دنبال کنید." },
  { view: "chart", icon: CandlestickChart, en: "Live Market Chart", fa: "نمودار بازار", about: "Chart forex, gold, silver, and crypto with indicators and drawing tools.", aboutFa: "نمودار فارکس، طلا، نقره و رمزارزها را با اندیکاتورها و ابزارهای رسم بررسی کنید." },
  { view: "volatility", icon: Grid3X3, en: "Volatility Heatmap", fa: "نقشهٔ حرارتی نوسان", about: "Compare recent trading ranges with each instrument’s historical baseline.", aboutFa: "بازه‌های اخیر را با نوسان تاریخی هر نماد مقایسه کنید." },
  { view: "price-density", icon: BarChart3, en: "Price Density Map", fa: "نقشهٔ تراکم قیمت", about: "See how recorded closing prices are distributed across price ranges.", aboutFa: "پراکندگی قیمت‌های پایانی در بازه‌های قیمت را ببینید." },
  { view: "sessions", icon: Clock3, en: "Session Analysis", fa: "تحلیل نشست‌ها", about: "Compare Sydney, Tokyo, London, and New York schedules and price activity.", aboutFa: "زمان‌بندی و حرکت قیمت در نشست‌های سیدنی، توکیو، لندن و نیویورک را مقایسه کنید." },
  { view: "liquidity-radar", icon: Layers2, en: "Liquidity Radar", fa: "رادار نقدینگی", about: "See how spread and order-book depth can affect your fills.", aboutFa: "ببینید اسپرد و عمق دفتر سفارش چگونه بر اجرای سفارش اثر می‌گذارند." },
] as const;

type MarketData = {
  provider: string | null;
  catalog: Instrument[];
  timeframes: Frame[];
  hours: SessionHours;
  updateSeconds: number;
  source?: Source;
  quotes?: { instrument: Instrument; quote: VerifiedQuote | null }[];
  watchlist?: Instrument[];
  series?: VerifiedSeries | null;
  quote?: VerifiedQuote | null;
  daily?: VerifiedSeries | null;
  intraday?: VerifiedSeries | null;
};
const volatilityFrames: Frame[] = ["5m", "15m", "1h", "4h", "1D"];
const defaultCandles: Candle[] = [];
const today = () => new Date().toISOString().slice(0, 10);
const asDate = (timestamp?: number, zone?: string) => timestamp ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: zone }).format(timestamp) : "—";

function useClock() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    function tick() { setNow(Date.now() / 1000); }
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
function useMarketData<T extends { updateSeconds: number }>(url: string) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: "" });
  const displayed = state.key === url ? state : null;
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    let failures = 0;
    async function read() {
      let next: number | null = 30;
      if (document.hidden) {
        timer = window.setTimeout(read, 30_000);
        return;
      }
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Market data is temporarily unavailable.");
        if (!controller.signal.aborted) setState({ key: url, data });
        failures = 0;
        next = data.provider === null ? null : Number(data.updateSeconds) || next;
      } catch (error) {
        failures = Math.min(failures + 1, 4);
        next = Math.min(300, 15 * 2 ** failures);
        if (!controller.signal.aborted) setState({ key: url, error: error instanceof Error ? error.message : "Could not load market data." });
      } finally {
        if (!controller.signal.aborted && next !== null) timer = window.setTimeout(read, Math.max(15, next) * 1000);
      }
    }
    void read();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [url]);
  return { data: displayed?.data, error: displayed?.error, loading: !displayed };
}
function marketUrl(view: MarketView, options?: Record<string, string>) {
  return "/api/market-intelligence?" + new URLSearchParams({ view, ...options });
}
function chartLink(symbol: string) { return marketPath + "/chart?symbol=" + encodeURIComponent(symbol); }
function hue(value?: number | null) {
  return value == null || value === 0 ? muted : value > 0 ? "text-[var(--mi-positive)]" : "text-[var(--mi-negative)]";
}
function Unavailable({ error, offerDemo = true }: { error?: string; offerDemo?: boolean }) {
  const { tr } = useMarketLanguage();
  return <Empty title={error ?? tr("Verified market data unavailable", "دادهٔ تأییدشده بازار در دسترس نیست")}>
    {error ? tr("This panel retries automatically.", "این بخش به‌طور خودکار دوباره تلاش می‌کند.") :
      tr("Prices and analytics appear when an authorized market data feed is available.", "با فعال شدن منبع مجاز، قیمت‌ها و تحلیل‌ها نمایش داده می‌شوند.")}
    {offerDemo && <div><ExploreEducationalDemo /></div>}
  </Empty>;
}
export function MarketWorkspace({ view, access, radar, simulation, demo, hours, catalog, timeframes, twelveDataChart, educationalDemo, initialSymbol, preferenceKey, mt5Sources }:
  { view: MarketView; access: boolean; radar: boolean; simulation: boolean; demo: boolean; hours: SessionHours; catalog: Instrument[]; timeframes: Frame[];
    twelveDataChart: "internal" | "licensed" | null; educationalDemo: boolean; initialSymbol?: string; preferenceKey: string; mt5Sources: Mt5RadarSource[] }) {
  const { tr } = useMarketLanguage();
  const navigation = useRef<HTMLElement>(null);
  const section = sections.find(item => item.view === view)!;
  const Icon = section.icon;
  useEffect(() => {
    const nav = navigation.current;
    const selected = nav?.querySelector('[aria-current="page"]');
    if (!nav || !selected) return;
    const visible = nav.getBoundingClientRect();
    const item = selected.getBoundingClientRect();
    if (item.left < visible.left) nav.scrollLeft += item.left - visible.left;
    else if (item.right > visible.right) nav.scrollLeft += item.right - visible.right;
  }, [view, access]);
  if (view === "liquidity-radar" && access && radar) {
    return <div className="mx-auto w-full max-w-[1600px]">
      <LiquidityRadar simulation={simulation} demo={demo} preferenceKey={preferenceKey} initialSymbol={initialSymbol} mt5Sources={mt5Sources} />
    </div>;
  }
  const content = view === "overview" ? <Overview hours={hours} timeframes={timeframes} />
    : view === "volatility" ? <Volatility timeframes={timeframes} />
    : view === "chart" ? <LiveChart key={initialSymbol ?? ""} catalog={catalog} frames={timeframes} hours={hours} twelveData={twelveDataChart} initialSymbol={initialSymbol} preferenceKey={preferenceKey} />
    : view === "liquidity-radar" ? <Panel><Empty title={tr("Liquidity Radar is unavailable for this account", "رادار نقدینگی برای این حساب در دسترس نیست")}>
        <p>{tr("Use the market chart to explore prices.", "برای بررسی قیمت‌ها از نمودار بازار استفاده کنید.")}</p>
        <Link href={marketPath + "/chart"} className={control + " " + activeControl + " mt-3"}>{tr("Open market chart", "باز کردن نمودار بازار")}<ArrowUpRight size={14} aria-hidden="true" /></Link>
      </Empty></Panel>
    : <InstrumentView key={view + (initialSymbol ?? "")} view={view} catalog={catalog} frames={timeframes} hours={hours} initialSymbol={initialSymbol} />;
  return <div className="market-workspace mx-auto w-full max-w-[1600px] space-y-4">
    <header className="rounded-2xl border border-[var(--mi-border)] bg-[var(--mi-card)] px-4 pb-0 pt-4 sm:px-6 sm:pt-5">
      <div className="flex items-start gap-3 pb-4">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--mi-cyan)] text-[var(--mi-accent)] sm:size-11"><Icon size={22} aria-hidden="true" /></div>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight sm:text-[27px]">{tr(section.en, section.fa)}</h1>
          <p className={`mt-1 text-xs leading-5 sm:text-sm ${muted}`}>{tr(section.about, section.aboutFa)}</p>
        </div>
      </div>
      {access && <nav ref={navigation} aria-label="Market Intelligence" className="flex gap-1 overflow-x-auto border-t border-[var(--mi-border)] text-xs font-semibold">
        {sections.filter(item => item.view !== "liquidity-radar" || radar || view === "liquidity-radar").map(item => {
          const selected = item.view === view;
          return <Link key={item.view} aria-current={selected ? "page" : undefined} href={item.view === "overview" ? marketPath : marketPath + "/" + item.view}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3.5 ${selected ? "border-[var(--mi-accent)] text-[var(--mi-accent)]" : "border-transparent text-[var(--mi-muted)] hover:text-[var(--mi-accent)]"}`}>
            <item.icon size={14} aria-hidden="true" />{tr(item.en, item.fa)}
          </Link>;
        })}
      </nav>}
    </header>
    {access && view === "overview" && radar && <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold">{tr("Liquidity Radar", "رادار نقدینگی")}</h2>
          <p className={`text-xs ${muted}`}>{simulation
            ? tr("See how the gap between buy and sell quotes changes in a guided example. No connection required.", "تغییر فاصلهٔ مظنه‌های خرید و فروش را در یک نمونهٔ راهنمادار ببینید. اتصال لازم نیست.")
            : tr("Check the sources available for spread and displayed order-book depth.", "منابع موجود برای اسپرد و عمق نمایش‌داده‌شدهٔ دفتر سفارش را بررسی کنید.")}</p>
        </div>
        <Link href={marketPath + "/liquidity-radar"} className={control + " " + activeControl}>{tr("Open Liquidity Radar", "باز کردن رادار نقدینگی")}<ArrowUpRight size={14} aria-hidden="true" /></Link>
      </div>
    </Panel>}
    {!access ? <Panel><Empty title={tr("Market Intelligence is unavailable for this account", "هوش بازار برای این حساب در دسترس نیست")} /></Panel>
      : educationalDemo && (view === "overview" || view === "volatility" || view === "price-density")
        ? <MarketDataMode key={view} view={view} preferenceKey={preferenceKey}>{content}</MarketDataMode> : content}
  </div>;
}

function LiveChart({ catalog, frames, hours, twelveData, initialSymbol, preferenceKey }: {
  catalog: Instrument[]; frames: Frame[]; hours: SessionHours;
  twelveData: "internal" | "licensed" | null; initialSymbol?: string; preferenceKey: string;
}) {
  const { tr } = useMarketLanguage();
  const [useTwelveData, setUseTwelveData] = useState(false);
  const showTwelveData = Boolean(twelveData && useTwelveData);
  return <>
    {twelveData && <div role="group" aria-label={tr("Chart provider", "منبع نمودار")} className="flex flex-wrap gap-2">
      <button type="button" className={control + (!showTwelveData ? " " + activeControl : "")} aria-pressed={!showTwelveData} onClick={() => setUseTwelveData(false)}>TradingView</button>
      <button type="button" className={control + (showTwelveData ? " " + activeControl : "")} aria-pressed={showTwelveData} onClick={() => setUseTwelveData(true)}>
        Twelve Data{twelveData === "internal" && <Badge tone="amber">{tr("Internal testing", "آزمایش داخلی")}</Badge>}
      </button>
    </div>}
    {showTwelveData
      ? <InstrumentView view="chart" catalog={catalog} frames={frames} hours={hours} initialSymbol={initialSymbol} />
      : <TradingViewChart initialSymbol={initialSymbol} preferenceKey={preferenceKey} />}
  </>;
}

function Overview({ hours, timeframes }: { hours: SessionHours; timeframes: Frame[] }) {
  const { tr } = useMarketLanguage();
  const { data, loading, error } = useMarketData<MarketData>(marketUrl("overview"));
  const frame = timeframes.includes("1h") ? "1h" : volatilityFrames.find(item => timeframes.includes(item));
  const [chosen, setChosen] = useState<Instrument[]>();
  const [favorites, setFavorites] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const watchlist = chosen ?? data?.watchlist ?? [];
  const rows = data?.quotes?.filter(row => !favorites || watchlist.includes(row.instrument)) ?? [];

  async function toggle(instrument: Instrument) {
    const next = watchlist.includes(instrument) ? watchlist.filter(item => item !== instrument) : [...watchlist, instrument];
    setSaveError(false);
    setSaving(true);
    try {
      const result = await fetch("/api/market-intelligence", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ watchlist: next }) });
      if (!result.ok) throw new Error();
      setChosen(next);
    } catch {
      setSaveError(true);
    } finally { setSaving(false); }
  }

  return <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
    <div className="min-w-0 space-y-4">
      <Panel title={tr("Market watchlist", "فهرست پیگیری بازار")} aside={<div className="flex gap-2">
        <button type="button" className={control + (favorites ? " " + activeControl : "")} aria-pressed={favorites} onClick={() => setFavorites(true)}><Star size={13} />{tr("My watchlist", "فهرست من")}</button>
        <button type="button" className={control + (!favorites ? " " + activeControl : "")} aria-pressed={!favorites} onClick={() => setFavorites(false)}>{tr("All instruments", "همهٔ نمادها")}</button>
      </div>}>
        {saveError && <p className="p-3 text-sm text-[var(--mi-negative)]" role="alert">{tr("Could not save your watchlist.", "ذخیرهٔ فهرست انجام نشد.")}</p>}
        {loading ? <Loading /> : !data?.provider || !data.quotes?.some(row => row.quote) ? <Unavailable error={error} /> : !rows.length ?
          <Empty title={tr("Your watchlist is empty", "فهرست شما خالی است")}><button type="button" className={control + " mt-3"} onClick={() => setFavorites(false)}>{tr("Browse instruments", "نمایش نمادها")}</button></Empty> :
          <div className="overflow-x-auto"><table dir="ltr" className="w-full min-w-[650px] whitespace-nowrap text-start text-xs">
            <thead className={`bg-[var(--mi-soft)] ${muted}`}><tr>{["", tr("Instrument", "نماد"), tr("Price", "قیمت"), "%", tr("Day high / low", "سقف / کف روز"), tr("Spread", "اسپرد"), tr("Status", "وضعیت"), tr("Updated (UTC)", "به‌روزرسانی (UTC)")].map((item, index) => <th key={index} scope="col" className="px-3 py-3 text-start font-medium">{item}</th>)}</tr></thead>
            <tbody>{rows.map(({ instrument, quote }) => <tr key={instrument} className="border-t border-[var(--mi-border)]">
              <td className="px-2 py-1.5"><button type="button" aria-label={"Watch " + instrument} aria-pressed={watchlist.includes(instrument)} disabled={saving} className={control} onClick={() => void toggle(instrument)}><Star size={14} fill={watchlist.includes(instrument) ? "currentColor" : "none"} /></button></td>
              <td className="px-3 py-2 font-semibold"><Link className="hover:underline" href={chartLink(instrument)}>{instrument}</Link></td>
              <td className={`px-3 py-2 ${numeric}`}>{number(quote?.price)}</td>
              <td className={`px-3 py-2 ${numeric} ${hue(quote?.change)}`}>{signed(quote?.change)}</td>
              <td className={`px-3 py-2 ${numeric}`}>{number(quote?.high)} / {number(quote?.low)}</td>
              <td className={`px-3 py-2 ${numeric}`}>{quote?.bid != null && quote.ask != null ? number(quote.ask - quote.bid) : "—"}</td>
              <td className="px-3 py-2"><SourceBadge source={quote?.source} /><span className={`ms-1 capitalize ${muted}`}>{quote?.source.marketStatus}</span></td>
              <td className={`px-3 py-2 ${muted}`}>{asDate(quote?.source.timestamp, "UTC")}</td>
            </tr>)}</tbody>
          </table></div>}
        {data?.provider && <p className={`border-t border-[var(--mi-border)] px-4 py-2 text-xs ${muted}`}><Attribution /></p>}
      </Panel>
      <VolatilityTable frame={frame ?? "1h"} period={14} title={tr("Volatility snapshot", "نمای نوسان")} offerDemo={false} />
    </div>
    <aside className="min-w-0 space-y-4">
      <Schedule hours={hours} />
      <MarketEducation />
    </aside>
  </div>;
}
function Attribution() {
  return <a href="https://twelvedata.com" className="underline underline-offset-2" target="_blank" rel="noopener">Data provided by Twelve Data</a>;
}

function Volatility({ timeframes }: { timeframes: Frame[] }) {
  const { tr } = useMarketLanguage();
  const [frame, setFrame] = useState<Frame>(volatilityFrames.find(item => timeframes.includes(item)) ?? "5m");
  const [period, setPeriod] = useState(14);
  return <>
    <div className="flex flex-wrap gap-2">
      {volatilityFrames.map(item => <button type="button" key={item} className={control + (item === frame ? " " + activeControl : "")} aria-pressed={item === frame} disabled={!timeframes.includes(item)} onClick={() => setFrame(item)}>{item}</button>)}
      <label className={`ms-auto flex items-center gap-2 text-xs ${muted}`}>{tr("ATR period", "دورهٔ ATR")}<select className={control} value={period} onChange={event => setPeriod(Number(event.target.value))}>
        {[5, 10, 14, 20, 30, 60].map(item => <option key={item}>{item}</option>)}
      </select></label>
    </div>
    <VolatilityTable frame={frame} period={period} title={tr("Volatility by instrument", "نوسان بر اساس نماد")} />
    <Panel title={tr("Calculation", "روش محاسبه")}><p className={`px-4 py-3 text-xs leading-6 ${muted}`}>
      {tr("ATR is the arithmetic mean of the latest N true ranges. Each true range is the largest of high minus low, the distance from high to the previous close, and the distance from low to the previous close. The historical baseline averages up to 4N preceding ranges. Low is under 0.75×, medium is under 1.25×, high is under 1.75×, and very high is 1.75× or greater. These measurements describe observed movement.", "ATR میانگین ساده N دامنهٔ واقعی اخیر است. دامنهٔ واقعی بزرگ‌ترین فاصلهٔ سقف تا کف، سقف تا قیمت پایانی قبلی یا کف تا قیمت پایانی قبلی است. مبنا میانگین حداکثر ۴N دامنهٔ پیشین است. آستانه‌ها ۰٫۷۵، ۱٫۲۵ و ۱٫۷۵ برابر مبنا هستند. این مقادیر حرکت مشاهده‌شده را توصیف می‌کنند.")}
    </p></Panel>
  </>;
}
function VolatilityTable({ frame, period, title, offerDemo }: { frame: Frame; period: number; title: string; offerDemo?: boolean }) {
  const { tr } = useMarketLanguage();
  const { data, error, loading } = useMarketData<Omit<MarketData, "series"> & { series: { instrument: Instrument; series: VerifiedSeries | null }[] }>(marketUrl("volatility", { frame }));
  const intensityColor: Record<string, string> = { Low: "rgba(46,182,205,.15)", Medium: "rgba(44,139,247,.21)", High: "rgba(143,103,244,.24)", "Very high": "rgba(238,108,90,.30)" };
  return <Panel title={title} aside={<Badge>{frame} · ATR {period}</Badge>}>
    {loading ? <Loading /> : !data?.series?.some(item => item.series) ? <Unavailable error={error} offerDemo={offerDemo} /> :
      <div className="overflow-x-auto"><table dir="ltr" className="w-full min-w-[550px] whitespace-nowrap text-xs">
        <thead className={`bg-[var(--mi-soft)] ${muted}`}><tr>{[tr("Instrument", "نماد"), tr("Intensity", "شدت"), tr("Change", "تغییر"), "ATR", tr("Range", "دامنه"), tr("vs baseline", "نسبت به مبنا")].map(item => <th key={item} className="px-3 py-3 text-start font-medium" scope="col">{item}</th>)}</tr></thead>
        <tbody>{data.series.map(({ instrument, series }) => {
          const result = series && volatility(series.candles, period);
          return <tr key={instrument} className="border-t border-[var(--mi-border)]">
            <th scope="row" className="px-3 py-3 text-start"><Link className="hover:underline" href={chartLink(instrument)}>{instrument}</Link></th>
            <td className="px-3 py-3"><span className="rounded px-2 py-1 font-semibold" style={{ backgroundColor: result ? intensityColor[result.intensity] : undefined }}>{result?.intensity ?? tr("Insufficient data", "دادهٔ ناکافی")}</span></td>
            <td className={`px-3 py-3 ${numeric} ${hue(result?.change)}`}>{signed(result?.change)}</td><td className={`px-3 py-3 ${numeric}`}>{number(result?.atr)}</td>
            <td className={`px-3 py-3 ${numeric}`}>{number(result?.range)}</td><td className={`px-3 py-3 ${numeric}`}>{result?.relative == null ? "—" : number(result.relative, 2) + "×"}{series?.source.freshness === "stale" ? " · Stale" : ""}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    {data?.provider && <p className={`border-t border-[var(--mi-border)] px-4 py-2 text-xs ${muted}`}><Attribution /></p>}
  </Panel>;
}

function InstrumentView({ view, catalog, frames, hours, initialSymbol }: {
  view: "chart" | "price-density" | "sessions"; catalog: Instrument[]; frames: Frame[]; hours: SessionHours; initialSymbol?: string;
}) {
  const { tr } = useMarketLanguage();
  const [symbol, setSymbol] = useState(catalog.find(item => item === initialSymbol) ?? catalog[0]);
  const [frame, setFrame] = useState<Frame>(frames.includes("15m") ? "15m" : frames[0] ?? "15m");
  const [dates, setDates] = useState({ start: today(), end: today() });
  const [draftDates, setDraftDates] = useState(dates);
  const [bins, setBins] = useState(16);
  const [selectedSession, setSelectedSession] = useState("all");
  const [local, setLocal] = useState(false);
  const [line, setLine] = useState(false);
  const [showBands, setShowBands] = useState(true);
  const now = useClock();
  const workspace = useRef<HTMLDivElement>(null);
  const query: Record<string, string> = symbol ? { symbol } : {};
  if (view === "chart") query.frame = frame;
  if (view === "price-density") Object.assign(query, dates);
  const { data, loading, error } = useMarketData<MarketData>(marketUrl(view, query));
  const candles = data?.series?.candles ?? defaultCandles;
  const source = data?.source;
  const zone = local ? null : "UTC";
  const precision = symbol?.endsWith("/JPY") ? 3 : symbol?.startsWith("X") || symbol?.startsWith("BTC") || symbol === "NDX" || symbol === "SPX" ? 2 : 5;
  const windows = useMemo(() => candles.length ? sessionWindows(candles[0].time, candles.at(-1)!.time + 1, hours) : [], [candles, hours]);
  const visibleDensityCandles = useMemo(() => selectedSession === "all" ? candles : candles.filter(candle =>
    windows.some(window => window.id === selectedSession && candle.time >= window.from && candle.time < window.to)
  ), [candles, selectedSession, windows]);
  const histogram = useMemo(() => density(visibleDensityCandles.map(item => item.close), bins), [visibleDensityCandles, bins]);
  const maximum = Math.max(0, ...histogram.map(bin => bin.count));
  const sessionBands = useMemo(() => windows.flatMap(window => {
    const inside = candles.filter(candle => candle.time >= window.from && candle.time < window.to);
    if (!inside.length) return [];
    const accurateRange = view === "sessions" || (view === "chart" && frameMinutes[frame] <= 60);
    return [{
      from: window.from, to: window.to, low: accurateRange ? Math.min(...inside.map(candle => candle.low)) : undefined,
      high: accurateRange ? Math.max(...inside.map(candle => candle.high)) : undefined,
      label: window.name, color: window.color, alpha: 0.13,
    }];
  }), [windows, candles, view, frame]);
  const bands: PriceBand[] = !showBands ? [] : view !== "price-density" ? sessionBands :
    histogram.filter(bin => bin.count > 0).map(bin => ({ low: bin.low, high: bin.high, color: "#31a7ee", alpha: 0.08 + 0.34 * bin.count / maximum, detail: number(bin.low, precision) + " – " + number(bin.high, precision) + " · " + bin.count + " closes" }));

  const quote = data?.quote;
  const previousDay = data?.daily?.candles.at(-2);
  const activeSlots = now === null ? [] : sessionSummary(now, hours).filter(item => item.current);
  const activeWindow = activeSlots.at(-1)?.current;
  const activeCandles = (data?.intraday?.candles ?? []).filter(candle => activeWindow && candle.time >= activeWindow.from && candle.time < activeWindow.to);
  const high = activeCandles.length ? Math.max(...activeCandles.map(item => item.high)) : undefined;
  const low = activeCandles.length ? Math.min(...activeCandles.map(item => item.low)) : undefined;

  return <div ref={workspace} className="market-workspace space-y-4">
    <Panel><div className="flex flex-wrap items-center gap-2 p-3">
      <select className={control} aria-label={tr("Instrument", "نماد")} value={symbol ?? ""} onChange={event => setSymbol(event.target.value as Instrument)} disabled={!catalog.length}>
        {!catalog.length && <option value="">{tr("No authorized instruments", "نماد مجازی وجود ندارد")}</option>}
        {catalog.map(item => <option key={item}>{item}</option>)}
      </select>
      {view === "chart" && <select className={control} aria-label={tr("Timeframe", "بازه زمانی")} value={frame} onChange={event => setFrame(event.target.value as Frame)} disabled={!frames.length}>
        {(frames.length ? frames : [frame]).map(item => <option key={item}>{item}</option>)}
      </select>}
      {view === "sessions" && <button type="button" className={control} aria-pressed={local} onClick={() => setLocal(!local)}><Clock3 size={14} />{local ? tr("Local time", "زمان محلی") : "UTC"}</button>}
      {view === "price-density" && <form className="flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); setDates(draftDates); }}>
        <input type="date" required aria-label="Start date (UTC)" className={control} value={draftDates.start} max={today()} onChange={event => setDraftDates({ ...draftDates, start: event.target.value })} />
        <input type="date" required aria-label="End date (UTC)" className={control} value={draftDates.end} max={today()} min={draftDates.start} onChange={event => setDraftDates({ ...draftDates, end: event.target.value })} />
        <button type="submit" className={control} disabled={!catalog.length}>{tr("Apply", "اعمال")}</button>
        <select className={control} aria-label="Price bins" value={bins} onChange={event => setBins(Number(event.target.value))}>
          {[8, 12, 16, 24, 32, 48].map(item => <option key={item} value={item}>{item} {tr("bins", "بازه")}</option>)}
        </select>
        <select className={control} aria-label="Filter by session" value={selectedSession} onChange={event => setSelectedSession(event.target.value)}>
          <option value="all">{tr("All sessions", "همهٔ نشست‌ها")}</option>
          {sessionDefinitions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </form>}
      <SourceBadge source={source} />
      <div className="ms-auto flex flex-wrap gap-2">
        {view === "chart" && <button type="button" aria-pressed={line} className={control} onClick={() => setLine(!line)}>{line ? <ChartNoAxesCombined size={15} /> : <CandlestickChart size={15} />}{line ? tr("Line", "خطی") : tr("Candles", "کندل")}</button>}
        <button type="button" aria-pressed={showBands} className={control + (showBands ? " " + activeControl : "")} onClick={() => setShowBands(!showBands)}><Layers2 size={15} />{view === "price-density" ? tr("Density overlay", "پوشش تراکم") : tr("Session zones", "محدوده نشست‌ها")}</button>
        <Fullscreen target={workspace} />
      </div>
    </div></Panel>
    {view === "chart" && <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
      <Metric label={tr("Current price", "قیمت فعلی")} value={number(quote?.price, precision)} detail={quote ? signed(quote.change) : undefined} />
      <Metric label={tr("Bid / ask", "خرید / فروش")} value={`${number(quote?.bid, precision)} / ${number(quote?.ask, precision)}`} />
      <Metric label={tr("Spread", "اسپرد")} value={number(quote?.bid != null && quote.ask != null ? quote.ask - quote.bid : null, precision)} />
      <Metric label={tr("Day high / low", "سقف / کف روز")} value={`${number(quote?.high, precision)} / ${number(quote?.low, precision)}`} />
      <Metric label={tr("Previous daily high / low", "سقف / کف روز قبل")} value={`${number(previousDay?.high, precision)} / ${number(previousDay?.low, precision)}`} />
      <Metric label={tr("Session high / low", "سقف / کف نشست")} value={`${number(high, precision)} / ${number(low, precision)}`} detail={activeWindow?.name} />
    </div>}
    {view === "sessions" && <Schedule hours={hours} candles={candles} zone={zone} expanded />}
    <div className={`grid min-w-0 gap-4 ${view === "price-density" ? "xl:grid-cols-[minmax(0,1fr)_315px]" : ""}`}>
      <Panel title={symbol ? symbol + (view === "chart" ? " · " + frame : "") : tr("Market chart", "نمودار بازار")} aside={<span className={`text-xs ${muted}`}>{source?.classification !== "UNAVAILABLE" && source?.timestamp ? asDate(source.timestamp, "UTC") + " UTC" : ""}</span>}>
        {loading && catalog.length > 0 ? <Loading /> : <MarketChart candles={candles} bands={bands} line={line} precision={precision} fitKey={view + symbol + frame + dates.start + dates.end}
          empty={error ?? (catalog.length ? tr("Insufficient observations for this selection", "مشاهدات کافی وجود ندارد") : tr("Verified market data unavailable", "دادهٔ تأییدشده بازار در دسترس نیست"))} />}
        {data?.provider && <div className={`flex flex-wrap justify-between gap-2 border-t border-[var(--mi-border)] px-4 py-2 text-xs ${muted}`}><Attribution /><span>{source?.marketStatus === "unknown" ? "Market status unavailable" : source?.marketStatus}</span></div>}
        {view === "price-density" && !loading && !candles.length && <div className="px-4 pb-4"><ExploreEducationalDemo /></div>}
      </Panel>
      {view === "price-density" && <Panel title={tr("Observed price density", "تراکم قیمت مشاهده‌شده")}>
        {!histogram.length ? <Empty title={tr("Insufficient observations", "مشاهدات ناکافی")} /> :
          <div className="p-3"><p className={`mb-3 text-xs ${muted}`}>{visibleDensityCandles.length} {tr("recorded one-minute closes", "قیمت پایانی یک دقیقه‌ای ثبت‌شده")}</p>
            <div dir="ltr" className="space-y-1">{[...histogram].reverse().map(bin => <div key={bin.low} className="grid grid-cols-[minmax(106px,1fr)_1fr_30px] items-center gap-2 text-[10px]" title={bin.count === maximum ? "Highest-density price area" : undefined}>
              <span className={numeric}>{number(bin.low, precision)}–{number(bin.high, precision)}</span>
              <div className="h-3 rounded bg-[var(--mi-soft)]"><div className={`h-full rounded ${bin.count === maximum ? "bg-[var(--mi-accent)]" : "bg-sky-500/55"}`} style={{ width: bin.count / maximum * 100 + "%" }} /></div>
              <span className={numeric + " text-end"}>{bin.count}</span>
            </div>)}</div>
            <p className="mt-4 text-xs font-semibold">{tr("Peak range", "بازهٔ بیشترین تراکم")} · {number(histogram.find(bin => bin.count === maximum)?.low, precision)}–{number(histogram.find(bin => bin.count === maximum)?.high, precision)}</p>
          </div>}
      </Panel>}
    </div>
    {view === "price-density" && <Panel title={tr("Methodology", "روش محاسبه")}><p className={`px-4 py-3 text-xs leading-6 ${muted}`}>{tr("Each available one-minute close counts once in its price bin. Dates use UTC, and the range can span up to three days. Longer gaps contribute no observations. Counts describe sampled closing prices only. They cannot measure time spent inside a bar, executions, or resting orders.", "هر قیمت پایانی یک‌دقیقه‌ای یک بار در بازهٔ قیمت خود شمارش می‌شود. تاریخ‌ها بر اساس UTC و حداکثر سه روز هستند. فاصله‌های بدون داده شمارش نمی‌شوند. این آمار فقط قیمت‌های پایانی نمونه‌برداری‌شده را نشان می‌دهد.")}</p></Panel>}
  </div>;
}

function Schedule({ hours, candles = defaultCandles, zone = "UTC", expanded = false }: { hours: SessionHours; candles?: Candle[]; zone?: string | null; expanded?: boolean }) {
  const { tr } = useMarketLanguage();
  const now = useClock();
  if (now === null) return <Panel title={tr("Forex session schedule", "زمان‌بندی نشست‌های فارکس")}><Loading /></Panel>;
  const regionalNames = { sydney: "سیدنی", asia: "توکیو", london: "لندن", "new-york": "نیویورک" };
  const sessions = sessionSummary(now, hours);
  sessions.unshift(sessions.pop()!); // Sydney is stored last to preserve existing schedule settings.
  const currentTime = now;
  const active = sessions.filter(item => item.current);
  const formattingZone = zone ?? undefined;
  const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: formattingZone, weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: formattingZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const span = 86400;
  const start = Math.floor(now / 3600) * 3600 - 4 * 3600;
  const timeline = expanded ? sessionWindows(start, start + span, hours) : [];
  function timer(time: number) {
    const minutes = Math.max(0, Math.ceil((time - currentTime) / 60));
    const days = Math.floor(minutes / 1440);
    return (days ? days + "d " : "") + Math.floor(minutes / 60) % 24 + "h " + minutes % 60 + "m";
  }
  function windowTimes(window: { from: number; to: number }) {
    const from = new Date(window.from * 1000);
    const to = new Date(window.to * 1000);
    const fromDate = dateFormat.format(from);
    const toDate = dateFormat.format(to);
    return <div dir="ltr" className={`flex flex-wrap items-baseline gap-x-1 text-start text-[11px] ${numeric}`}>
      <time dateTime={from.toISOString()}>{fromDate} · {timeFormat.format(from)}</time>
      <span aria-hidden="true">→</span>
      <time dateTime={to.toISOString()}>{toDate !== fromDate && toDate + " · "}{timeFormat.format(to)}</time>
    </div>;
  }
  return <Panel title={tr("Indicative Forex session schedule", "برنامهٔ تقریبی نشست‌های فارکس")} aside={<Badge>{formattingZone ?? tr("Local", "محلی")}</Badge>}>
    <div className={expanded ? "grid gap-px bg-[var(--mi-border)] sm:grid-cols-2 2xl:grid-cols-4" : "divide-y divide-[var(--mi-border)]"}>
      {sessions.map(item => {
        const priceWindow = item.current ?? item.previous;
        const from = priceWindow?.from;
        const to = priceWindow?.to;
        const rows = from !== undefined && to !== undefined ? candles.filter(candle => candle.time >= from && candle.time + 300 <= Math.min(to, now)) : [];
        const open = rows[0]?.time === from ? rows[0]?.open : undefined;
        const latest = rows.at(-1);
        const last = item.current || latest?.time === (to ?? 0) - 300 ? latest?.close : undefined;
        const high = rows.length ? Math.max(...rows.map(candle => candle.high)) : undefined;
        const low = rows.length ? Math.min(...rows.map(candle => candle.low)) : undefined;
        const range = high !== undefined && low !== undefined ? high - low : undefined;
        const percent = open && last ? (last / open - 1) * 100 : null;
        const vol = rows.length > 5 ? volatility(rows, 5)?.atr : null;
        return <div className="min-w-0 bg-[var(--mi-card)] px-4 py-3" key={item.id}>
          <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-xs font-semibold"><span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />{tr(item.name, regionalNames[item.id])}</span><Badge tone={item.current ? "green" : "neutral"}>{item.current ? tr("ACTIVE", "فعال") : tr("SCHEDULED", "برنامه‌ریزی‌شده")}</Badge></div>
          <dl className="mt-3 space-y-2 text-xs">
            {item.previous && <div>
              <dt className={muted}>{tr("Previous completed session", "نشست پایان‌یافتهٔ قبلی")}</dt>
              <dd>{windowTimes(item.previous)}</dd>
            </div>}
            {item.current && <div className="border-t border-[var(--mi-border)] pt-2">
              <dt className="font-semibold">{tr("Current session", "نشست فعلی")}</dt>
              <dd>{windowTimes(item.current)}<span className={muted}>{tr("Closes in", "تا بسته شدن")} <span className={numeric}>{timer(item.current.to)}</span></span></dd>
            </div>}
            {item.upcoming && <div className="rounded-lg bg-[var(--mi-soft)] px-2 py-1.5">
              <dt className="font-semibold">{tr("Upcoming session", "نشست بعدی")}</dt>
              <dd>{windowTimes(item.upcoming)}<span className={muted}>{tr("Opens in", "تا باز شدن")} <span className={numeric}>{timer(item.upcoming.from)}</span></span></dd>
            </div>}
          </dl>
          {expanded && <div className="mt-3 space-y-2">
            <p className="border-t border-[var(--mi-border)] pt-2 text-xs font-semibold">{item.current ? tr("Current session prices", "قیمت‌های نشست فعلی") : tr("Previous session prices", "قیمت‌های نشست قبلی")}</p>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              {([
                [tr("Open", "باز شدن"), open == null ? "N/A" : number(open)], [item.current ? tr("Last", "آخرین") : tr("Close", "بسته شدن"), last == null ? "N/A" : number(last)],
                [tr("High / low", "سقف / کف"), high == null ? "N/A" : number(high) + " / " + number(low)], [tr("Range", "دامنه"), range == null ? "N/A" : number(range)],
                [tr("Change", "تغییر"), percent == null ? "N/A" : signed(percent)], ["ATR (5 × 5m)", vol == null ? "N/A" : number(vol)],
                [tr("Duration", "مدت"), from && to ? number((to - from) / 3600, 1) + "h" : "—"],
              ] as [string, ReactNode][]).map(([label, value]) => <div key={label}><dt className={muted}>{label}</dt><dd className={numeric + " mt-0.5 font-medium"}>{value}</dd></div>)}
            </dl>
          </div>}
        </div>;
      })}
    </div>
    {expanded && <div className="border-t border-[var(--mi-border)] p-4" dir="ltr">
      <h3 className="mb-2 text-xs font-semibold">{tr("Session overlap · 24-hour timeline", "هم‌پوشانی نشست‌ها در ۲۴ ساعت")}</h3>
      <div className={`ms-16 grid grid-cols-4 text-[10px] ${muted}`}>
        {[0, 6, 12, 18].map(hour => <time key={hour}>{timeFormat.format(new Date((start + hour * 3600) * 1000))}</time>)}
      </div>
      {sessions.map(item => <div key={item.id} className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-1 py-1 text-[10px]">
        <span>{tr(item.name, regionalNames[item.id])}</span>
        <div className="relative h-3 rounded bg-[var(--mi-soft)]">
          {timeline.filter(window => window.id === item.id).map(window => <span key={window.from} className="absolute inset-y-0 rounded"
            title={timeFormat.format(new Date(window.from * 1000)) + "–" + timeFormat.format(new Date(window.to * 1000))}
            style={{ backgroundColor: item.color, left: 100 * (Math.max(window.from, start) - start) / span + "%", width: 100 * (Math.min(window.to, start + span) - Math.max(window.from, start)) / span + "%" }} />)}
          <span className="absolute inset-y-0 w-px bg-[var(--mi-text)]" title={tr("Now", "اکنون")} style={{ left: 100 * (now - start) / span + "%" }} />
        </div>
      </div>)}
    </div>}
    <div className={`border-t border-[var(--mi-border)] px-4 py-3 text-xs leading-5 ${muted}`}>
      <p className="flex items-center gap-2"><Activity size={13} aria-hidden="true" />{active.length > 1 ? active.map(item => item.name).join(" / ") + " " + tr("overlap", "هم‌پوشانی") : tr("No active overlap", "هم‌پوشانی فعالی وجود ندارد")}</p>
      <p>{tr("Indicative weekday windows use regional time zones. Instrument and venue trading hours can differ, including on holidays.", "ساعت‌های تقریبی روزهای کاری بر پایهٔ منطقهٔ زمانی است. ساعت نمادها و بازارها می‌تواند متفاوت باشد.")}</p>
      {expanded && <p>{tr("Session prices use available five-minute bars. Missing bars can leave figures unavailable or partial.", "قیمت‌های نشست از کندل‌های پنج‌دقیقه‌ای موجود استفاده می‌کنند.")}</p>}
    </div>
  </Panel>;
}

