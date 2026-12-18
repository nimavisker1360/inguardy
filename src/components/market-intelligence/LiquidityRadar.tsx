"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { bookMetrics } from "@/lib/market-intelligence/analytics";
import { isLiquidityScenario, isSimulationInstrument, liquidityEvents, observedLiquidityEvents, orderBookObservation, venuePricePrecision, type LiquidityEvent, type LiquidityMode, type LiquidityScenario } from "@/lib/market-intelligence/liquidity-observation";
import { adjacentReplayEvents, advanceReplay, demoLiquidityStatus, liquidityTime, replayStart, spreadDisplay } from "@/lib/market-intelligence/liquidity-radar";
import type { Mt5RadarSource } from "@/lib/market-intelligence/mt5-market";
import { scenarios, simulate, simulationInstruments, type SimulationInstrument } from "@/lib/market-intelligence/simulation";
import { demoWarning, frameMinutes, frames, marketPath, type Book, type Candle, type Frame } from "@/lib/market-intelligence/types";
import { ObservationForm, scenarioLabels } from "./LiquidityObservationForm";
import { MarketChart, type PriceBand } from "./MarketChart";
import { ReplayControls, ReplayGuide, type GuidePhase } from "./LiquidityRadarReplay";
import { LiquiditySourceStatus, useDemoExplanation, useLiquidityDemo } from "./LiquidityRadarSource";
import { Mt5LiquidityRadar } from "./Mt5LiquidityRadar";
import { Fullscreen, Panel, activeControl, control, muted, number, numeric, signed, useMarketLanguage } from "./shared";

const filters = ["All liquidity", "Bid only", "Ask only", "Large levels", "Historical liquidity"] as const;
const colors = { bid: "#1bcfa0", ask: "#fa6278" };
const quantityFormat = new Intl.NumberFormat("en", { maximumSignificantDigits: 12 });
const formatQuantity = (value: number | null) => value === null ? number(null) : quantityFormat.format(value);

const bookChartTime = (book: Book, seconds: number) => book.source.classification === "SYNTHETIC"
  ? book.source.timestamp / 1000 : Math.floor(book.source.timestamp / 1000 / seconds) * seconds;

function midpoint(book?: Book) {
  return book?.bids[0] && book.asks[0] ? (book.bids[0].price + book.asks[0].price) / 2 : undefined;
}

function demoCandles(books: Book[], frame: Frame) {
  const seconds = frameMinutes[frame] * 60;
  const buckets = new Map<number, Candle>();
  for (const book of books) {
    const close = midpoint(book);
    if (close === undefined) continue;
    const time = Math.floor(book.source.timestamp / 1000 / seconds) * seconds;
    const bar = buckets.get(time);
    if (bar) {
      bar.close = close;
      bar.high = Math.max(bar.high, close);
      bar.low = Math.min(bar.low, close);
    } else buckets.set(time, { time, open: close, high: close, low: close, close });
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

function buildHeatmap(books: Book[], filter: typeof filters[number], frame: Frame, precision: number, warning: string) {
  if (!books.length) return [];
  const history = filter === "Historical liquidity";
  const last = books.at(-1)!;
  const recentBooks = history ? books : [last];
  const max = Math.max(1, ...recentBooks.flatMap(book => [...book.bids, ...book.asks].map(level => level.quantity)));
  const visiblePrices = new Map<string, number>();
  const zones: PriceBand[] = [];
  const seconds = frameMinutes[frame] * 60;
  books.forEach((book, index) => {
    const currentPrices = new Set<string>();
    const from = bookChartTime(book, seconds);
    const next = books[index + 1];
    const to = next ? bookChartTime(next, seconds) : undefined;
    const mid = midpoint(book);
    for (const side of ["bid", "ask"] as const) {
      for (const level of side === "bid" ? book.bids : book.asks) {
        const key = side + "/" + level.price;
        currentPrices.add(key);
        if (!visiblePrices.has(key)) visiblePrices.set(key, book.source.timestamp);
        if (!history && book !== last) continue;
        if ((filter === "Bid only" && side === "ask") || (filter === "Ask only" && side === "bid") || (filter === "Large levels" && level.quantity < max * 0.65)) continue;
        if (history && from === to) continue;
        zones.push({
          from: history ? from : undefined, to: history ? to : undefined,
          low: level.price, high: level.price, color: colors[side], alpha: 0.08 + Math.min(level.quantity / max, 1) * 0.62,
          detail: [
            `${side.toUpperCase()} · ${number(level.price, precision)} · ${formatQuantity(level.quantity)} ${book.unit}`,
            `Distance from midpoint ${mid === undefined ? "—" : number(Math.abs(level.price - mid), precision)}`,
            `First observed ${liquidityTime(visiblePrices.get(key)!)} · Last updated ${liquidityTime(book.source.timestamp)}`,
            `${book.source.provider} · ${book.source.classification} · ${warning}`,
          ].join("\n"),
        });
      }
    }
    for (const key of visiblePrices.keys()) if (!currentPrices.has(key)) visiblePrices.delete(key);
  });
  return zones;
}

const labelClass = `grid min-w-0 gap-1 text-xs ${muted}`;
const emptyBooks: Book[] = [];
const demoFrames = frames.slice(0, 3);
export function LiquidityRadar({ simulation, demo, preferenceKey, initialSymbol, mt5Sources }: {
  simulation: boolean; demo: boolean; preferenceKey: string; initialSymbol?: string; mt5Sources: Mt5RadarSource[];
}) {
  const { tr } = useMarketLanguage();
  const [mode, setMode] = useState<LiquidityMode>(simulation ? "simulation" : "demo");
  const synthetic = simulation && mode === "simulation";
  const [realSource, setRealSource] = useState<"mt5" | "lmax">("mt5");
  const mt5 = !synthetic && (realSource === "mt5" || !demo);
  const [instrument, setInstrument] = useState<SimulationInstrument>(isSimulationInstrument(initialSymbol) ? initialSymbol : "EUR/USD");
  const [demoId, setDemoId] = useState("");
  const [exampleFrame, setExampleFrame] = useState<Frame>("1m");
  const [demoFrame, setDemoFrame] = useState<Frame>("1m");
  const frame = synthetic ? exampleFrame : demoFrame;
  const [scenario, setScenario] = useState<LiquidityScenario>("spread");
  const [position, setPosition] = useState<number>();
  const [selectedId, setSelectedId] = useState<string>();
  const [demoEventId, setDemoEventId] = useState<string>();
  const [speed, setSpeed] = useState(1);
  const [playback, setPlayback] = useState<"paused" | "replay" | "guide">("paused");
  const [guide, setGuide] = useState<GuidePhase>("ready");
  const [highlightRequest, setHighlightRequest] = useState(0);
  const [filter, setFilter] = useState<typeof filters[number]>("Historical liquidity");
  const [heatmap, setHeatmap] = useState(false);
  const [restored, setRestored] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLElement>(null);
  const preference = preferenceKey + ":liquidity-radar";
  const playing = synthetic && playback !== "paused";

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preference) ?? "{}");
      setMode(saved.mode === "demo" || !simulation ? "demo" : "simulation");
      if (frames.includes(saved.exampleFrame ?? saved.frame)) setExampleFrame(saved.exampleFrame ?? saved.frame);
      if (demoFrames.includes(saved.demoFrame ?? saved.frame)) setDemoFrame(saved.demoFrame ?? saved.frame);
      if (!initialSymbol && isSimulationInstrument(saved.instrument)) setInstrument(saved.instrument);
      if (isLiquidityScenario(saved.scenario)) setScenario(saved.scenario);
      if (typeof saved.demoId === "string") setDemoId(saved.demoId);
      setGuide(saved.guideSkipped ? "skipped" : "ready");
    } catch { /* Browser preferences are optional. */ }
    setRestored(true);
  }, [initialSymbol, preference, simulation]);

  const guideSkipped = guide === "skipped";
  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(preference, JSON.stringify({ mode, instrument, scenario, demoId, exampleFrame, demoFrame, guideSkipped }));
    } catch { /* Browser preferences are optional. */ }
  }, [demoFrame, demoId, exampleFrame, guideSkipped, instrument, mode, preference, restored, scenario]);

  const sequence = useMemo(() => simulate(instrument, scenario, exampleFrame), [instrument, scenario, exampleFrame]);
  const exampleBooks = useMemo(() => sequence.map(point => point.book), [sequence]);
  const examplePrecision = Math.log10(simulationInstruments[instrument].scale);
  const replayEvents = useMemo(() => observedLiquidityEvents(exampleBooks, exampleFrame, examplePrecision), [exampleBooks, exampleFrame, examplePrecision]);
  const start = replayStart(replayEvents, scenario === "spread" ? "spread" : undefined);
  const step = position ?? start;
  const last = sequence.length - 1;
  const { feed, archive, transport, retry } = useLiquidityDemo(restored && !synthetic && !mt5 && demo);
  const demoInstrument = feed.instruments.find(item => item.id === demoId) ?? feed.instruments.find(item => item.label === initialSymbol) ?? feed.instruments[0];
  const liveBook = feed.books.find(book => book.source.instrument === demoInstrument?.id);
  const demoHistory = demoInstrument ? archive[demoInstrument.id] ?? emptyBooks : emptyBooks;
  const sourceStatus = demo ? demoLiquidityStatus(feed, transport, liveBook) : "unavailable";
  const sourceExplanation = useDemoExplanation(sourceStatus, demo);
  const history = useMemo(() => synthetic ? exampleBooks.slice(0, step + 1) : demoHistory, [synthetic, exampleBooks, step, demoHistory]);
  const candles = useMemo(() => {
    if (synthetic) return sequence.slice(0, step + 1).map(point => point.candle);
    // An older two-sided snapshot can still show its historical price.
    const books = liveBook && liveBook.source.timestamp > (demoHistory.at(-1)?.source.timestamp ?? 0) ? [...demoHistory, liveBook] : demoHistory;
    return demoCandles(books, frame);
  }, [synthetic, sequence, step, demoHistory, liveBook, frame]);
  const precision = synthetic ? examplePrecision : venuePricePrecision(demoHistory, liveBook);
  const venueEvents = useMemo(() => {
    if (synthetic) return [];
    const times = new Set(candles.map(candle => candle.time));
    return observedLiquidityEvents(demoHistory, frame, precision).filter(event => times.has(event.chartTime));
  }, [candles, demoHistory, frame, precision, synthetic]);
  const events = synthetic ? replayEvents : venueEvents;
  const chosen = events.find(event => event.id === (synthetic ? selectedId : demoEventId));
  const historicalEvent = !synthetic && chosen;
  const currentBook = synthetic ? sequence[step].book
    : sourceStatus === "available" || sourceStatus === "partial" ? liveBook : undefined;
  const book = historicalEvent ? history[historicalEvent.index] : currentBook;
  const timestamp = book?.source.timestamp;
  const bookValues = orderBookObservation(book);
  const observedIndex = synthetic ? step : history.findLastIndex(snapshot => snapshot.source.timestamp === timestamp);
  const canCompare = Boolean(orderBookObservation(history[observedIndex - 1]));
  const highlighted = chosen ?? events.find(event => event.timestamp === timestamp);
  const seenEvents = synthetic ? replayEvents.filter(event => event.index <= step) : venueEvents;
  const recentEvents = seenEvents.slice(-8).reverse();
  const listedEvents = highlighted && !recentEvents.includes(highlighted) ? [...recentEvents, highlighted] : recentEvents;
  const { previous, next } = adjacentReplayEvents(replayEvents, step, synthetic ? highlighted : undefined);
  const analysisHistory = historicalEvent ? history.slice(0, historicalEvent.index + 1) : history;
  const warning = synthetic ? tr("Fictional data for learning.", "دادهٔ خیالی برای یادگیری.") : demoWarning;
  const bands = useMemo(() => heatmap ? buildHeatmap(analysisHistory, filter, frame, precision, warning) : [], [analysisHistory, filter, frame, precision, warning, heatmap]);
  const scalePrices = useMemo(() => {
    if (!heatmap) return [];
    const visible = filter === "Historical liquidity" ? analysisHistory.slice(-45) : analysisHistory.slice(-1);
    return visible.flatMap(item => [item.bids.at(-1)?.price, item.asks.at(-1)?.price]).filter((price): price is number => price !== undefined);
  }, [analysisHistory, filter, heatmap]);

  useEffect(() => {
    if (!playing || step >= last) return;
    const timer = window.setTimeout(() => {
      const result = advanceReplay(step, last, replayEvents, playback === "guide", false);
      setPosition(result.step);
      setSelectedId(result.event?.id);
      if (result.pause) {
        setPlayback("paused");
        if (playback === "guide") setGuide(result.event ? "event" : "complete");
      }
    }, 900 / speed);
    return () => window.clearTimeout(timer);
  }, [last, playback, playing, replayEvents, speed, step]);

  function pause() {
    setPlayback("paused");
    if (guide === "playing") setGuide("paused");
  }

  function seek(nextStep: number) {
    setPlayback("paused");
    if (guide !== "skipped") setGuide("paused");
    setPosition(nextStep);
    setSelectedId(undefined);
  }

  function resetReplay(phase: GuidePhase = guideSkipped ? "skipped" : "ready") {
    setPlayback("paused");
    setPosition(undefined);
    setSelectedId(undefined);
    setGuide(phase);
  }

  function playGuide() {
    const from = step === last ? start : step;
    if (!replayEvents.some(event => event.index > from)) {
      setPlayback("paused");
      setGuide("complete");
      return;
    }
    setPosition(from);
    setSelectedId(undefined);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const result = advanceReplay(from, last, replayEvents, true, true);
      setPosition(result.step);
      setSelectedId(result.event?.id);
      setPlayback("paused");
      setGuide(result.event ? "event" : "complete");
      return;
    }
    setPlayback("guide");
    setGuide("playing");
  }

  function inspect(event: LiquidityEvent) {
    pause();
    if (synthetic) {
      setPosition(event.index);
      setSelectedId(event.id);
      if (!guideSkipped) setGuide("event");
    } else setDemoEventId(event.id);
  }

  function showOnChart() {
    pause();
    setHighlightRequest(value => value + 1);
    chart.current?.focus({ preventScroll: true });
    chart.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }

  function changeMode(nextMode: LiquidityMode) {
    pause();
    setMode(nextMode);
  }

  const symbol = synthetic ? instrument : demoInstrument?.label;
  const priceLink = marketPath + "/chart" + (symbol ? "?symbol=" + encodeURIComponent(symbol) : "");
  const eventName = (event: LiquidityEvent) => tr(liquidityEvents[event.kind].title, liquidityEvents[event.kind].fa);
  const sampleTime = sequence[step].book.source.timestamp;
  const depthUnit = synthetic ? tr("simulated units", "واحد شبیه‌سازی") : book?.unit;
  const pipSize = synthetic ? simulationInstruments[instrument].pipSize : null;
  const asSpread = (value: number, withUnit = false) => {
    const spread = spreadDisplay(value, precision, pipSize);
    return number(spread.value, spread.digits) + (withUnit ? " " + (spread.unit === "pips" ? tr("pips", "پیپ") : tr("quote price units", "واحد قیمت مظنه")) : "");
  };
  const sideName = (side?: "bid" | "ask") => side === "bid" ? tr("Buy side", "سمت خرید") : tr("Sell side", "سمت فروش");
  function evidence(event: LiquidityEvent) {
    const format = event.kind === "spread" ? asSpread : event.kind === "imbalance" ? signed : formatQuantity;
    const before = format(event.before);
    const after = event.kind === "spread" ? asSpread(event.after, true) : format(event.after);
    return <>{event.side && <>{sideName(event.side)} · </>}<bdi dir="ltr" className={numeric}>{before} → {after}</bdi>{event.kind === "depth" && " " + depthUnit}</>;
  }

  const hasChart = candles.length > 0;
  const showInstrumentControls = synthetic || (!mt5 && feed.instruments.length > 0);
  const directSources = mt5Sources.filter(source => source.connection === "direct").length;
  const missing = tr("Unavailable", "ناموجود");
  const oneSided = bookValues?.spread === null;
  const summaryTitle = highlighted ? eventName(highlighted) : oneSided ? tr("Quotes on one side", "مظنه‌های یک سمت")
    : bookValues ? tr("No flagged event at this point", "در این نقطه رخدادی ثبت نشده است")
      : tr("Order-book analysis unavailable", "تحلیل دفتر سفارش در دسترس نیست");
  const summaryText = highlighted ? tr(liquidityEvents[highlighted.kind].impact, liquidityEvents[highlighted.kind].impactFa)
    : oneSided ? sourceExplanation
    : bookValues ? canCompare
      ? tr("No event threshold was reached between these snapshots. Explore other points on the chart or with the replay controls.", "بین این نماها هیچ تغییری به آستانهٔ رخداد نرسید. نقاط دیگر را روی نمودار یا با کنترل‌های بازپخش بررسی کنید.")
      : tr("A change needs two comparable snapshots. Continue exploring as more snapshots become available.", "برای تشخیص تغییر دو نمای قابل مقایسه لازم است. با دریافت نماهای بیشتر، بررسی را ادامه دهید.")
    : sourceExplanation;
  const depthValue = (side: "bid" | "ask") => bookValues && book?.[side === "bid" ? "bids" : "asks"].length ? formatQuantity(bookValues[side]) : missing;

  return <div ref={workspace} className="market-workspace market-radar min-w-0 space-y-3">
    <header className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)] px-4 py-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-[27px]">{tr("Liquidity Radar", "رادار نقدینگی")}</h1>
        <p className={"mt-1 max-w-2xl text-sm leading-5 " + muted}>{tr("Explore changes in spread and displayed order-book depth, and see what they mean on the chart.", "تغییرات اسپرد و عمق نمایش‌داده‌شدهٔ دفتر سفارش و معنای آن‌ها را روی نمودار بررسی کنید.")}</p>
      </div>
      <Link href={marketPath} className={control}>{tr("Market Overview", "نمای کلی بازار")}<ArrowUpRight size={14} aria-hidden="true" /></Link>
    </header>

    {!mt5 && <LiquiditySourceStatus simulation={synthetic} demo={demo} status={sourceStatus} symbol={symbol}
      time={synthetic ? sampleTime : liveBook?.source.timestamp ?? demoHistory.at(-1)?.source.timestamp} />}

    <Panel className={showInstrumentControls ? "xl:grid xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]" : ""}>
      <div role="group" aria-label={tr("Choose a data mode", "انتخاب حالت داده")} className="grid gap-2 p-3 sm:grid-cols-2">
        {simulation && <button type="button" aria-pressed={synthetic} className={modeClass(synthetic)} onClick={() => changeMode("simulation")}>
          <span className="block text-sm font-semibold">{tr("Try an educational example", "یک نمونهٔ آموزشی را امتحان کنید")}</span>
          <span className={"mt-0.5 block text-xs " + muted}>{tr("Explore a guided example. No connection required.", "یک نمونهٔ راهنمادار را بررسی کنید. اتصال لازم نیست.")}</span>
        </button>}
        <button type="button" aria-pressed={!synthetic} className={modeClass(!synthetic)} onClick={() => changeMode("demo")}>
          <span className="block text-sm font-semibold">{tr("Use real market data", "استفاده از دادهٔ واقعی بازار")}</span>
          <span className={"mt-0.5 block text-xs " + muted}>{directSources
            ? tr(`${directSources} direct MT5 ${directSources === 1 ? "account" : "accounts"} to check.`, `${directSources} حساب مستقیم MT5 برای بررسی.`)
            : demo ? tr("LMAX Demo available. No active direct MT5 connection.", "LMAX Demo در دسترس است. اتصال مستقیم فعال MT5 وجود ندارد.")
              : tr("No active direct MT5 connection. Check your sources.", "اتصال مستقیم فعال MT5 وجود ندارد. منابع خود را بررسی کنید.")}</span>
        </button>
      </div>
      {showInstrumentControls && <div className="flex flex-wrap items-end gap-x-3 gap-y-2 border-t border-[var(--mi-border)] px-3 py-2 xl:items-center xl:border-s xl:border-t-0">
        {synthetic ? <>
          <label className={labelClass}>{tr("Educational scenario", "سناریوی آموزشی")}
            <select className={control} value={scenario} onChange={event => { setScenario(event.target.value as LiquidityScenario); resetReplay(); }}>
              {scenarios.map(item => <option key={item.id} value={item.id}>{tr(item.name, scenarioLabels[item.id])}</option>)}
            </select>
          </label>
          <label className={labelClass}>{tr("Example symbol", "نماد نمونه")}
            <select className={control} value={instrument} onChange={event => { setInstrument(event.target.value as SimulationInstrument); resetReplay(); }}>
              {Object.keys(simulationInstruments).map(item => <option key={item}>{item}</option>)}
            </select>
          </label>
        </> : <label className={labelClass}>{tr("Venue instrument", "نماد بازار")}
          <select className={control} value={demoInstrument?.id} onChange={event => { setDemoId(event.target.value); setDemoEventId(undefined); }}>
            {feed.instruments.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </label>}
        <label className={labelClass}>{tr("Timeframe", "بازهٔ زمانی")}
          <select className={control} value={frame} onChange={event => {
            const value = event.target.value as Frame;
            if (synthetic) { setExampleFrame(value); resetReplay(); }
            else { setDemoFrame(value); setDemoEventId(undefined); }
          }}>{(synthetic ? frames : demoFrames).map(value => <option key={value}>{value}</option>)}</select>
        </label>
      </div>}
    </Panel>

    <a className={control+" w-fit"} href="/dashboard/backtest/history">Historical OHLC · Structure replay</a>
    {!synthetic && demo && <label className={labelClass + " w-fit"}>{tr("Real-data source", "منبع دادهٔ واقعی")}
      <select className={control} value={realSource} onChange={event => setRealSource(event.target.value === "lmax" ? "lmax" : "mt5")}>
        <option value="mt5">MetaTrader 5</option><option value="lmax">LMAX Demo</option>
      </select>
    </label>}
    {mt5 ? <Mt5LiquidityRadar sources={mt5Sources} workspace={workspace} onExample={simulation ? () => changeMode("simulation") : undefined} /> : <>

    <Panel className="market-radar-summary">
      <div className={"grid items-start gap-3 p-3 sm:p-4 " + (synthetic ? guideSkipped ? "lg:grid-cols-[minmax(0,1fr)_auto]" : "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : "")}>
        <div className="min-w-0 space-y-1.5">
          <h2 className={"text-xs font-semibold " + muted}>{tr("What changed?", "چه چیزی تغییر کرد؟")}</h2>
          <h3 className="text-lg font-semibold leading-tight">{summaryTitle}</h3>
          <p className={"max-w-2xl text-sm leading-5 " + muted}>{summaryText}</p>
          {highlighted && <p className="text-xs font-semibold">{evidence(highlighted)}</p>}
          {historicalEvent && <p className={"text-xs " + muted}>{tr("Historical event", "رخداد تاریخی")} · <bdi>{liquidityTime(historicalEvent.timestamp)}</bdi></p>}
          {!synthetic && demo && <p className={"text-xs " + muted}>{tr("LMAX Demo covers displayed orders on its demo venue. Verified order-book data is unavailable.", "LMAX Demo سفارش‌های نمایش‌داده‌شده در بازار آزمایشی را پوشش می‌دهد. دادهٔ تأییدشدهٔ دفتر سفارش در دسترس نیست.")}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            {hasChart && <button type="button" className={control + " " + activeControl} onClick={showOnChart}>
              {highlighted ? tr("Show on chart", "نمایش روی نمودار") : tr("View chart", "مشاهدهٔ نمودار")}<ArrowDown size={14} aria-hidden="true" />
            </button>}
            {!synthetic && <>
              {simulation && !bookValues && <button type="button" className={control + " " + activeControl} onClick={() => changeMode("simulation")}>{tr("Open educational example", "باز کردن نمونهٔ آموزشی")}</button>}
              <Link href={priceLink} className={control}>{tr("Open market price chart", "باز کردن نمودار قیمت بازار")}<ArrowUpRight size={14} aria-hidden="true" /></Link>
              {demo && (sourceStatus === "error" || sourceStatus === "unavailable" || sourceStatus === "disconnected") &&
                <button type="button" className={control} onClick={retry}>{tr("Retry feed", "تلاش دوباره برای دریافت داده")}</button>}
            </>}
          </div>
        </div>
        {synthetic && <ReplayGuide phase={guide} event={highlighted} hasNext={Boolean(next)} play={playGuide} pause={pause}
          skip={() => { pause(); setGuide("skipped"); }} restart={() => resetReplay("ready")} />}
      </div>
    </Panel>

    {hasChart && <section ref={chart} tabIndex={-1} aria-label={tr("Price chart", "نمودار قیمت")} className="market-radar-chart min-w-0">
      <Panel title={tr("Price chart", "نمودار قیمت")} aside={<Fullscreen target={workspace} />}>
        {synthetic && <ReplayControls step={step} total={sequence.length} time={sampleTime} playing={playing} speed={speed} changeSpeed={setSpeed}
          seek={seek} previous={previous && (() => inspect(previous))} next={next && (() => inspect(next))}
          toggle={() => {
            if (playing) return pause();
            if (step === last) setPosition(0);
            setSelectedId(undefined);
            if (!guideSkipped) setGuide("paused");
            setPlayback("replay");
          }} />}
        <MarketChart candles={candles} bands={bands} precision={precision} fitKey={mode + symbol + scenario + frame}
          follow={playing} scalePrices={scalePrices} highlightedTime={highlighted?.chartTime} highlightRequest={highlightRequest}
          heatmapHelp={bands.length ? tr("Use Up or Down to read visible heatmap levels. You can also tap a level on the chart.", "برای خواندن سطوح نقشهٔ حرارتی از کلیدهای بالا یا پایین استفاده کنید یا یک سطح را لمس کنید.") : undefined}
          badge={synthetic ? tr("Fictional prices", "قیمت‌های خیالی") : "LMAX Demo"} height="h-[270px] sm:h-[370px]" />
        <p className={"border-t border-[var(--mi-border)] px-3 py-2 text-xs " + muted}>
          {highlighted ? <>{eventName(highlighted)} · <bdi>{liquidityTime(highlighted.timestamp)}</bdi></>
            : synthetic ? tr("Fictional prices through the selected replay step.", "قیمت‌های خیالی تا گام انتخاب‌شدهٔ بازپخش.")
            : tr("Candles show historical midpoints between LMAX Demo buy and sell quotes observed in this session.", "کندل‌ها میانگین مظنه‌های خرید و فروش ثبت‌شدهٔ LMAX Demo را در این نشست نشان می‌دهند.")}</p>
      </Panel>
    </section>}

    {(hasChart || bookValues) && <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section aria-label={tr("Liquidity metrics", "معیارهای نقدینگی")} className="grid min-w-0 gap-2 sm:grid-cols-3">
        <RadarMetric label={tr("Spread", "اسپرد")} value={bookValues?.spread != null ? asSpread(bookValues.spread, true) : missing}
          detail={tr("The price gap between the best buy and sell quotes.", "فاصلهٔ قیمت بین بهترین مظنه‌های خرید و فروش.")}
          help={tr("An immediate order can cross this gap. The spread uses pips when the instrument defines a pip size, or the original quote price units.", "سفارش فوری می‌تواند از این فاصله عبور کند. اگر نماد اندازهٔ پیپ مشخصی داشته باشد، اسپرد با پیپ و در غیر این صورت با واحد قیمت مظنه نمایش داده می‌شود.")} />
        <RadarMetric label={tr("Displayed buy / sell depth", "عمق نمایش‌داده‌شدهٔ خرید / فروش")}
          value={<><bdi>{depthValue("bid")}</bdi> / <bdi>{depthValue("ask")}</bdi>{bookValues && depthUnit && <span className="block text-xs">{depthUnit}</span>}</>}
          detail={tr("Quantity shown on each side of this order book.", "حجم نمایش‌داده‌شده در هر سمت این دفتر سفارش.")}
          help={tr("These totals cover the price levels available from this source. Orders outside those levels or on other venues are outside its view.", "این مجموع فقط سطوح قیمتی موجود در این منبع را پوشش می‌دهد. سفارش‌های خارج از این سطوح یا بازارهای دیگر در این نما دیده نمی‌شوند.")} />
        <RadarMetric label={tr("Order-book balance", "تعادل دفتر سفارش")} value={bookValues?.spread != null ? signed(bookValues.imbalance * 100) : missing}
          detail={tr("How displayed size is split between buyers and sellers.", "سهم خریداران و فروشندگان از حجم نمایش‌داده‌شده.")}
          help={tr("Positive values show more buy depth and negative values show more sell depth. The percentage is the difference divided by total displayed depth. It describes this snapshot.", "عدد مثبت حجم خرید و عدد منفی حجم فروش بیشتری را نشان می‌دهد. درصد از تقسیم اختلاف حجم دو سمت بر مجموع حجم نمایش‌داده‌شده به دست می‌آید و همین نما را توصیف می‌کند.")} />
      </section>

      <Panel title={tr("Liquidity events", "رخدادهای نقدینگی")} aside={historicalEvent && <button type="button" className={control} onClick={() => setDemoEventId(undefined)}>{tr("Latest snapshot", "آخرین نما")}</button>}>
        {listedEvents.length > 0 ? <ul className="max-h-52 divide-y divide-[var(--mi-border)] overflow-y-auto">
          {listedEvents.map(event => <li key={event.id}><button type="button" aria-pressed={event.id === highlighted?.id}
            className={"block w-full space-y-1 border-s-2 px-3 py-2 text-start hover:bg-[var(--mi-soft)] focus-visible:outline-offset-[-2px] " + (event.id === highlighted?.id ? "border-[var(--mi-accent)] bg-[var(--mi-cyan)]" : "border-transparent")}
            onClick={() => inspect(event)}>
            <strong className="block text-sm">{eventName(event)}{event.side && " · " + sideName(event.side)}</strong>
            <time className={"block text-xs " + muted} dir="ltr" dateTime={new Date(event.timestamp).toISOString()}>{liquidityTime(event.timestamp)}</time>
          </button></li>)}
        </ul> : <p className={"p-3 text-sm " + muted}>{synthetic ? tr("No flagged events through this replay step. Play or seek forward to compare more snapshots.", "تا این گام رخدادی ثبت نشده است. برای مقایسهٔ نماهای بیشتر پخش کنید یا جلو بروید.")
          : tr("No flagged events in the observed range. Events appear when comparable snapshots trigger a threshold.", "در بازهٔ مشاهده‌شده رخدادی ثبت نشده است. رخدادها پس از عبور نماهای قابل مقایسه از آستانه ظاهر می‌شوند.")}</p>}
      </Panel>
    </div>}

    {(hasChart || bookValues) && <details className="rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)]">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{tr("Advanced details", "جزئیات پیشرفته")}</summary>
      <div className="space-y-3 border-t border-[var(--mi-border)] p-3">
        <p className={"text-xs leading-5 " + muted}>
          {synthetic ? tr("Inguardy Simulation generates these quotes and quantities from the chosen scenario.", "شبیه‌ساز Inguardy این مظنه‌ها و حجم‌ها را از سناریوی انتخاب‌شده تولید می‌کند.") : warning}{" "}
          {tr("Spread uses the best displayed bid and ask. Depth totals use the available levels from this source.", "اسپرد از بهترین مظنهٔ نمایش‌داده‌شدهٔ خرید و فروش به دست می‌آید. مجموع عمق از سطوح موجود در همین منبع استفاده می‌کند.")}
        </p>
        {hasChart && bookValues && <div className="flex flex-wrap items-center gap-3">
          <label className={"flex min-h-9 items-center gap-2 text-xs " + muted}>
            <input type="checkbox" checked={heatmap} onChange={event => setHeatmap(event.target.checked)} />{tr("Show order-book heatmap", "نمایش نقشهٔ حرارتی دفتر سفارش")}
          </label>
          {heatmap && <select className={control} aria-label={tr("Liquidity filter", "فیلتر نقدینگی")} value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
            {filters.map(value => <option key={value}>{value}</option>)}
          </select>}
        </div>}
        {book && bookValues ? <div className="grid gap-3 lg:grid-cols-2">
          <Panel title={tr("Order book", "دفتر سفارش‌ها")}><OrderBook key={mode + book.source.instrument} book={book} precision={precision} /></Panel>
          <div className="min-w-0 space-y-3">
            <Panel title={tr("Cumulative displayed depth", "عمق تجمعی نمایش‌داده‌شده")}><Depth book={book} /></Panel>
            <Panel title={tr("Recent spread and balance", "اسپرد و تعادل اخیر")}><Recent history={analysisHistory} spread={bookValues.spread} imbalance={bookValues.spread === null ? null : bookValues.imbalance} precision={precision} /></Panel>
          </div>
        </div> : <p className={"text-sm " + muted}>{tr("Select an earlier event with depth or wait for a usable snapshot to inspect the order book.", "رخداد قبلی دارای عمق را انتخاب کنید یا برای بررسی دفتر سفارش منتظر نمای معتبر بمانید.")}</p>}
      </div>
    </details>}

    <ObservationForm candidate={bookValues && symbol && timestamp !== undefined ? {
      mode, symbol, scenario: synthetic ? scenario : null, timestamp, frame,
      event: highlighted ? { kind: highlighted.kind, side: highlighted.side } : null,
    } : null} onStart={pause} />
    </>}
  </div>;
}

function modeClass(selected: boolean) {
  return "min-w-0 rounded-lg border px-3 py-2 text-start hover:border-[var(--mi-accent)] " +
    (selected ? "border-[var(--mi-accent)] bg-[var(--mi-cyan)]" : "border-[var(--mi-border)] bg-[var(--mi-soft)]");
}

function RadarMetric({ label, value, detail, help }: { label: string; value: ReactNode; detail: string; help: string }) {
  const { tr } = useMarketLanguage();
  return <section className="min-w-0 rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)] p-3">
    <h3 className={"text-xs font-semibold " + muted}>{label}</h3>
    <p className="mt-1 break-words text-base font-semibold tabular-nums">{value}</p>
    <p className={"mt-1 text-xs leading-5 " + muted}>{detail}</p>
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer py-1 font-semibold text-[var(--mi-accent)]">{tr("What does this mean?", "این معیار چه معنایی دارد؟")}<span className="sr-only"> {label}</span></summary>
      <p className={"mt-1 leading-5 " + muted}>{help}</p>
    </details>
  </section>;
}


function OrderBook({ book, precision }: { book: Book; precision: number }) {
  const { tr } = useMarketLanguage();
  const [expanded, setExpanded] = useState(false);
  const tableId = useId();
  const scroll = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLTableRowElement>(null);
  const compactLimit = 7;
  const expandable = Math.max(book.bids.length, book.asks.length) > compactLimit;
  const fullDepth = expanded && expandable;
  const displayed = fullDepth ? book : { bids: book.bids.slice(0, compactLimit), asks: book.asks.slice(0, compactLimit) };
  const visible = bookMetrics(displayed);
  const totals = fullDepth ? visible : bookMetrics(book);
  const maxQuantity = Math.max(1, visible.largestBid?.quantity ?? 0, visible.largestAsk?.quantity ?? 0);
  useEffect(() => {
    if (fullDepth && scroll.current && current.current) {
      scroll.current.scrollTop = current.current.offsetTop - scroll.current.clientHeight / 2;
    }
  }, [fullDepth]);

  function side(levels: Book["bids"], kind: "bid" | "ask") {
    let cumulative = 0;
    const rows = levels.map(level => ({ ...level, cumulative: cumulative += level.quantity }));
    return (kind === "ask" ? rows.reverse() : rows).map(level => <tr key={kind + level.price}>
      <td className="relative overflow-hidden px-3 py-1"><span className="absolute inset-y-0 start-0 opacity-15" style={{ width: level.quantity / maxQuantity * 100 + "%", backgroundColor: colors[kind] }} />
        <span className={"relative " + (kind === "bid" ? "text-[var(--mi-positive)]" : "text-[var(--mi-negative)]")}>{number(level.price, precision)}</span></td>
      <td className="px-2 py-1 text-end">{formatQuantity(level.quantity)}{level.quantity === maxQuantity && <span aria-label={tr("Largest visible level", "بزرگ‌ترین سطح نمایش‌داده‌شده")}> •</span>}</td>
      <td className={`px-3 py-1 text-end ${muted}`}>{formatQuantity(level.cumulative)}</td>
    </tr>);
  }
  const counts = tr("Showing " + (displayed.bids.length + displayed.asks.length) + " of " + (book.bids.length + book.asks.length) + " price levels",
    "نمایش " + (displayed.bids.length + displayed.asks.length) + " از " + (book.bids.length + book.asks.length) + " سطح قیمت");
  return <>
    <div className="space-y-2 border-b border-[var(--mi-border)] px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{counts}</p>
        {expandable && <button type="button" className={control} aria-expanded={fullDepth} aria-controls={tableId} onClick={() => setExpanded(!fullDepth)}>
          {fullDepth ? tr("Show compact view", "نمایش فشرده") : tr("Show full depth", "نمایش عمق کامل")}
        </button>}
      </div>
      <dl className={`grid grid-cols-2 gap-2 ${muted}`}>
        {([
          [tr("Bid", "خرید"), displayed.bids.length, book.bids.length, visible.bid, totals.bid],
          [tr("Ask", "فروش"), displayed.asks.length, book.asks.length, visible.ask, totals.ask],
        ] as const).map(([name, shown, count, shownQuantity, totalQuantity]) => <div key={name} className="min-w-0 rounded-md bg-[var(--mi-soft)] p-2">
          <dt className="font-semibold text-[var(--mi-text)]">{name} · {shown}/{count} {tr("levels", "سطح")}</dt>
          <dd className="mt-1 break-words text-[11px]">{tr("Visible qty", "حجم قابل مشاهده")} <span className={numeric}>{formatQuantity(shown ? shownQuantity : null)}</span></dd>
          <dd className="break-words text-[11px]">{tr("Snapshot qty", "حجم کل نما")} <span className={numeric}>{formatQuantity(count ? totalQuantity : null)}</span></dd>
        </div>)}
      </dl>
      <p className={`text-[11px] leading-4 ${muted}`}>{tr("Visible quantity sums the listed rows. Snapshot quantity and imbalance use every available level.", "حجم قابل مشاهده جمع ردیف‌های جدول است. حجم کل نما و عدم تعادل همهٔ سطوح موجود را در بر می‌گیرند.")}</p>
    </div>
    <div ref={scroll} id={tableId} className={`relative ${fullDepth ? "max-h-[min(28rem,60dvh)] overflow-auto" : "overflow-x-auto"}`}
      tabIndex={fullDepth ? 0 : undefined} role={fullDepth ? "region" : undefined} aria-label={fullDepth ? tr("Full depth rows", "ردیف‌های عمق کامل") : undefined}>
        <table dir="ltr" aria-label={tr("Order book price levels", "سطوح قیمت دفتر سفارش")} className={`market-order-book w-full text-xs ${numeric}`}>
          <thead className="sticky top-0 z-10 bg-[var(--mi-card)]"><tr className={`border-b border-[var(--mi-border)] ${muted}`}>
            <th scope="col" className="px-3 py-2 text-start">{tr("Price", "قیمت")}</th>
            <th scope="col" className="px-2 py-2 text-end">{tr("Quantity", "حجم")}</th>
            <th scope="col" className="px-3 py-2 text-end">{tr("Cumulative", "تجمعی")}</th>
          </tr></thead>
          <tbody>
            <tr><th colSpan={3} className="px-3 py-1 text-start text-[10px] text-[var(--mi-negative)]">{tr("ASK ORDERS", "سفارش‌های فروش")}</th></tr>
            {side(displayed.asks, "ask")}
            <tr ref={current} className="border-y border-[var(--mi-border)] bg-[var(--mi-soft)]"><th scope="row" colSpan={2} className="px-3 py-2 text-start text-[11px]">{tr("QUOTE MIDPOINT", "میانگین قیمت خرید و فروش")}</th><td className="px-3 py-2 text-end font-semibold">{number(midpoint(book), precision)}</td></tr>
            <tr><th colSpan={3} className="px-3 py-1 text-start text-[10px] text-[var(--mi-positive)]">{tr("BID ORDERS", "سفارش‌های خرید")}</th></tr>
            {side(displayed.bids, "bid")}
          </tbody>
        </table>
    </div>
  </>;
}

function Depth({ book }: { book: Book }) {
  const { tr } = useMarketLanguage();
  const { bid, ask } = bookMetrics(book);
  const scale = Math.max(1, bid, ask);
  const chart = (levels: Book["bids"], side: "bid" | "ask") => {
    let cumulative = 0;
    const bars = levels.map(level => ({ ...level, total: cumulative += level.quantity }));
    return (side === "bid" ? bars.reverse() : bars).map(level => <div key={level.price} className="min-w-0 flex-1" style={{ height: level.total / scale * 100 + "%", backgroundColor: colors[side], opacity: 0.6 }} />);
  };
  return <div dir="ltr" className="p-4">
    <div className="market-grid flex h-24 items-end gap-px rounded" role="img" aria-label={tr("Cumulative depth increases away from the best buy and sell quotes", "عمق تجمعی با فاصله از بهترین مظنه‌های خرید و فروش افزایش می‌یابد")}>{chart(book.bids, "bid")}<div className="h-full w-px bg-[var(--mi-muted)]" />{chart(book.asks, "ask")}</div>
    <div className={`mt-2 flex flex-wrap justify-between gap-1 text-xs ${muted}`}>
      <span>{tr("Buy", "خرید")} · {formatQuantity(book.bids.length ? bid : null)}</span><span>{tr("Sell", "فروش")} · {formatQuantity(book.asks.length ? ask : null)}</span>
    </div>
  </div>;
}
function Recent({ history, spread, imbalance, precision }: { history: Book[]; spread: number | null; imbalance: number | null; precision: number }) {
  const { tr } = useMarketLanguage();
  const recent = history.slice(-48).map(book => ({ timestamp: book.source.timestamp, metrics: orderBookObservation(book) }));
  const max = Math.max(0.00000001, ...recent.map(item => item.metrics?.spread ?? 0));
  const historyLabel = tr("Recent snapshots", "نماهای اخیر");
  return <div className="space-y-2 p-3">
    <div className={`flex flex-wrap gap-x-3 text-xs ${muted}`}>
      <span>{tr("Spread", "اسپرد")} · {number(spread, precision)} {tr("quote price units", "واحد قیمت مظنه")}</span>
      <span>{tr("Balance", "تعادل")} · {signed(imbalance == null ? null : imbalance * 100)}</span>
    </div>
    <div dir="ltr" className="market-grid flex h-10 items-end gap-px" aria-hidden="true">
      {recent.map(({ timestamp, metrics }) => <div className="flex-1 rounded-t-sm bg-[var(--mi-accent)] opacity-65" key={timestamp} style={{ height: (metrics?.spread ?? 0) / max * 100 + "%" }} />)}
    </div>
    <div tabIndex={0} role="region" aria-label={historyLabel} className="max-h-44 overflow-auto">
      <table aria-label={historyLabel} className="w-full text-xs tabular-nums">
        <thead className="sticky top-0 bg-[var(--mi-card)]"><tr className="border-b border-[var(--mi-border)]">
          <th scope="col" className="p-2 text-start">{tr("Snapshot time", "زمان نما")}</th>
          <th scope="col" className="p-2 text-end">{tr("Spread", "اسپرد")}</th>
          <th scope="col" className="p-2 text-end">{tr("Balance", "تعادل")}</th>
        </tr></thead>
        <tbody>{recent.toReversed().map(({ timestamp, metrics }) => <tr key={timestamp} className="border-b border-[var(--mi-border)]">
          <td className="p-2"><time dir="ltr" dateTime={new Date(timestamp).toISOString()}>{liquidityTime(timestamp)}</time></td>
          <td className="p-2 text-end">{number(metrics?.spread, precision)}</td>
          <td className="p-2 text-end">{signed(metrics?.spread != null ? metrics.imbalance * 100 : null)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}

