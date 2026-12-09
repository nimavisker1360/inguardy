"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, NotebookPen, Pause, Play, Radio, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { bookMetrics } from "@/lib/market-intelligence/analytics";
import { isLiquidityScenario, isSimulationInstrument, liquidityEvents, liquiditySourceLabel, liquiditySourceNames, observationNoteLimit, observedLiquidityEvents, orderBookObservation, venuePricePrecision, type JournalLiquidityObservation, type LiquidityEvent, type LiquidityMode, type LiquidityScenario } from "@/lib/market-intelligence/liquidity-observation";
import { initialStep, scenarios, simulate, simulationInstruments, type SimulationInstrument } from "@/lib/market-intelligence/simulation";
import { demoWarning, frameMinutes, frames, marketPath, type Book, type Candle, type DemoFeed, type Frame } from "@/lib/market-intelligence/types";
import { MarketChart, type PriceBand } from "./MarketChart";
import { Empty, Fullscreen, Metric, Panel, activeControl, control, muted, number, numeric, signed, useMarketLanguage } from "./shared";

const filters = ["All liquidity", "Bid only", "Ask only", "Large levels", "Historical liquidity"] as const;
const demoFrames = frames.slice(0, 3);
const colors = { bid: "#1bcfa0", ask: "#fa6278" };
const emptyFeed: DemoFeed = { status: "Connecting", books: [], instruments: [] };
const emptyBooks: Book[] = [];
const stamp = (time: number) => new Date(time).toISOString().slice(0, 19).replace("T", " ") + " UTC";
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
            `${side.toUpperCase()} · ${number(level.price, precision)} · ${number(level.quantity, 2)} ${book.unit}`,
            `Distance from midpoint ${mid === undefined ? "—" : number(Math.abs(level.price - mid), precision)}`,
            `First observed ${stamp(visiblePrices.get(key)!)} · Last updated ${stamp(book.source.timestamp)}`,
            `${book.source.provider} · ${book.source.classification} · ${warning}`,
          ].join("\n"),
        });
      }
    }
    for (const key of visiblePrices.keys()) if (!currentPrices.has(key)) visiblePrices.delete(key);
  });
  return zones;
}

export function LiquidityRadar({ simulation, demo, preferenceKey, initialSymbol }: {
  simulation: boolean; demo: boolean; preferenceKey: string; initialSymbol?: string;
}) {
  const { language, tr } = useMarketLanguage();
  const defaultMode = simulation ? "simulation" : "demo";
  const defaultSymbol = isSimulationInstrument(initialSymbol) ? initialSymbol : "EUR/USD";
  const [mode, setMode] = useState<LiquidityMode>(defaultMode);
  const [instrument, setInstrument] = useState<SimulationInstrument>(defaultSymbol);
  const [demoId, setDemoId] = useState("");
  const [frame, setFrame] = useState<Frame>("1m");
  const [scenarioId, setScenarioId] = useState<LiquidityScenario>("spread");
  const [step, setStep] = useState(scenarioStart("spread"));
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [filter, setFilter] = useState<typeof filters[number]>("Historical liquidity");
  const [heatmap, setHeatmap] = useState(false);
  const [feed, setFeed] = useState<DemoFeed>(emptyFeed);
  const [archive, setArchive] = useState<Record<string, Book[]>>({});
  const [restored, setRestored] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLElement>(null);
  const priceChart = useRef<HTMLDivElement>(null);
  const preference = preferenceKey + ":liquidity-radar";
  const synthetic = mode === "simulation";
  const sourceLabel = liquiditySourceLabel(mode, language === "fa");
  const warning = synthetic ? sourceLabel : demoWarning;
  const scenario = scenarios.find(item => item.id === scenarioId)!;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preference) ?? "{}");
      const restoredMode = saved.mode === "demo" && demo ? "demo" : defaultMode;
      setMode(restoredMode);
      if (saved.mode === restoredMode && (restoredMode === "simulation" ? frames : demoFrames).includes(saved.frame)) setFrame(saved.frame);
      if (!initialSymbol && isSimulationInstrument(saved.instrument)) setInstrument(saved.instrument);
      if (isLiquidityScenario(saved.scenario)) {
        setScenarioId(saved.scenario);
        setStep(scenarioStart(saved.scenario));
      }
      if (typeof saved.demoId === "string") setDemoId(saved.demoId);
    } catch { /* Browser preferences are optional. */ }
    setRestored(true);
  }, [defaultMode, demo, initialSymbol, preference]);

  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(preference, JSON.stringify({ mode, instrument, scenario: scenarioId, demoId, frame }));
    } catch { /* Browser preferences are optional. */ }
  }, [demoId, frame, instrument, mode, preference, restored, scenarioId]);

  const sequence = useMemo(() => simulate(instrument, scenarioId, frame), [instrument, scenarioId, frame]);
  const demoInstrument = feed.instruments.find(item => item.id === demoId) ?? feed.instruments.find(item => item.label === initialSymbol) ?? feed.instruments[0];
  const selectedDemoId = demoInstrument?.id;
  const liveBook = feed.books.find(book => book.source.instrument === selectedDemoId);
  const demoHistory = selectedDemoId ? archive[selectedDemoId] ?? emptyBooks : emptyBooks;
  const history = useMemo(() => synthetic ? sequence.slice(0, step + 1).map(item => item.book) : demoHistory, [synthetic, sequence, step, demoHistory]);
  const candles = useMemo(() => synthetic ? sequence.slice(0, step + 1).map(item => item.candle) : demoCandles(demoHistory, frame), [synthetic, sequence, step, demoHistory, frame]);
  const precision = synthetic ? Math.log10(simulationInstruments[instrument].scale) : venuePricePrecision(demoHistory, liveBook);
  const availableEvents = useMemo(() => {
    const times = new Set(candles.map(candle => candle.time));
    return observedLiquidityEvents(history, frame, precision).filter(event => times.has(event.chartTime));
  }, [candles, frame, history, precision]);
  const activeEvent = availableEvents.find(event => event.id === selectedId);
  const book = synthetic ? sequence[step].book : activeEvent ? history[activeEvent.index] : liveBook;
  const timestamp = book?.source.timestamp;
  const bookValues = orderBookObservation(book);
  const observedIndex = synthetic ? step : activeEvent?.index ?? history.findLastIndex(snapshot => snapshot.source.timestamp === timestamp);
  const hasComparison = Boolean(orderBookObservation(history[observedIndex - 1]));
  const currentEvents = availableEvents.filter(event => event.timestamp === timestamp);
  const highlighted = activeEvent ?? currentEvents[0];
  const recentEvents = availableEvents.slice(-8).reverse();
  const listedEvents = activeEvent && !recentEvents.includes(activeEvent) ? [...recentEvents, activeEvent] : recentEvents;
  const bands = useMemo(() => heatmap ? buildHeatmap(history, filter, frame, precision, warning) : [], [history, filter, frame, precision, warning, heatmap]);
  const scalePrices = useMemo(() => {
    if (!heatmap) return [];
    const visible = filter === "Historical liquidity" ? history.slice(-45) : history.slice(-1);
    return visible.flatMap(item => [item.bids.at(-1)?.price, item.asks.at(-1)?.price]).filter((price): price is number => price !== undefined);
  }, [history, filter, heatmap]);

  useEffect(() => {
    if (!restored || synthetic || !demo) return;
    const stream = new EventSource("/api/market-intelligence/demo");
    stream.onmessage = ({ data }) => {
      try {
        const next = JSON.parse(data) as DemoFeed;
        setFeed(next);
        setArchive(previous => {
          const result = { ...previous };
          for (const snapshot of next.books) {
            const id = snapshot.source.instrument;
            const recent = result[id] ?? [];
            if (snapshot.source.freshness === "current" && snapshot.source.timestamp > (recent.at(-1)?.source.timestamp ?? 0)) {
              result[id] = [...recent.slice(-239), snapshot].filter(item => Date.now() - item.source.timestamp <= 60 * 60_000);
            }
          }
          return result;
        });
      } catch {
        setFeed(previous => ({ ...previous, books: [], status: "Invalid feed message" }));
      }
    };
    stream.onerror = () => setFeed(previous => ({ ...previous, books: [], status: "Reconnecting" }));
    return () => stream.close();
  }, [demo, restored, synthetic]);

  useEffect(() => {
    if (!playing || !synthetic || step >= sequence.length - 1) return;
    const timer = window.setTimeout(() => {
      setSelectedId(undefined);
      setStep(step + 1);
      if (step + 1 === sequence.length - 1) setPlaying(false);
    }, 900 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, synthetic, speed, step, sequence.length]);

  function seek(next: number, eventId?: string) {
    setPlaying(false);
    setSelectedId(eventId);
    setStep(next);
  }

  function changeSource(next: LiquidityMode) {
    setMode(next);
    setFeed(emptyFeed);
    setArchive({});
    setFrame("1m");
    seek(scenarioStart(scenarioId));
  }

  function inspect(event: LiquidityEvent) {
    if (synthetic) seek(event.index, event.id);
    else setSelectedId(event.id);
  }

  const symbol = synthetic ? instrument : demoInstrument?.label;
  const eventName = (event: LiquidityEvent) => tr(liquidityEvents[event.kind].title, liquidityEvents[event.kind].fa);
  const executionImpact = (event: LiquidityEvent) => tr(liquidityEvents[event.kind].impact, liquidityEvents[event.kind].impactFa);
  const spreadUnit = tr("quote price units", "واحد قیمت مظنه");
  const depthUnit = synthetic ? tr("simulated units", "واحد شبیه‌سازی") : book?.unit;
  function evidence(event: LiquidityEvent) {
    const before = event.kind === "imbalance" ? signed(event.before) : number(event.before, event.kind === "spread" ? precision : 2);
    const after = event.kind === "imbalance" ? signed(event.after) : number(event.after, event.kind === "spread" ? precision : 2);
    const prefix = event.side === "bid" ? tr("Bid depth", "عمق خرید") + " · " : event.side === "ask" ? tr("Ask depth", "عمق فروش") + " · " : "";
    const unit = event.kind === "spread" ? spreadUnit : event.kind === "depth" ? (synthetic ? tr("simulated units", "واحد شبیه‌سازی") : event.unit) : "";
    return <>{prefix}<bdi dir="ltr" className={numeric}>{before} → {after}</bdi>{unit && " " + unit}</>;
  }

  const hasChart = candles.length > 0;
  const unavailable = book?.source.marketStatus === "closed" ? tr("LMAX reports a closed order book.", "دفتر سفارش LMAX بسته است.")
    : book?.source.freshness === "stale" ? tr("The latest LMAX snapshot is stale.", "آخرین نمای LMAX قدیمی است.")
    : tr("Waiting for a usable LMAX order-book snapshot.", "در انتظار نمای معتبر دفتر سفارش LMAX.");
  const oneSided = bookValues?.spread === null;
  const snapshotTitle = highlighted ? eventName(highlighted) : oneSided ? tr("Only one side of the order book is quoted", "تنها یک سمت دفتر سفارش مظنه دارد")
    : bookValues ? tr("No flagged change at this snapshot", "تغییر قابل‌توجهی در این نما ثبت نشده است") : unavailable;
  const chartLabel = highlighted ? tr("Inspect event on chart", "بررسی رخداد روی نمودار") : tr("View chart", "مشاهدهٔ نمودار");

  return <div ref={workspace} className="market-workspace min-w-0 space-y-3">
    <Panel className="market-radar-summary">
      <div className="grid gap-4 p-3 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)] lg:gap-6">
        <div className="min-w-0 space-y-2.5">
          <p className="inline-flex max-w-full items-center gap-2 rounded-md bg-[var(--mi-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--mi-warning)]">
            <Radio size={14} className="shrink-0" aria-hidden="true" />{sourceLabel}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-2">
            {synthetic && <label className={labelClass}>{tr("Educational scenario", "سناریوی آموزشی")}
              <select className={control} value={scenarioId} onChange={event => {
                const next = event.target.value as LiquidityScenario;
                setScenarioId(next);
                seek(scenarioStart(next));
              }}>{scenarios.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            </label>}
            {synthetic ? <label className={labelClass}>{tr("Example symbol", "نماد نمونه")}
              <select className={control} value={instrument} onChange={event => {
                setInstrument(event.target.value as SimulationInstrument);
                seek(scenarioStart(scenarioId));
              }}>{Object.keys(simulationInstruments).map(item => <option key={item}>{item}</option>)}</select>
            </label> : feed.instruments.length > 0 && <label className={labelClass}>{tr("Venue symbol", "نماد بازار")}
              <select className={control} value={selectedDemoId} onChange={event => { setDemoId(event.target.value); setSelectedId(undefined); }}>
                {feed.instruments.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
              </select>
            </label>}
          </div>
          <p className={`flex flex-wrap gap-x-2 text-xs ${muted}`}>
            {synthetic && <strong className="text-[var(--mi-text)]">{tr("Replay", "بازپخش")} <bdi>{step + 1}/{sequence.length}</bdi></strong>}
            {timestamp !== undefined ? <time dateTime={new Date(timestamp).toISOString()} dir="ltr">{stamp(timestamp)}</time>
              : <span>{feed.status}</span>}
          </p>
        </div>
        <div className="min-w-0 space-y-2 border-t border-[var(--mi-border)] pt-3 lg:border-s lg:border-t-0 lg:ps-5 lg:pt-0">
          <h2 className={`text-xs font-semibold ${muted}`}>{tr("What is happening?", "چه اتفاقی می‌افتد؟")}</h2>
          <h3 className="text-lg font-semibold leading-tight">{snapshotTitle}</h3>
          {highlighted ? <div className={`space-y-1 text-sm leading-5 ${muted}`}>
            <p>{evidence(highlighted)}</p><p>{executionImpact(highlighted)}</p>
            {currentEvents.filter(event => event !== highlighted).map(event => <p key={event.id}>{eventName(event)} · {evidence(event)}. {executionImpact(event)}</p>)}
          </div> : oneSided ? <p className={`text-sm leading-5 ${muted}`}>{tr("An immediate order needs a quote on the opposite side. This snapshot provides no spread estimate.", "سفارش فوری به مظنه در سمت مقابل نیاز دارد. این نما برآوردی از اسپرد ارائه نمی‌کند.")}</p>
            : bookValues ? <p className={`text-sm leading-5 ${muted}`}>{!hasComparison
            ? tr("A comparison needs a preceding usable snapshot. Check the spread for the price gap an immediate order would cross.", "مقایسه به یک نمای معتبر قبلی نیاز دارد. اسپرد فاصلهٔ قیمتی را نشان می‌دهد که سفارش فوری از آن عبور می‌کند.")
            : tr("The latest comparison did not flag spread widening, depth loss, or a large bid/ask shift. Check the spread and the size available to fill an order.", "در مقایسهٔ اخیر، افزایش اسپرد، کاهش عمق یا تغییر چشمگیر تعادل ثبت نشد. اسپرد و حجم قابل‌اجرا را بررسی کنید.")}</p>
            : <p className={`text-sm leading-5 ${muted}`}>{tr("Metrics need a usable order-book snapshot.", "برای محاسبهٔ معیارها، نمای معتبر دفتر سفارش لازم است.")}</p>}
          {hasChart && <button type="button" className={control + " " + activeControl} onClick={() => {
            if (highlighted) inspect(highlighted);
            chart.current?.focus({ preventScroll: true });
            chart.current?.scrollIntoView({ block: "start" });
          }}>{chartLabel}<ArrowDown size={14} aria-hidden="true" /></button>}
          {!hasChart && !synthetic && simulation && <button type="button" className={control + " " + activeControl} onClick={() => changeSource("simulation")}>
            {tr("Open educational replay", "باز کردن بازپخش آموزشی")}<ArrowRight size={14} aria-hidden="true" />
          </button>}
          {!hasChart && !synthetic && !simulation && <Link href={marketPath + "/chart"} className={control + " " + activeControl}>
            {tr("Open market chart", "باز کردن نمودار بازار")}<ArrowRight size={14} aria-hidden="true" />
          </Link>}
        </div>
      </div>
    </Panel>

    <div className="grid gap-2 sm:grid-cols-3">
      <Metric label={tr("Spread", "اسپرد")} value={bookValues?.spread != null ? number(bookValues.spread, precision) : tr("Unavailable", "ناموجود")}
        detail={tr("Gap between the highest buy quote and lowest sell quote, in quote price units.", "فاصلهٔ بالاترین مظنهٔ خرید و پایین‌ترین مظنهٔ فروش، به واحد قیمت مظنه.")} />
      <Metric label={tr("Displayed bid / ask depth", "عمق نمایش‌داده‌شدهٔ خرید / فروش")} value={bookValues ? <bdi dir="ltr">{number(bookValues.bid, 2)} / {number(bookValues.ask, 2)}</bdi> : tr("Unavailable", "ناموجود")}
        detail={<>{tr("Total size shown on each side", "مجموع حجم نمایش‌داده‌شده در هر سمت")}{depthUnit && ` (${depthUnit})`}.</>} />
      <Metric label={tr("Order-book imbalance", "عدم تعادل دفتر سفارش")} value={bookValues ? <bdi dir="ltr">{signed(bookValues.imbalance * 100)}</bdi> : tr("Unavailable", "ناموجود")}
        detail={tr("Positive means more bid size. Negative means more ask size.", "عدد مثبت یعنی حجم خرید بیشتر و عدد منفی یعنی حجم فروش بیشتر.")} />
    </div>

    {hasChart && <section ref={chart} tabIndex={-1} aria-label={tr("Price chart and events", "نمودار قیمت و رخدادها")} className="scroll-mt-20 space-y-3">
      {synthetic && <div role="group" aria-label={tr("Replay controls", "کنترل بازپخش")} className="market-replay-controls sticky top-[60px] z-20 space-y-1.5 rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)] px-2 py-2 shadow-sm sm:px-3">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <p className="px-1 text-xs font-semibold text-[var(--mi-warning)]">{tr("Fictional replay", "بازپخش خیالی")}</p>
          <button className={control} type="button" aria-label={tr("Restart replay", "شروع از ابتدا")} onClick={() => seek(0)}><RotateCcw size={15} /></button>
          <button className={control} type="button" aria-label={tr("Step backward", "گام به عقب")} disabled={step === 0} onClick={() => seek(step - 1)}><SkipBack size={15} /></button>
          <button className={control + " " + activeControl} type="button" aria-label={playing ? tr("Pause replay", "مکث بازپخش") : tr("Play replay", "پخش بازپخش")} onClick={() => {
            if (step === sequence.length - 1) seek(0);
            setPlaying(!playing);
          }}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
          <button className={control} type="button" aria-label={tr("Step forward", "گام به جلو")} disabled={step === sequence.length - 1} onClick={() => seek(step + 1)}><SkipForward size={15} /></button>
          {[1, 2, 5].map(value => <button key={value} type="button" className={control + (speed === value ? " " + activeControl : "")} aria-pressed={speed === value} onClick={() => setSpeed(value)}>{value}×</button>)}
          <output aria-live="off" className={`ms-auto whitespace-nowrap text-xs ${numeric} ${muted}`}>{step + 1} / {sequence.length}</output>
        </div>
        <input type="range" aria-label={tr("Replay position", "موقعیت بازپخش")} aria-valuetext={stamp(sequence[step].book.source.timestamp)} className="block w-full accent-[var(--mi-accent)]" min={0} max={sequence.length - 1} value={step} onChange={event => seek(Number(event.target.value))} />
      </div>}
      <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_305px]">
        <div ref={priceChart} className="min-w-0 scroll-mt-36"><Panel title={tr("Price chart", "نمودار قیمت")} aside={<Fullscreen target={workspace} />}>
          <MarketChart candles={candles} bands={bands} precision={precision} fitKey={mode + (synthetic ? instrument + scenarioId : selectedDemoId) + frame}
            follow={playing} scalePrices={scalePrices} highlightedTime={highlighted?.chartTime} badge={synthetic ? tr("Fictional prices", "قیمت‌های خیالی") : "LMAX Demo"} height="h-[280px] sm:h-[420px]" />
          <p className={`border-t border-[var(--mi-border)] px-4 py-2 text-xs ${muted}`}>
            {highlighted ? <>{eventName(highlighted)} · <bdi>{stamp(highlighted.timestamp)}</bdi></>
              : synthetic ? tr("Chart shows the fictional replay through the selected step.", "نمودار بازپخش خیالی را تا گام انتخاب‌شده نشان می‌دهد.")
              : tr("Candles use observed demo quote midpoints.", "کندل‌ها از میانگین مظنه‌های مشاهده‌شدهٔ آزمایشی ساخته شده‌اند.")}</p>
        </Panel></div>
        <Panel title={tr("Liquidity events", "رخدادهای نقدینگی")} aside={!synthetic && activeEvent && <button type="button" className={control} onClick={() => setSelectedId(undefined)}>{tr("Latest snapshot", "آخرین نما")}</button>}>
          {listedEvents.length ? <ul className="max-h-[370px] divide-y divide-[var(--mi-border)] overflow-y-auto">
            {listedEvents.map(event => <li key={event.id}><button type="button" aria-pressed={event.id === highlighted?.id}
              className={`block w-full space-y-1 border-s-2 p-3 text-start hover:bg-[var(--mi-soft)] focus-visible:outline-offset-[-2px] ${event.id === highlighted?.id ? "border-[var(--mi-accent)] bg-[var(--mi-cyan)]" : "border-transparent"}`}
              onClick={() => {
                inspect(event);
                if (priceChart.current && priceChart.current.getBoundingClientRect().top < 80) {
                  priceChart.current.scrollIntoView({ block: "start" });
                }
              }}>
              <strong className="block text-sm">{eventName(event)}</strong>
              <time className={`block text-xs ${muted}`} dir="ltr" dateTime={new Date(event.timestamp).toISOString()}>{stamp(event.timestamp)}</time>
              <span className="block text-xs font-medium">{evidence(event)}</span>
              <span className={`block text-xs leading-5 ${muted}`}>{executionImpact(event)}</span>
            </button></li>)}
          </ul> : <p className={`p-4 text-sm ${muted}`}>{synthetic ? tr("No flagged events through this step. Continue replay to compare more snapshots.", "تا این گام رخدادی ثبت نشده است. بازپخش را برای مقایسهٔ نماهای بیشتر ادامه دهید.")
            : tr("Events appear as usable snapshots arrive and conditions change.", "با دریافت نماهای معتبر و تغییر شرایط، رخدادها اینجا ظاهر می‌شوند.")}</p>}
        </Panel>
      </div>
    </section>}

    <ObservationForm candidate={bookValues && symbol && timestamp !== undefined ? {
      mode, symbol, scenario: synthetic ? scenario.id : null, timestamp, frame,
      event: highlighted ? { kind: highlighted.kind, side: highlighted.side } : null,
    } : null} onStart={() => setPlaying(false)} />
    {(hasChart || (simulation && demo)) && <details className="rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)]">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{tr("Advanced details", "جزئیات پیشرفته")}</summary>
      <div className="space-y-3 border-t border-[var(--mi-border)] p-3">
        <div className="flex flex-wrap items-end gap-3">
          {simulation && demo && <label className={labelClass}>{tr("Data source", "منبع داده")}
            <select className={control} value={mode} onChange={event => changeSource(event.target.value as LiquidityMode)}>
              <option value="simulation">Inguardy Simulation</option><option value="demo">LMAX Demo</option>
            </select>
          </label>}
          {hasChart && <><label className={labelClass}>{tr("Timeframe", "بازهٔ زمانی")}
            <select className={control} value={frame} onChange={event => {
              setFrame(event.target.value as Frame);
              seek(scenarioStart(scenarioId));
            }}>{(synthetic ? frames : demoFrames).map(value => <option key={value}>{value}</option>)}</select>
          </label><label className={`flex min-h-9 items-center gap-2 text-xs ${muted}`}>
            <input type="checkbox" checked={heatmap} onChange={event => setHeatmap(event.target.checked)} />{tr("Show order-book heatmap", "نمایش نقشهٔ حرارتی دفتر سفارش")}
          </label>{heatmap && <select className={control} aria-label={tr("Liquidity filter", "فیلتر نقدینگی")} value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
            {filters.map(value => <option key={value}>{value}</option>)}
          </select>}</>}
        </div>
        {simulation && demo && <p className={`text-xs ${muted}`}>{tr("Switching sources resets the chart timeframe and replay position and clears LMAX session history. Your symbol and scenario choices are kept.", "تغییر منبع، بازهٔ زمانی و موقعیت بازپخش را بازنشانی و تاریخچهٔ نشست LMAX را پاک می‌کند. نماد و سناریوی انتخابی حفظ می‌شوند.")}</p>}
        {book && <div className="grid gap-3 lg:grid-cols-2">
          <Panel title={tr("Order book", "دفتر سفارش‌ها")}><OrderBook key={mode + book.source.instrument} book={book} precision={precision} /></Panel>
          {bookValues && <div className="space-y-3">
            <Panel title={tr("Cumulative market depth", "عمق تجمعی بازار")}><Depth book={book} /></Panel>
            <Panel title={tr("Recent spread and imbalance", "اسپرد و عدم تعادل اخیر")}><Recent history={activeEvent && !synthetic ? history.slice(0, activeEvent.index + 1) : history} spread={bookValues.spread} imbalance={bookValues.imbalance} precision={precision} /></Panel>
          </div>}
        </div>}
      </div>
    </details>}
  </div>;
}

const labelClass = `grid gap-1 text-xs ${muted}`;
const scenarioStart = (scenario: LiquidityScenario) => scenario === "spread" ? 48 : initialStep;

type ObservationCandidate = Omit<JournalLiquidityObservation, "id" | "note">;

function ObservationForm({ candidate, onStart }: { candidate: ObservationCandidate | null; onStart: () => void }) {
  const { tr } = useMarketLanguage();
  const [draft, setDraft] = useState<(Omit<JournalLiquidityObservation, "note"> & { journalDate: string }) | null>(null);
  const [note, setNote] = useState("");
  const [savedDate, setSavedDate] = useState<string>();
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const saving = useRef(false);

  function start() {
    if (!candidate) return;
    onStart();
    setSavedDate(undefined);
    setState("idle");
    setDraft({
      ...candidate, id: crypto.randomUUID(),
      journalDate: new Date().toISOString().slice(0, 10),
    });
  }

  async function save() {
    if (!draft || !note.trim() || saving.current) return;
    saving.current = true;
    setState("saving");
    try {
      const response = await fetch("/api/market-intelligence/observations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, note }),
      });
      const data = await response.json();
      if (!response.ok || data.success !== true || data.journalDate !== draft.journalDate) throw new Error();
      setSavedDate(data.journalDate);
      setDraft(null);
      setNote("");
      setState("idle");
    } catch {
      setState("error");
    } finally {
      saving.current = false;
    }
  }

  if (!candidate && !draft && !savedDate) return null;

  return <Panel>
    <div className="space-y-3 p-4">
      {savedDate && <p role="status" className="text-sm font-medium text-[var(--mi-positive)]">{tr("Observation saved to your Daily Journal.", "مشاهده در دفتر روزانهٔ شما ذخیره شد.")}{" "}
        <Link className="underline underline-offset-2" href={`/dashboard/daily-journal?date=${savedDate}#liquidity-observations`}>{tr("Open journal entry", "مشاهدهٔ یادداشت")}</Link>
      </p>}
      {!draft ? candidate && <button type="button" onClick={start} className={control + " " + activeControl}><NotebookPen size={15} aria-hidden="true" />{tr("Save observation to journal", "ذخیرهٔ مشاهده در دفتر روزانه")}</button>
        : <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save(); }}>
          <div>
            <h2 className="text-sm font-semibold">{tr("Save observation to journal", "ذخیرهٔ مشاهده در دفتر روزانه")}</h2>
            <p className={`mt-1 text-xs leading-5 ${muted}`}>
              {liquiditySourceNames[draft.mode]} · {draft.symbol}{draft.scenario && " · " + scenarios.find(item => item.id === draft.scenario)?.name} · <bdi>{stamp(draft.timestamp)}</bdi>
              {draft.event && " · " + tr(liquidityEvents[draft.event.kind].title, liquidityEvents[draft.event.kind].fa)}
            </p>
          </div>
          <label className={labelClass}>{tr("Your note", "یادداشت شما")}
            <textarea className="w-full rounded-lg border border-[var(--mi-border)] bg-[var(--mi-soft)] p-2.5 text-sm text-[var(--mi-text)]" rows={3} required
              readOnly={state !== "idle"} maxLength={observationNoteLimit} value={note} onChange={event => setNote(event.target.value)} />
          </label>
          {state === "error" && <p role="alert" className="text-sm text-[var(--mi-negative)]">{tr("The observation could not be confirmed. Retry to save it.", "ذخیرهٔ مشاهده تأیید نشد. دوباره تلاش کنید.")}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={state === "saving" || !note.trim()} className={control + " " + activeControl}>{state === "saving" ? tr("Saving…", "در حال ذخیره…") : tr("Save to Daily Journal", "ذخیره در دفتر روزانه")}</button>
            <button type="button" disabled={state === "saving"} className={control} onClick={() => { setDraft(null); setNote(""); }}>{tr("Cancel", "لغو")}</button>
          </div>
        </form>}
    </div>
  </Panel>;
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
      <td className="px-2 py-1 text-end">{number(level.quantity, 2)}{level.quantity === maxQuantity && <span aria-label={tr("Largest visible level", "بزرگ‌ترین سطح نمایش‌داده‌شده")}> •</span>}</td>
      <td className={`px-3 py-1 text-end ${muted}`}>{number(level.cumulative, 2)}</td>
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
          <dd className="mt-1 break-words text-[11px]">{tr("Visible qty", "حجم قابل مشاهده")} <span className={numeric}>{number(shownQuantity, 2)}</span></dd>
          <dd className="break-words text-[11px]">{tr("Snapshot qty", "حجم کل نما")} <span className={numeric}>{number(totalQuantity, 2)}</span></dd>
        </div>)}
      </dl>
      <p className={`text-[11px] leading-4 ${muted}`}>{tr("Visible quantity sums the listed rows. Snapshot quantity and imbalance use every available level.", "حجم قابل مشاهده جمع ردیف‌های جدول است. حجم کل نما و عدم تعادل همهٔ سطوح موجود را در بر می‌گیرند.")}</p>
    </div>
    <div ref={scroll} id={tableId} className={`relative ${fullDepth ? "max-h-[min(28rem,60dvh)] overflow-auto" : "overflow-x-auto"}`}
      tabIndex={fullDepth ? 0 : undefined} role={fullDepth ? "region" : undefined} aria-label={fullDepth ? tr("Full depth rows", "ردیف‌های عمق کامل") : undefined}>
      {book.bids.length + book.asks.length === 0 ? <Empty title={book.source.marketStatus === "closed" ? tr("Order book closed", "دفتر سفارش بسته است") : tr("No price levels in this snapshot", "سطح قیمتی در این نما وجود ندارد")} /> :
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
        </table>}
    </div>
  </>;
}

function Depth({ book }: { book: Book }) {
  const { bid, ask } = bookMetrics(book);
  const scale = Math.max(1, bid, ask);
  const chart = (levels: Book["bids"], side: "bid" | "ask") => {
    let cumulative = 0;
    const bars = levels.slice(0, 24).map(level => ({ ...level, total: cumulative += level.quantity }));
    return (side === "bid" ? bars.reverse() : bars).map(level => <div key={level.price} title={number(level.price) + " · " + number(level.total, 2)} className="min-w-0 flex-1 hover:opacity-100" style={{ height: level.total / scale * 100 + "%", backgroundColor: colors[side], opacity: 0.6 }} />);
  };
  return <div dir="ltr" className="p-4">
    <div className="market-grid flex h-24 items-end gap-px rounded" role="img" aria-label="Cumulative quantity increases away from the best bid and ask">{chart(book.bids, "bid")}<div className="h-full w-px bg-[var(--mi-muted)]" />{chart(book.asks, "ask")}</div>
    <div className={`mt-2 flex justify-between text-xs ${muted}`}><span>Bid · {number(bid, 2)}</span><span>Ask · {number(ask, 2)}</span></div>
  </div>;
}
function Recent({ history, spread, imbalance, precision }: { history: Book[]; spread: number | null; imbalance: number; precision: number }) {
  const recent = history.slice(-48).map(bookMetrics);
  const max = Math.max(0.00000001, ...recent.map(item => item.spread ?? 0));
  return <div dir="ltr" className="space-y-2 p-4">
    <div className={`flex justify-between text-xs ${muted}`}><span>Spread · {number(spread, precision)}</span><span>Bid / Ask · {signed(imbalance * 100)}</span></div>
    <div className="market-grid flex h-12 items-end gap-px" aria-label="Recent spread observations" role="img">
      {recent.map((item, index) => <div className="flex-1 rounded-t-sm bg-[var(--mi-accent)] opacity-65" title={number(item.spread, precision)} key={index} style={{ height: (item.spread ?? 0) / max * 100 + "%" }} />)}
    </div>
    <div className="flex h-2 overflow-hidden rounded-full bg-[var(--mi-soft)]" role="img" aria-label={`Order book imbalance ${signed(imbalance * 100)}`}><span style={{ width: 50 + imbalance * 50 + "%", backgroundColor: colors.bid }} /><span className="flex-1" style={{ backgroundColor: colors.ask }} /></div>
  </div>;
}
