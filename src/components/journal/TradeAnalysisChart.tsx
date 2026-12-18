"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CandlestickSeries, LineSeries, HistogramSeries, ColorType, CrosshairMode, LineStyle, PriceScaleMode, createChart, createSeriesMarkers, type IChartApi, type ISeriesApi, type Logical, type UTCTimestamp, type SeriesMarker } from "lightweight-charts";
import { Activity, Camera, CandlestickChart, ChartLine, Check, ChevronDown, Flag, Loader2, Maximize2, Redo2, RefreshCw, Settings2, Trash2, Undo2, X } from "lucide-react";
import { DrawingToolbar, SHORTCUTS, toolName } from "./DrawingToolbar";
import { PATTERN_LABELS, drawingPointCount, chartAnalysisSchema, emptyChartAnalysis, CHART_TIMEFRAMES, DRAWINGS_PER_TIMEFRAME, replayDrawings, replaceReplayDrawings, logicalToTime, timeToLogical, emaValues, rsiValues, macdValues, type ChartAnalysis, type ChartAnchor, type ChartDrawing, type ChartSettings, type ChartTimeframe, type DrawingTool } from "@/lib/chart-analysis";
import { cn } from "@/lib/utils";
import type { AutoscaleInfoProvider } from "lightweight-charts";

type Candle = { time: string; open: number; high: number; low: number; close: number; volume?: number };
export type ChartSurface = { chart: IChartApi | null; series: ISeriesApi<"Candlestick"> | null; width: number; height: number; revision: number; drawing: boolean };
export type ReplayStartPicker = { active: boolean; onToggle: () => void; onSelect: (time: string) => void };
type ReplayInput = { live: boolean; sessionId: string | null; candles: Candle[]; timeframe: ChartTimeframe; loading: boolean; emptyMessage: string; loadingMessage: string; priceLevels: number[]; startPicker?: ReplayStartPicker; onTimeframeChange: (timeframe: ChartTimeframe) => void; onPause: () => void; renderOverlay: (surface: ChartSurface) => React.ReactNode };
type Props = { tradeId: string; symbol: string; direction: "BUY" | "SELL"; status: string; entryPrice: string | number | null; exitPrice: string | number | null; stopLoss: string | number | null; takeProfit: string | number | null; openedAt: string | null; closedAt: string | null; language: "en" | "fa"; replay?: ReplayInput; fullscreenContainerRef?: RefObject<HTMLElement | null> };
type Viewport = { width: number; height: number; revision: number };
type Drag = { drawing: ChartDrawing; handle: number | "move"; origin: ChartAnchor; before: ChartDrawing[] };
const INTERVALS: Record<ChartTimeframe, number> = { M5: 300, M15: 900, H1: 3600, H4: 14400, D1: 86400 };
const TF_LABELS: Record<ChartTimeframe, string> = { M5: "5m", M15: "15m", H1: "1h", H4: "4h", D1: "1D" };
const INITIAL_REPLAY_BAR_SPACING = 2;
const EMA_COLORS = ["#f23645", "#ff9800", "#00bcd4", "#7755ff", "#ec407a", "#26a69a"];
const replayMenu = "z-50 min-w-28 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 text-slate-800 shadow-lg dark:border-slate-700 dark:bg-[#1e222d] dark:text-slate-200";
const replayMenuItem = "flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-slate-700";
const number = (value: Props["entryPrice"]) => value === null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const stamp = (value: string) => Math.floor(new Date(value).getTime() / 1000);

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick} className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-md transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800", active ? "bg-blue-50 text-[#2962ff] dark:bg-blue-500/15" : "text-slate-600 dark:text-slate-300")}>{children}</button>;
}

export function TradeAnalysisChart(props: Props) {
  const { tradeId, symbol, openedAt, closedAt, language, replay, fullscreenContainerRef } = props;
  const isReplay = Boolean(replay);
  const isLive = replay?.live === true;
  const pickingStart = replay?.startPicker?.active === true;
  const analysisUrl = replay ? replay.sessionId ? `/api/backtest/sessions/${replay.sessionId}/chart-analysis` : null : `/api/journal/trades/${tradeId}/chart-analysis`;
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const indicatorsRef = useRef<Array<ISeriesApi<"Line"> | ISeriesApi<"Histogram">>>([]);
  const timesRef = useRef<number[]>([]);
  const viewKeyRef = useRef("");
  const candlesRef = useRef<Candle[]>([]);
  const settingsRef = useRef<ChartSettings>(emptyChartAnalysis().settings);
  const [analysis, setAnalysis] = useState<ChartAnalysis>(emptyChartAnalysis);
  const [tradeTimeframe, setTimeframe] = useState<ChartTimeframe>("M15");
  const [marketCandles, setCandles] = useState<Candle[]>([]);
  const timeframe = replay?.timeframe ?? tradeTimeframe;
  const candles = replay?.candles ?? marketCandles;
  const [hovered, setHovered] = useState<Candle | null>(null);
  const hoveredRef = useRef(hovered);
  hoveredRef.current = hovered;
  const [dark, setDark] = useState(false);
  const [marketLoading, setLoading] = useState(true);
  const loading = replay?.loading ?? marketLoading;
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [saveState, setSaveState] = useState<"loading" | "saved" | "saving" | "error">("loading");
  const [hydrated, setHydrated] = useState(false);
  const [loadRevision, setLoadRevision] = useState(0);
  const loadedTradeRef = useRef("");
  const persistedRef = useRef("");
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const saveRevisionRef = useRef(0);
  const pendingBodyRef = useRef("");
  const [tool, setTool] = useState<DrawingTool | "cursor">("cursor");
  const [points, setPoints] = useState<ChartAnchor[]>([]);
  const [preview, setPreview] = useState<ChartAnchor | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [visible, setVisible] = useState(true);
  const [locked, setLocked] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [glyph, setGlyph] = useState("☺");
  const [magnet, setMagnet] = useState(false);
  const [panel, setPanel] = useState<"indicators" | "settings" | "objects" | null>(null);
  const [undo, setUndo] = useState<ChartDrawing[][]>([]);
  const [redo, setRedo] = useState<ChartDrawing[][]>([]);
  const [style, setStyle] = useState({ color: "#2962ff", width: 2, style: "solid" as ChartDrawing["style"] });
  const [text, setText] = useState("Note");
  const [viewport, setViewport] = useState<Viewport>({ width: 0, height: 0, revision: 0 });
  const [scale, setScale] = useState<"normal" | "log" | "percent">("normal");
  const [fullscreen, setFullscreen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const dragRef = useRef<Drag | null>(null);
  const brushRef = useRef<ChartAnchor[] | null>(null);
  const drawingTimeframe = isReplay ? null : timeframe;
  const draws = useMemo(() => drawingTimeframe ? analysis.drawings[drawingTimeframe] : replayDrawings(analysis), [analysis, drawingTimeframe]);
  const drawsRef = useRef(draws);
  drawsRef.current = draws;
  const tfRef = useRef(timeframe); tfRef.current = timeframe;
  const settings = analysis.settings; settingsRef.current = settings;
  const chosen = draws.find(drawing => drawing.id === selected);
  const candle = hovered || candles.at(-1);
  const precision = (candles.at(-1)?.close ?? 100) < 10 ? 5 : (candles.at(-1)?.close ?? 100) < 1000 ? 3 : 2;
  const format = (value: number | null | undefined) => value === null || value === undefined ? "—" : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: precision });
  const background = dark && settings.background === "#fffef5" ? "#131722" : settings.background;
  const tr = (en: string, fa: string) => language === "fa" ? fa : en;
  const storageKey = `inguardy:chart-analysis:v1:${tradeId}`;
  const replayRef = useRef(replay); replayRef.current = replay;
  const includePositionLevels = useCallback<AutoscaleInfoProvider>(original => {
    const info = original(), levels = replayRef.current?.priceLevels ?? [];
    if (!info?.priceRange || !levels.length) return info;
    return { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue,...levels), maxValue: Math.max(info.priceRange.maxValue,...levels) } };
  }, []);
  const positionLevelsKey = replay?.priceLevels.join(":") ?? "";
  useEffect(() => {
    if (!isReplay) return;
    seriesRef.current?.applyOptions({ autoscaleInfoProvider: includePositionLevels });
    lineRef.current?.applyOptions({ autoscaleInfoProvider: includePositionLevels });
  }, [isReplay, positionLevelsKey, includePositionLevels]);

  useEffect(() => {
    const sync = () => setDark(document.documentElement.classList.contains("dark") || document.documentElement.dataset.dashboardTheme === "dark");
    sync(); const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-dashboard-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setHydrated(false); setSaveState("loading"); loadedTradeRef.current = "";
    async function load() {
      let local: ChartAnalysis | null = null;
      let pending = false;
      try { const cached = JSON.parse(localStorage.getItem(storageKey) || "null"); const parsed = chartAnalysisSchema.safeParse(cached?.analysis ?? cached); if (parsed.success) { local = parsed.data; pending = cached?.pending === true; } } catch { /* Server storage remains available. */ }
      if (!analysisUrl) {
        setAnalysis(local ?? emptyChartAnalysis());
        loadedTradeRef.current = tradeId;
        setHydrated(true);
        setSaveState("saved");
        return;
      }
      try {
        const response = await fetch(analysisUrl, { cache: "no-store" });
        if (!response.ok) throw new Error("load");
        const payload = await response.json();
        const parsed = chartAnalysisSchema.safeParse(payload.analysis);
        const value = pending && local ? local : parsed.success ? parsed.data : local ?? emptyChartAnalysis();
        if (cancelled) return;
        setAnalysis(value); persistedRef.current = pending || !parsed.success && local ? "" : JSON.stringify(value);
        loadedTradeRef.current = tradeId;
        setSaveState("saved");
      } catch {
        if (cancelled) return;
        const value = local ?? emptyChartAnalysis(); setAnalysis(value);
        persistedRef.current = JSON.stringify(value); setSaveState("error");
        return;
      }
      if (!cancelled) setHydrated(true);
    }
    void load();
    return () => { cancelled = true; };
  }, [storageKey, tradeId, loadRevision, analysisUrl]);

  useEffect(() => {
    if (!hydrated || loadedTradeRef.current !== tradeId) return;
    if (!analysisUrl) {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ analysis }));
        setSaveState("saved");
      } catch { setSaveState("error"); }
      return;
    }
    const body = JSON.stringify(analysis);
    pendingBodyRef.current = body;
    try { localStorage.setItem(storageKey, JSON.stringify({ analysis, pending: body !== persistedRef.current })); } catch { /* Report server status separately. */ }
    if (body === persistedRef.current) return;
    setSaveState("saving");
    const revision = ++saveRevisionRef.current;
    const timer = setTimeout(() => {
      saveQueueRef.current = saveQueueRef.current.catch(() => undefined).then(async () => {
        try {
          const response = await fetch(analysisUrl, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
          if (!response.ok) throw new Error("save");
          persistedRef.current = body;
          if (revision === saveRevisionRef.current) {
            setSaveState("saved");
            try { localStorage.setItem(storageKey, JSON.stringify({ analysis: JSON.parse(body), pending: false })); } catch { /* Server copy was saved. */ }
          }
        } catch { if (revision === saveRevisionRef.current) setSaveState("error"); }
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [analysis, hydrated, storageKey, tradeId, analysisUrl]);

  useEffect(() => {
    const flush = () => {
      const body = pendingBodyRef.current;
      if (!analysisUrl || loadedTradeRef.current !== tradeId || !body || body === persistedRef.current) return;
      saveQueueRef.current = saveQueueRef.current.catch(() => undefined).then(async () => {
        const response = await fetch(analysisUrl, { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000 });
        if (response.ok) {
          try {
            const key = `inguardy:chart-analysis:v1:${tradeId}`;
            const cached = JSON.parse(localStorage.getItem(key) || "null");
            if (JSON.stringify(cached?.analysis) === body) localStorage.setItem(key, JSON.stringify({ analysis: cached.analysis, pending: false }));
          } catch { /* Keep the server copy even if browser storage is unavailable. */ }
        }
      }).catch(() => undefined);
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [tradeId, analysisUrl]);

  useEffect(() => {
    if (isReplay) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setInterval> | undefined;
    async function load(initial: boolean) {
      if (initial) { setLoading(true); setHovered(null); setCandles([]); }
      setError("");
      try {
        const endDate = closedAt ? closedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
        const params = new URLSearchParams({ symbol, timeframe, endDate, limit: "1000", source: "provider" });
        const response = await fetch(`/api/backtest/candles?${params}`, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !payload.ok || !Array.isArray(payload.candles) || !payload.candles.length) throw new Error("Market history unavailable");
        const unique = new Map<number, Candle>();
        for (const row of payload.candles as Candle[]) if (Number.isFinite(stamp(row.time)) && [row.open,row.high,row.low,row.close].every(Number.isFinite)) unique.set(stamp(row.time), row);
        const data = [...unique.entries()].sort(([a],[b]) => a-b).map(([,row])=>row);
        if (!data.length) throw new Error("Market history unavailable");
        if (!controller.signal.aborted) setCandles(data);
      } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Market history unavailable"); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load(true);
    if (props.status === "OPEN") timer = setInterval(() => void load(false), 60_000);
    return () => { controller.abort(); if (timer) clearInterval(timer); };
  }, [closedAt, symbol, timeframe, reload, props.status, isReplay]);

  useEffect(() => {
    dragRef.current = null; brushRef.current = null;
    setPoints([]); setPreview(null); setTool("cursor");
  }, [timeframe, tradeId]);

  useEffect(() => {
    setSelected(null); setUndo([]); setRedo([]);
  }, [drawingTimeframe, tradeId]);

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#fffef5" }, textColor: "#363a45", fontFamily: "Arial, sans-serif", fontSize: 11, attributionLogo: true, panes: { separatorColor: "#e2e5ec", separatorHoverColor: "#2962ff" } },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#9598a1", style: LineStyle.Dashed, labelBackgroundColor: "#161a25" }, horzLine: { color: "#9598a1", style: LineStyle.Dashed, labelBackgroundColor: "#161a25" } },
      rightPriceScale: { borderVisible: false, minimumWidth: 72, scaleMargins: { top: .12, bottom: .06 } },
      timeScale: { borderColor: "#e2e5ec", timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 7, minBarSpacing: isReplay ? 0.008 : 2 },
      handleScroll: true, handleScale: true,
    });
    const series = chart.addSeries(CandlestickSeries, { upColor: "#2962ff", downColor: "#161a25", wickUpColor: "#2962ff", wickDownColor: "#161a25", borderVisible: false, autoscaleInfoProvider: includePositionLevels });
    const line = chart.addSeries(LineSeries, { color: "#2962ff", lineWidth: 2, visible: false, autoscaleInfoProvider: includePositionLevels });
    chartRef.current = chart; seriesRef.current = series; lineRef.current = line;
    let frame = 0; let signature = "";
    const sync = () => {
      frame = 0;
      const range = chart.timeScale().getVisibleLogicalRange();
      const width = chart.timeScale().width(), height = chart.panes()[0]?.getHeight() ?? 0;
      const next = `${range?.from}:${range?.to}:${series.coordinateToPrice(0)}:${series.coordinateToPrice(height)}:${width}:${height}`;
      if (next !== signature) { signature = next; setViewport(view => ({ width, height, revision: view.revision + 1 })); }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    let priceDrag: { id: number; y: number; from: number; to: number; height: number } | null = null;
    const priceDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const box = containerRef.current!.getBoundingClientRect();
      const height = chart.panes()[0]?.getHeight() ?? 0;
      if (event.clientX - box.left >= chart.timeScale().width() || event.clientY - box.top >= height) return;
      const top = series.coordinateToPrice(0), bottom = series.coordinateToPrice(height);
      if (top !== null && bottom !== null) priceDrag = { id: event.pointerId, y: event.clientY, from: bottom, to: top, height };
    };
    const priceMove = (event: PointerEvent) => {
      if (!priceDrag || priceDrag.id !== event.pointerId || Math.abs(event.clientY-priceDrag.y)<2) return;
      const shift = (event.clientY-priceDrag.y)/priceDrag.height*(priceDrag.to-priceDrag.from);
      series.priceScale().setAutoScale(false);
      series.priceScale().setVisibleRange({from:priceDrag.from+shift,to:priceDrag.to+shift});
      schedule();
    };
    const priceUp = () => {priceDrag=null;};
    const container = containerRef.current;
    const plot = container.parentElement;
    const wheelOverOverlay = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-chart-drawings], [data-chart-drawing-capture], [data-chart-position]")) return;
      // The overlays are outside the canvas tree. Use the chart's native wheel zoom for both surfaces.
      chart.chartElement().dispatchEvent(new WheelEvent("wheel", event));
      event.preventDefault();
    };
    if (isReplay) plot?.addEventListener("wheel", wheelOverOverlay, { passive: false });
    container.addEventListener("pointerdown",priceDown,true);
    window.addEventListener("pointermove",priceMove);
    window.addEventListener("pointerup",priceUp);
    window.addEventListener("pointercancel",priceUp);
    series.attachPrimitive({ updateAllViews: schedule });
    chart.timeScale().subscribeVisibleLogicalRangeChange(schedule);
    chart.timeScale().subscribeSizeChange(schedule);
    chart.subscribeCrosshairMove(event => {
      if (event.time) setHovered(candlesRef.current.find(row => stamp(row.time) === Number(event.time)) ?? null); else setHovered(null);
    });
    chart.subscribeClick(event => {
      const input = replayRef.current;
      if (!input?.startPicker?.active || input.loading || event.paneIndex !== 0 || !event.time) return;
      const row = candlesRef.current.find(candle => stamp(candle.time) === Number(event.time));
      if (row && row !== candlesRef.current.at(-1)) input.startPicker.onSelect(row.time);
    });
    const observer = new ResizeObserver(schedule); observer.observe(containerRef.current);
    schedule();
    return () => {
      if (isReplay) plot?.removeEventListener("wheel", wheelOverOverlay);
      container.removeEventListener("pointerdown",priceDown,true);window.removeEventListener("pointermove",priceMove);window.removeEventListener("pointerup",priceUp);window.removeEventListener("pointercancel",priceUp);
      observer.disconnect(); if (frame) cancelAnimationFrame(frame); chart.remove(); chartRef.current = null; seriesRef.current = null; lineRef.current = null; indicatorsRef.current = [];
    };
  }, [includePositionLevels, isReplay]);

  const resetView = useCallback(() => {
    const chart = chartRef.current, series = seriesRef.current, data = candlesRef.current;
    if (!chart || !series || !data.length) return;
    if (isReplay) {
      const timeScale = chart.timeScale();
      const to = data.length + 5;
      const visibleBars = Math.max(1, timeScale.width() / (isLive ? 6 : INITIAL_REPLAY_BAR_SPACING));
      timeScale.setVisibleLogicalRange({ from: Math.max(0, to - visibleBars + 1), to });
      series.priceScale().setAutoScale(true);
      return;
    }
    const start = openedAt ? stamp(openedAt) : 0, end = closedAt ? stamp(closedAt) : timesRef.current.at(-1)!;
    const first = start >= timesRef.current[0] && start <= timesRef.current.at(-1)! ? timeToLogical(start, timesRef.current, INTERVALS[tfRef.current]) : Math.max(0, data.length - 180);
    const last = end >= timesRef.current[0] && end <= timesRef.current.at(-1)! ? timeToLogical(end, timesRef.current, INTERVALS[tfRef.current]) : data.length - 1;
    const from = Math.max(0, Math.min(first, last) - 60), to = Math.min(data.length + 12, Math.max(first, last) + 30);
    chart.timeScale().setVisibleLogicalRange({ from, to });
    const prices = data.slice(Math.floor(from), Math.ceil(to)).flatMap(row => [row.low,row.high]);
    for (const value of [props.entryPrice,props.exitPrice,props.stopLoss,props.takeProfit]) { const price=number(value);if(price!==null)prices.push(price); }
    if (prices.length) {
      const low=Math.min(...prices),high=Math.max(...prices),padding=Math.max((high-low)*.12,Math.abs(high)*.0002);
      series.priceScale().setAutoScale(false);
      series.priceScale().setVisibleRange({from:low-padding,to:high+padding});
    }
  }, [openedAt, closedAt, props.entryPrice, props.exitPrice, props.stopLoss, props.takeProfit, isReplay, isLive]);

  useEffect(() => {
    const chart = chartRef.current, series = seriesRef.current, line = lineRef.current;
    if (!chart || !series || !line) return;
    const previous = timesRef.current;
    const viewKey = `${symbol}:${timeframe}`;
    const range = chart.timeScale().getVisibleLogicalRange();
    candlesRef.current = candles; timesRef.current = candles.map(row => stamp(row.time));
    const data = candles.map(row => ({ ...row, time: stamp(row.time) as UTCTimestamp }));
    series.setData(data); line.setData(data.map(row => ({ time: row.time, value: row.close })));
    if (viewKeyRef.current !== viewKey || !previous.length || previous[0] !== timesRef.current[0] || candles.length < previous.length) resetView();
    else if (pickingStart && range) chart.timeScale().setVisibleLogicalRange(range);
    else if (isReplay && candles.length > previous.length && range && range.to >= previous.length - 1) {
      const advance = candles.length - previous.length;
      chart.timeScale().setVisibleLogicalRange({ from: range.from + advance, to: range.to + advance });
    }
    if (isReplay) setHovered(null);
    viewKeyRef.current = viewKey;
  }, [candles, resetView, isReplay, pickingStart, symbol, timeframe]);

  useEffect(() => {
    const chart = chartRef.current, series = seriesRef.current, line = lineRef.current;
    if (!chart || !series || !line) return;
    const down = dark && settings.downColor === "#161a25" ? "#f23645" : settings.downColor;
    chart.applyOptions({ layout: { background: { type: ColorType.Solid, color: background }, textColor: dark ? "#b2b5be" : "#363a45" }, grid: { vertLines: { visible: settings.grid, color: dark ? "#242733" : "#efeee7" }, horzLines: { visible: settings.grid, color: dark ? "#242733" : "#efeee7" } } });
    series.applyOptions({ upColor: settings.upColor, downColor: down, wickUpColor: settings.upColor, wickDownColor: down, visible: settings.chartType === "candles", priceFormat: { type: "price", precision, minMove: 10 ** -precision } });
    line.applyOptions({ visible: settings.chartType === "line", color: settings.upColor, priceFormat: { type: "price", precision, minMove: 10 ** -precision } });
    series.priceScale().applyOptions({ mode: scale === "log" ? PriceScaleMode.Logarithmic : scale === "percent" ? PriceScaleMode.Percentage : PriceScaleMode.Normal });
  }, [settings.upColor, settings.downColor, settings.grid, settings.chartType, dark, background, precision, scale]);

  useEffect(() => {
    const chart = chartRef.current, base = seriesRef.current;
    if (!chart || !base) return;
    for (const indicator of indicatorsRef.current) chart.removeSeries(indicator);
    indicatorsRef.current = [];
    const closes = candles.map(row => row.close);
    const addLine = (values: Array<number | null>, color: string, pane = 0, title = "") => {
      const series = chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title }, pane);
      series.setData(values.flatMap((value, i) => value === null ? [] : [{ time: stamp(candles[i].time) as UTCTimestamp, value }]));
      indicatorsRef.current.push(series); return series;
    };
    settings.emaPeriods.forEach((period, index) => addLine(emaValues(closes, period), EMA_COLORS[index % EMA_COLORS.length]));
    let pane = 1;
    if (settings.rsi) {
      const rsi = addLine(rsiValues(closes), "#7e57c2", pane, "RSI 14");
      for (const price of [30, 70]) rsi.createPriceLine({ price, color: "#9598a1", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" });
      chart.panes()[pane]?.setHeight(110); pane++;
    }
    if (settings.macd) {
      const values = macdValues(closes);
      addLine(values.macd, "#2962ff", pane, "MACD"); addLine(values.signal, "#ff9800", pane, "Signal");
      const histogram = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      histogram.setData(values.histogram.flatMap((value, i) => value === null ? [] : [{ time: stamp(candles[i].time) as UTCTimestamp, value, color: value >= 0 ? "#26a69a" : "#ef5350" }]));
      indicatorsRef.current.push(histogram); chart.panes()[pane]?.setHeight(110);
    }
    if (settings.volume) {
      const volume = chart.addSeries(HistogramSeries, { priceScaleId: "volume", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
      volume.priceScale().applyOptions({ scaleMargins: { top: .85, bottom: 0 } });
      volume.setData(candles.map(row => ({ time: stamp(row.time) as UTCTimestamp, value: row.volume ?? 0, color: row.close >= row.open ? "#26a69a55" : "#ef535055" })));
      indicatorsRef.current.push(volume);
    }
    chart.panes()[0]?.setStretchFactor(4);
    for (const indicatorPane of chart.panes().slice(1)) indicatorPane.setStretchFactor(1);
  }, [candles, settings.emaPeriods, settings.rsi, settings.macd, settings.volume]);

  useEffect(() => {
    const series = seriesRef.current;
    const owningChart = chartRef.current;
    if (!series || !candles.length) return;
    const levels = [ [props.entryPrice, "#2962ff", "Entry"], [props.exitPrice, "#ff9800", "Exit"], [props.stopLoss, "#f23645", "SL"], [props.takeProfit, "#26a69a", "TP"] ] as const;
    const lines = levels.flatMap(([value,color,title]) => number(value) === null ? [] : [series.createPriceLine({ price: number(value)!, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title })]);
    const markers: SeriesMarker<UTCTimestamp>[] = [];
    for (const [date, value, title, color] of [[openedAt, props.entryPrice, "Entry", "#2962ff"], [closedAt, props.exitPrice, "Exit", "#ff9800"]] as const) {
      if (!date || number(value) === null) continue;
      const time = stamp(date), times = candles.map(row => stamp(row.time));
      if (time < times[0] || time > times.at(-1)! + INTERVALS[timeframe]) continue;
      const index = Math.min(times.length - 1, Math.max(0, Math.round(timeToLogical(time, times, INTERVALS[timeframe]))));
      const below = title === "Entry" ? props.direction === "BUY" : props.direction !== "BUY";
      markers.push({ time: times[index] as UTCTimestamp, position: below ? "belowBar" : "aboveBar", color, shape: below ? "arrowUp" : "arrowDown", text: `${title} ${Number(value).toFixed(precision)}`, size: 1 });
    }
    const plugin = createSeriesMarkers(series, markers.sort((a,b)=>Number(a.time)-Number(b.time)));
    return () => {
      if (chartRef.current !== owningChart) return;
      for (const line of lines) series.removePriceLine(line);
      plugin.detach();
    };
  }, [candles, openedAt, closedAt, props.entryPrice, props.exitPrice, props.stopLoss, props.takeProfit, props.direction, timeframe, precision]);

  const drawingDocument = useCallback((current: ChartAnalysis, next: ChartDrawing[]) => isReplay
    ? replaceReplayDrawings(current, next, tfRef.current)
    : { ...current, drawings: { ...current.drawings, [tfRef.current]: next } }, [isReplay]);
  const replaceDrawings = useCallback((next: ChartDrawing[], record = true) => {
    if (record) { setUndo(history => [...history.slice(-49), drawsRef.current]); setRedo([]); }
    setAnalysis(current => drawingDocument(current, next));
  }, [drawingDocument]);
  const changeSettings = (patch: Partial<ChartSettings>) => setAnalysis(current => ({ ...current, settings: { ...current.settings, ...patch } }));
  const removeSelected = useCallback(() => { if (locked || !selected) return; replaceDrawings(drawsRef.current.filter(row=>row.id!==selected)); setSelected(null); }, [locked, selected, replaceDrawings]);
  const undoAction = useCallback(() => { if (!undo.length) return; setRedo(history=>[...history,drawsRef.current]); replaceDrawings(undo.at(-1)!,false); setUndo(history=>history.slice(0,-1)); setSelected(null); }, [undo,replaceDrawings]);
  const redoAction = useCallback(() => { if (!redo.length) return; setUndo(history=>[...history,drawsRef.current]); replaceDrawings(redo.at(-1)!,false); setRedo(history=>history.slice(0,-1)); setSelected(null); }, [redo,replaceDrawings]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!rootRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      if ((event.target as HTMLElement)?.closest("input,textarea,select,[contenteditable=true],[role=menu]")) return;
      const input = replayRef.current;
      if (input?.startPicker?.active) {
        if (input.loading) return;
        const axis = chartRef.current?.timeScale();
        const rows = candlesRef.current;
        const range = axis?.getVisibleLogicalRange();
        const hoveredIndex = rows.findIndex(row => row === hoveredRef.current);
        const index = hoveredIndex >= 0 ? hoveredIndex : Math.round(range ? (range.from + range.to) / 2 : 0);
        const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        const nextIndex = Math.max(0, Math.min(index + offset, rows.length - 2));
        if (event.key === "Escape") input.startPicker.onToggle();
        else if (event.key === "Enter" && event.target === rootRef.current && rows[index] && index < rows.length - 1) input.startPicker.onSelect(rows[index].time);
        else if (offset && rows[nextIndex]) {
          event.preventDefault();
          if (range && (nextIndex <= range.from || nextIndex >= range.to)) {
            const half = (range.to - range.from) / 2;
            axis?.setVisibleLogicalRange({ from: nextIndex - half, to: nextIndex + half });
          }
          setHovered(rows[nextIndex]);
        }
        return;
      }
      if (event.key === "Escape") { brushRef.current=null; setNotice(""); setTool("cursor"); setPoints([]); setPreview(null); setSelected(null); setPanel(null); return; }
      if (!locked && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redoAction(); else undoAction(); return; }
      if (event.key === "Delete" || event.key === "Backspace") { if (selected && !locked) { event.preventDefault(); removeSelected(); } return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const item = SHORTCUTS[event.key.toLowerCase()];
      if (item && hydrated && candlesRef.current.length && !locked) { replayRef.current?.onPause(); setTool(item); setSelected(null); setVisible(true); setPoints([]); setPreview(null); brushRef.current=null; }
    };
    window.addEventListener("keydown",keydown); return ()=>window.removeEventListener("keydown",keydown);
  }, [undoAction, redoAction, removeSelected, selected, locked, hydrated]);

  function project(point: ChartAnchor) {
    const x = chartRef.current?.timeScale().logicalToCoordinate(timeToLogical(point.time, timesRef.current, INTERVALS[timeframe]) as Logical);
    const y = seriesRef.current?.priceToCoordinate(point.price);
    return x === null || y === null || x === undefined || y === undefined ? null : { x: Number(x), y: Number(y) };
  }
  function anchorAt(clientX: number, clientY: number): ChartAnchor | null {
    const box = containerRef.current?.getBoundingClientRect(), chart = chartRef.current, series = seriesRef.current;
    if (!box || !chart || !series || !timesRef.current.length) return null;
    const x = Math.min(viewport.width, Math.max(0,clientX-box.left)), y = Math.min(viewport.height, Math.max(0,clientY-box.top));
    const logical = chart.timeScale().coordinateToLogical(x), price = series.coordinateToPrice(y);
    if (logical === null || price === null) return null;
    if (magnet) {
      const index = Math.min(candles.length-1,Math.max(0,Math.round(logical)));
      const row = candles[index];
      const nearest = [row.open,row.high,row.low,row.close].sort((a,b)=>Math.abs(a-price)-Math.abs(b-price))[0];
      return { time: timesRef.current[index], price: nearest };
    }
    return { time: logicalToTime(Number(logical),timesRef.current,INTERVALS[timeframe]), price };
  }
  function finishDrawing(type: DrawingTool, anchors: ChartAnchor[]) {
    const limit = isReplay ? DRAWINGS_PER_TIMEFRAME * CHART_TIMEFRAMES.length : DRAWINGS_PER_TIMEFRAME;
    if (!hydrated) return;
    if (draws.length >= limit) {
      setNotice(isReplay ? tr("Maximum 1,000 drawings per replay", "حداکثر ۱۰۰۰ رسم در هر سشن بک‌تست") : tr("Maximum 200 drawings per timeframe", "حداکثر ۲۰۰ رسم در هر تایم‌فریم"));
      return;
    }
    const next: ChartDrawing = { id: crypto.randomUUID(), type, points: anchors, ...style, ...(type === "symbol" ? { text: glyph } : type === "text" || type === "callout" ? { text } : {}) };
    const nextDocument = drawingDocument(analysis, [...drawsRef.current, next]);
    if (new Blob([JSON.stringify(nextDocument)]).size > 900000) { setNotice(tr("Analysis is full. Remove a drawing to continue.", "حجم تحلیل پر شده است؛ یک رسم را حذف کنید.")); return; }
    replaceDrawings([...drawsRef.current,next]); setSelected(repeat ? null : next.id); if (!repeat) setTool("cursor"); setPoints([]); setPreview(null); setNotice("");
  }
  function drawClick(event: React.MouseEvent) {
    const anchor = anchorAt(event.clientX,event.clientY);
    if (!anchor || tool === "cursor" || tool === "brush" || tool === "marker" || locked) return;
    const count = drawingPointCount(tool);
    if ((tool === "long" || tool === "short") && points.length) {
      const direction = tool === "long" ? 1 : -1;
      const side = (anchor.price - points[0].price) * direction;
      if (points.length === 1 ? side <= 0 : side >= 0) {
        setNotice(points.length === 1
          ? tr("Place the target on the profit side of entry.", "هدف را در سمت سود نسبت به ورود قرار دهید.")
          : tr("Place the stop on the loss side of entry.", "حد ضرر را در سمت زیان نسبت به ورود قرار دهید."));
        return;
      }
      setNotice("");
    }
    const next = [...points,anchor];
    if (next.length >= count) finishDrawing(tool,next); else setPoints(next);
  }
  function startDrag(event: React.PointerEvent<SVGElement>, drawing: ChartDrawing, handle: Drag["handle"]) {
    event.stopPropagation(); event.preventDefault(); setSelected(drawing.id);
    if (locked) return;
    const origin = anchorAt(event.clientX,event.clientY); if (!origin) return;
    dragRef.current = { drawing, handle, origin, before: drawsRef.current };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const current = anchorAt(event.clientX,event.clientY); if (!current) return;
    const delta = timeToLogical(current.time,timesRef.current,INTERVALS[timeframe])-timeToLogical(drag.origin.time,timesRef.current,INTERVALS[timeframe]);
    const next = drag.drawing.points.map((point,index) => {
      if (drag.handle !== "move" && drag.handle !== index) return point;
      return { time: logicalToTime(timeToLogical(point.time,timesRef.current,INTERVALS[timeframe])+delta,timesRef.current,INTERVALS[timeframe]), price: point.price+current.price-drag.origin.price };
    });
    if (drag.drawing.type === "long" || drag.drawing.type === "short") {
      const side = drag.drawing.type === "long" ? 1 : -1;
      if ((next[1].price-next[0].price)*side <= 0 || (next[2].price-next[0].price)*side >= 0) return;
    }
    replaceDrawings(drawsRef.current.map(row=>row.id===drag.drawing.id?{...row,points:next}:row),false);
  }
  function endDrag() {
    const drag = dragRef.current; if (!drag) return;
    if (JSON.stringify(drag.before)!==JSON.stringify(drawsRef.current)) { setUndo(history=>[...history.slice(-49),drag.before]); setRedo([]); }
    dragRef.current = null;
  }

  function renderDrawing(drawing: ChartDrawing, draft = false) {
    const projected = drawing.points.map(project);
    if (projected.some(point=>point===null)) return null;
    const [a,b=a,c=b] = projected as Array<{x:number;y:number}>;
    const selectedDrawing = drawing.id === selected && !draft;
    const color = drawing.color, dash = drawing.style === "dashed" ? "7 5" : drawing.style === "dotted" ? "2 4" : undefined;
    const path = projected.map((point,i)=>`${i ? "L" : "M"}${point!.x},${point!.y}`).join(" ");
    const hit = { stroke: "transparent", strokeWidth: 14, pointerEvents: "stroke" as const, onPointerDown: (event: React.PointerEvent<SVGElement>)=>startDrag(event,drawing,"move"), style: { cursor: locked ? "pointer" : "move" } };
    const line = (x1:number,y1:number,x2:number,y2:number,key:string) => <g key={key}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={drawing.width} strokeDasharray={dash}/>{!draft && <line x1={x1} y1={y1} x2={x2} y2={y2} {...hit}/>}</g>;
    const pattern = PATTERN_LABELS[drawing.type];
    const left = Math.min(a.x,b.x), top = Math.min(a.y,b.y), width = Math.abs(b.x-a.x), height = Math.abs(b.y-a.y);
    const fill = { stroke:color, strokeWidth:drawing.width, strokeDasharray:dash, fill:color+"18",
      pointerEvents:draft?"none" as const:"all" as const, onPointerDown:hit.onPointerDown, style:hit.style };
    const badge = (x:number,y:number,value:string,tint=color) => {
      const w = Math.min(viewport.width, Math.max(40, value.length*6.6+16));
      return <g transform={`translate(${Math.max(0,Math.min(viewport.width-w,x))} ${Math.max(0,Math.min(viewport.height-21,y))})`} pointerEvents={draft?"none":"all"} onPointerDown={hit.onPointerDown} style={hit.style}>
        <rect width={w} height={21} rx={4} fill={tint}/>
        <text x={w/2} y={14} fontSize={11} fill="white" fontFamily="Arial" textAnchor="middle">{value}</text>
      </g>;
    };
    let shape: React.ReactNode;
    if (pattern) {
      shape=<>
        {drawing.type==="xabcd" && projected.length>=3 && <path d={`M${a.x} ${a.y}L${b.x} ${b.y}L${c.x} ${c.y}Z`} fill={color+"20"}/>}
        {drawing.type==="xabcd" && projected.length===5 && <path d={`M${c.x} ${c.y}L${projected[3]!.x} ${projected[3]!.y}L${projected[4]!.x} ${projected[4]!.y}Z`} fill={color+"20"}/>}
        {drawing.type==="headShoulders" && projected.length>=5 && line(c.x,c.y,projected[4]!.x,projected[4]!.y,"neck")}
        <path d={path} stroke={color} strokeWidth={drawing.width} strokeDasharray={dash} fill="none"/>
        {!draft && <path d={path} fill="none" {...hit}/>}
        {projected.map((p,i)=>p && pattern[i] && <text key={i} x={p.x} y={p.y+(p.y>(projected[i-1]??b).y?20:-10)} fill={color} fontSize={12} fontWeight={600} textAnchor="middle">{pattern[i]}</text>)}
      </>;
    } else if (drawing.type==="long" || drawing.type==="short") {
      const risk=Math.abs(drawing.points[0].price-(drawing.points[2]?.price??drawing.points[0].price));
      const reward=Math.abs(drawing.points[1].price-drawing.points[0].price);
      const end=width<16?a.x+90:b.x;
      const x=Math.min(a.x,end), w=Math.abs(end-a.x);
      const zone=(y:number,tint:string,caption:string)=><g>
        <rect {...fill} x={x} y={Math.min(a.y,y)} width={w} height={Math.abs(y-a.y)} stroke="none" fill={tint+"38"}/>
        <line x1={x} x2={x+w} y1={y} y2={y} stroke={tint} strokeWidth={drawing.width} strokeDasharray={dash}/>
        {badge(x,y+(y<a.y?-24:3),caption,tint)}
      </g>;
      shape=<>{zone(b.y,"#008573","TP "+format(drawing.points[1].price))}
        {drawing.points[2] && zone(c.y,"#d5344d","SL "+format(drawing.points[2].price))}
        {line(x,a.y,x+w,a.y,"entry")}
        {badge(x+8,a.y-10,(drawing.type==="long"?"Long ":"Short ")+format(drawing.points[0].price)+(risk?" · R/R "+(reward/risk).toFixed(2):""))}
      </>;
    } else if (drawing.type==="symbol") {
      shape=<text x={a.x} y={a.y} dy=".35em" fontSize={22+drawing.width*3} fill={color} textAnchor="middle" pointerEvents="all" onPointerDown={hit.onPointerDown} style={hit.style}>{drawing.text||"☺"}</text>;
    } else if (drawing.type==="callout" || drawing.type==="priceLabel") {
      shape=<>{drawing.type==="callout" && line(a.x,a.y,b.x,b.y,"leader")}
        <circle cx={a.x} cy={a.y} r={3} fill={color}/>
        {badge(b.x+3,b.y-10,drawing.type==="callout"?(drawing.text||"Note"):format(drawing.points[0].price))}
      </>;
    } else if (drawing.type==="triangle") {
      shape=<polygon {...fill} points={projected.map(p=>p!.x+","+p!.y).join(" ")}/>;
    } else if (drawing.type==="ellipse") {
      shape=<ellipse {...fill} cx={left+width/2} cy={top+height/2} rx={width/2} ry={height/2}/>;
    } else if (drawing.type==="arrow") {
      const angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
      shape=<>{line(a.x,a.y,b.x,b.y,"arrow")}<path transform={`translate(${b.x} ${b.y}) rotate(${angle})`} d="M-12 -6L0 0L-12 6" stroke={color} strokeWidth={drawing.width} strokeLinejoin="round" fill="none"/></>;
    } else if (drawing.type==="horizontalRay") shape=line(a.x,a.y,viewport.width,a.y,"half");
    else if (drawing.type==="cross") shape=<>{line(0,a.y,viewport.width,a.y,"h")}{line(a.x,0,a.x,viewport.height,"v")}</>;
    else if (drawing.type==="extended") {
      const slope=(b.y-a.y)/(b.x-a.x);
      shape=Number.isFinite(slope)?line(0,a.y-a.x*slope,viewport.width,a.y+(viewport.width-a.x)*slope,"full"):line(a.x,0,a.x,viewport.height,"v");
    } else if (drawing.type==="fibTime") {
      shape=<>{[0,1,2,3,5,8,13,21,34,55,89].map(level=>{
        const x=a.x+level*(b.x-a.x);
        return <g key={level}>{line(x,0,x,viewport.height,"zone")}<text x={x+4} y={viewport.height-10} fill={color} fontSize={11}>{level}</text></g>;
      })}</>;
    } else if (drawing.type==="fibExtension") {
      shape=<>{line(a.x,a.y,b.x,b.y,"leg")}{line(b.x,b.y,c.x,c.y,"pullback")}
        {drawing.points[2] && [0,.382,.5,.618,1,1.272,1.618,2.618].map(level=>{
          const price=drawing.points[2].price+level*(drawing.points[1].price-drawing.points[0].price);
          const y=seriesRef.current?.priceToCoordinate(price);
          if (y==null) return null;
          return <g key={level}>{line(c.x,y,viewport.width,y,"level")}<text x={c.x+6} y={y-4} fill={color} fontSize={11}>{level} ({format(price)})</text></g>;
        })}
      </>;
    } else if (drawing.type === "horizontal") shape = <>{line(0,a.y,viewport.width,a.y,"h")}<text x={viewport.width-6} y={a.y-5} fill={color} textAnchor="end" fontSize={11}>{format(drawing.points[0].price)}</text></>;
    else if (drawing.type === "vertical") shape = line(a.x,0,a.x,viewport.height,"v");
    else if (drawing.type === "text") shape = <text x={a.x} y={a.y} fill={color} fontSize={14} fontFamily="Arial" pointerEvents={draft?"none":"all"} onPointerDown={event=>startDrag(event,drawing,"move")} style={{cursor: "move"}}>{drawing.text||"Note"}</text>;
    else if (drawing.type === "brush" || drawing.type === "marker") shape = <><path d={path} fill="none" stroke={color} opacity={drawing.type==="marker"?.36:1} strokeWidth={drawing.type==="marker"?drawing.width*7:drawing.width} strokeLinecap="round" strokeLinejoin="round"/>{!draft && <path d={path} fill="none" {...hit}/>}</>;
    else if (drawing.type === "rectangle" || drawing.type === "ruler" || drawing.type === "priceRange" || drawing.type === "dateRange") {
      const change=drawing.points[1].price-drawing.points[0].price, percent=drawing.points[0].price?change/drawing.points[0].price*100:0;
      const bars=Math.round(Math.abs(timeToLogical(drawing.points[1].time,timesRef.current,INTERVALS[timeframe])-timeToLogical(drawing.points[0].time,timesRef.current,INTERVALS[timeframe])));
      shape=<><rect x={left} y={top} width={width} height={height} stroke={color} strokeWidth={drawing.width} strokeDasharray={dash} fill={`${color}15`} pointerEvents={draft?"none":"all"} onPointerDown={event=>startDrag(event,drawing,"move")} style={{cursor:"move"}}/>{drawing.type==="priceRange" && badge(left,top-24,format(change)+" ("+percent.toFixed(2)+"%)")}
        {drawing.type==="dateRange" && badge(left,top-24,bars+" bars · "+(Math.abs(drawing.points[1].time-drawing.points[0].time)/86400).toFixed(2)+" d")}
        {drawing.type==="ruler" && <g><rect x={left} y={Math.max(0,top-42)} width={190} height={36} rx={4} fill={color}/><text x={left+8} y={Math.max(0,top-42)+15} fill="white" fontSize={11}>{change>=0?"+":""}{format(change)} ({percent.toFixed(2)}%)</text><text x={left+8} y={Math.max(0,top-42)+29} fill="white" fontSize={10}>{bars} bars · {(Math.abs(drawing.points[1].time-drawing.points[0].time)/3600).toFixed(1)} hours</text></g>}</>;
    } else if (drawing.type === "fib") {
      const ratios=[0,.236,.382,.5,.618,.786,1], colors=["#787b86","#f23645","#ff9800","#26a69a","#089981","#2962ff","#787b86"];
      shape=<>{ratios.map((ratio,i)=>{const y=a.y+(b.y-a.y)*ratio,price=drawing.points[0].price+(drawing.points[1].price-drawing.points[0].price)*ratio;return <g key={ratio}><line x1={Math.min(a.x,b.x)} y1={y} x2={Math.max(a.x,b.x)} y2={y} stroke={colors[i]} strokeWidth={drawing.width}/>{!draft&&<line x1={Math.min(a.x,b.x)} y1={y} x2={Math.max(a.x,b.x)} y2={y} {...hit}/>}<text x={Math.max(a.x,b.x)+5} y={y+3} fill={colors[i]} fontSize={10}>{ratio} ({format(price)})</text>{i<ratios.length-1&&<rect x={Math.min(a.x,b.x)} y={Math.min(y,a.y+(b.y-a.y)*ratios[i+1])} width={Math.abs(b.x-a.x)} height={Math.abs((b.y-a.y)*(ratios[i+1]-ratio))} fill={`${colors[i]}12`}/>}</g>})}{line(a.x,a.y,b.x,b.y,"diagonal")}</>;
    } else if (drawing.type === "channel") {
      const offset=c.y-(a.y+(b.x===a.x?0:(c.x-a.x)*(b.y-a.y)/(b.x-a.x)));
      shape=<><polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b.x},${b.y+offset} ${a.x},${a.y+offset}`} fill={`${color}12`}/>{line(a.x,a.y,b.x,b.y,"base")}{line(a.x,a.y+offset,b.x,b.y+offset,"parallel")}<line x1={a.x} y1={a.y+offset/2} x2={b.x} y2={b.y+offset/2} stroke={color} strokeDasharray="4 4"/></>;
    } else if (drawing.type === "ray") {
      const factor=b.x===a.x?1:((b.x>a.x?viewport.width:0)-a.x)/(b.x-a.x);
      shape=line(a.x,a.y,a.x+(b.x-a.x)*Math.max(1,factor),a.y+(b.y-a.y)*Math.max(1,factor),"ray");
    } else shape=line(a.x,a.y,b.x,b.y,"trend");
    return <g key={drawing.id} data-drawing-type={drawing.type} opacity={draft?.65:1}>{shape}{selectedDrawing&&!locked&&projected.map((point,index)=>((drawing.type==="brush"||drawing.type==="marker") && index!==0 && index!==projected.length-1)?null:<circle key={index} cx={point!.x} cy={point!.y} r={5} fill="white" stroke="#2962ff" strokeWidth={2} pointerEvents="all" style={{cursor:"grab"}} onPointerDown={event=>startDrag(event,drawing,index)}/>)}</g>;
  }

  async function snapshot() {
    if (!chartRef.current || exporting) return;
    setExporting(true);
    try {
      const canvas=chartRef.current.takeScreenshot(); const context=canvas.getContext("2d");
      const overlays=rootRef.current?.querySelectorAll("svg[data-chart-drawings],svg[data-chart-position]") ?? [];
      for (const svg of overlays) {
        if (!context) break;
        const clone=svg.cloneNode(true) as SVGSVGElement; clone.setAttribute("xmlns","http://www.w3.org/2000/svg"); clone.setAttribute("width",String(viewport.width)); clone.setAttribute("height",String(viewport.height));
        const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:"image/svg+xml"}));
        try { const image=new Image(); image.src=url; await image.decode(); context.drawImage(image,0,0,viewport.width,viewport.height); } finally {URL.revokeObjectURL(url);}
      }
      const link=document.createElement("a");link.download=`${symbol}-${timeframe}-analysis.png`;link.href=canvas.toDataURL("image/png");link.click();
    } catch {setNotice(tr("Unable to export chart", "خروجی تصویر ناموفق بود"));} finally {setExporting(false);}
  }
  const getFullscreenTarget = useCallback(
    () => fullscreenContainerRef?.current ?? rootRef.current,
    [fullscreenContainerRef]
  );

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await getFullscreenTarget()?.requestFullscreen();
    } catch {
      setNotice(tr("Fullscreen is unavailable in this browser", "تمام‌صفحه در این مرورگر در دسترس نیست"));
    }
  }

  useEffect(() => {
    const sync = () => {
      const target = getFullscreenTarget();
      setFullscreen(target !== null && document.fullscreenElement === target);
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [getFullscreenTarget]);
  const freehand = tool === "brush" || tool === "marker";
  const draftPoints = !points.length ? null : freehand ? points : preview ? [...points, preview] : null;
  const draft = tool !== "cursor" && draftPoints ? { id: "draft", type: tool, points: draftPoints, ...style, text } : null;
  const pendingLabel = tool === "cursor" ? "" : freehand ? tr("Drag to draw", "برای رسم بکشید")
    : tool === "long" || tool === "short"
      ? tr(["Set entry", "Set target and width", "Set stop"][points.length], ["نقطهٔ ورود", "هدف و عرض", "حد ضرر"][points.length])
      : tr("Place point", "نقطه را مشخص کنید") + " " + (points.length+1) + " / " + drawingPointCount(tool);
  const drawingUnavailable = !hydrated || !candles.length || loading || pickingStart;
  const pickableCandle = pickingStart && !loading && hovered && hovered !== candles.at(-1) ? hovered : null;
  const startX = pickableCandle ? chartRef.current?.timeScale().timeToCoordinate(stamp(pickableCandle.time) as UTCTimestamp) : null;
  const startY = pickableCandle ? seriesRef.current?.priceToCoordinate(pickableCandle.close) : null;
  function selectTool(id: DrawingTool | "cursor", mark?: string) {
    replay?.onPause();
    if (mark) setGlyph(mark);
    if (id !== "cursor") setVisible(true);
    brushRef.current = null;
    setSelected(null); setNotice(""); setTool(id); setPoints([]); setPreview(null); setPanel(null);
  }
  function timeframeButton(tf: ChartTimeframe) {
    return <button key={tf} type="button" disabled={isReplay && (loading || pickingStart)} onClick={() => replay ? replay.onTimeframeChange(tf) : setTimeframe(tf)}
      aria-pressed={timeframe === tf} className={cn("h-8 shrink-0 rounded px-2 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800", timeframe === tf && "bg-blue-50 text-[#2962ff] dark:bg-blue-500/15")}>{TF_LABELS[tf]}</button>;
  }

  return <div ref={rootRef} tabIndex={-1} data-testid={isReplay?"replay-analysis-chart":"trade-analysis-chart"} dir="ltr" className={cn("relative flex min-w-0 flex-1 flex-col bg-white text-slate-800 outline-none dark:bg-[#131722] dark:text-slate-200",isReplay?"h-full min-h-[500px] lg:min-h-0":"min-h-[680px]",fullscreen&&isReplay&&"min-h-0",fullscreen&&!fullscreenContainerRef&&"h-screen")}>
    <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-200 px-2 py-1 dark:border-slate-800">
      <div className={cn("flex min-w-0 items-center gap-1", isReplay ? "flex-wrap" : "overflow-x-auto")}>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <span className="flex shrink-0 items-center gap-1.5 border-r border-slate-200 px-2 text-sm font-semibold dark:border-slate-700"><span className="grid h-6 w-6 place-items-center rounded-full bg-amber-100 text-xs text-amber-700">{symbol.startsWith("XAU")?"Au":symbol.slice(0,2)}</span>{symbol}</span>
          {isReplay ? CHART_TIMEFRAMES.slice(0, 3).map(timeframeButton) : CHART_TIMEFRAMES.map(timeframeButton)}
          {replay && <DropdownMenu.Root dir="ltr" modal={false}>
            <DropdownMenu.Trigger disabled={loading || pickingStart} aria-label={tr("More timeframes", "تایم‌فریم‌های بیشتر")}
              className={cn("flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800", (timeframe === "H4" || timeframe === "D1") && "bg-blue-50 text-[#2962ff] dark:bg-blue-500/15")}>
              {(timeframe === "H4" || timeframe === "D1") && TF_LABELS[timeframe]}<ChevronDown size={14}/>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal container={rootRef.current}>
              <DropdownMenu.Content align="start" sideOffset={5} collisionPadding={8} className={replayMenu}>
                <DropdownMenu.RadioGroup value={timeframe} onValueChange={value => replay.onTimeframeChange(value as ChartTimeframe)}>
                  {CHART_TIMEFRAMES.slice(3).map(tf => <DropdownMenu.RadioItem key={tf} value={tf} className={replayMenuItem}>
                    <span className="w-4"><DropdownMenu.ItemIndicator><Check size={14}/></DropdownMenu.ItemIndicator></span>{TF_LABELS[tf]}
                  </DropdownMenu.RadioItem>)}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <span className="mx-1 h-6 border-l border-slate-200 dark:border-slate-700"/>
          {isReplay ? <>
            <ToolButton label={tr("Candlesticks", "کندل‌ها")} active={settings.chartType === "candles"} onClick={() => changeSettings({ chartType: "candles" })}><CandlestickChart size={18}/></ToolButton>
            <ToolButton label={tr("Line chart", "نمودار خطی")} active={settings.chartType === "line"} onClick={() => changeSettings({ chartType: "line" })}><ChartLine size={18}/></ToolButton>
          </> : <ToolButton label="Candlesticks / line chart" onClick={()=>changeSettings({chartType:settings.chartType==="candles"?"line":"candles"})}><CandlestickChart size={18}/></ToolButton>}
          <button type="button" aria-expanded={panel === "indicators"} onClick={()=>setPanel(panel==="indicators"?null:"indicators")} className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded px-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800",panel==="indicators"&&"text-[#2962ff]")}><Activity size={17}/>{tr("Indicators","اندیکاتورها")}<ChevronDown size={12}/></button>
        </div>
        <div className="flex shrink-0 items-center">
          <ToolButton label="Undo (Ctrl+Z)" disabled={!undo.length||locked} onClick={undoAction}><Undo2 size={17}/></ToolButton>
          <ToolButton label="Redo (Ctrl+Shift+Z)" disabled={!redo.length||locked} onClick={redoAction}><Redo2 size={17}/></ToolButton>
        </div>
        {replay?.startPicker && <button type="button" aria-pressed={pickingStart} disabled={loading} onClick={() => {
          setTool("cursor"); setPoints([]); setPreview(null); setSelected(null); setPanel(null); setHovered(null);
          replay.startPicker?.onToggle();
          rootRef.current?.focus({ preventScroll: true });
        }} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold disabled:opacity-40", pickingStart
          ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300")}>
          <Flag size={15}/>{pickingStart ? tr("Cancel selection", "لغو انتخاب") : tr("Choose replay start", "انتخاب نقطهٔ شروع")}
        </button>}
      </div>
      <div className="flex items-center gap-0.5">
        {!analysisUrl ? <span className="px-2 text-[11px] text-slate-500">{saveState==="error"?tr("Local save failed","خطای ذخیره"):tr("On this device","روی این دستگاه")}</span> : <button type="button" aria-label="Save chart analysis" disabled={!analysisUrl} onClick={()=>{if(!hydrated){setLoadRevision(value=>value+1);return;}persistedRef.current="";setAnalysis(current=>({...current}));}} title={saveState==="error"?"Save failed. Click to retry.":"Analysis is saved to your account"} className={cn("me-2 flex items-center gap-1.5 text-[11px]",saveState==="error"?"text-amber-600":"text-slate-500")}>
          {saveState==="saving"||saveState==="loading"?<Loader2 size={13} className="animate-spin"/>:saveState==="saved"?<Check size={13} className="text-emerald-500"/>:<RefreshCw size={13}/>}{saveState==="saved"?tr("Saved","ذخیره شد"):saveState==="error"?tr("Retry save","تلاش مجدد"):saveState==="loading"?tr("Loading","بارگذاری"):tr("Saving…","ذخیره…")}
        </button>}
        {!isReplay&&<ToolButton label="Reload market data" disabled={loading} onClick={()=>setReload(value=>value+1)}><RefreshCw size={17} className={loading?"animate-spin":""}/></ToolButton>}
        <ToolButton label="Chart settings" active={panel==="settings"} onClick={()=>setPanel(panel==="settings"?null:"settings")}><Settings2 size={18}/></ToolButton>
        <ToolButton label="Fullscreen" active={fullscreen} onClick={()=>void toggleFullscreen()}><Maximize2 size={17}/></ToolButton>
        <ToolButton label="Download chart image" disabled={exporting||!candles.length} onClick={()=>void snapshot()}>{exporting?<Loader2 size={17} className="animate-spin"/>:<Camera size={17}/>}</ToolButton>
      </div>
    </div>
    <div className="flex min-h-0 flex-1">
      <DrawingToolbar root={rootRef} language={language} tool={tool} select={selectTool} disabled={drawingUnavailable}
        repeat={repeat} toggleRepeat={()=>setRepeat(!repeat)} locked={locked} lock={()=>{selectTool("cursor");setLocked(!locked);}}
        visible={visible} hide={()=>{selectTool("cursor");setVisible(!visible);}} magnet={magnet} snap={()=>setMagnet(!magnet)}
        objects={panel==="objects"} toggleObjects={()=>{selectTool("cursor");setPanel(panel==="objects"?null:"objects");}}
        zoom={factor=>{
          const axis=chartRef.current?.timeScale(), range=axis?.getVisibleLogicalRange();
          if (!axis || !range) return;
          const mid=(range.from+range.to)/2, half=(range.to-range.from)*factor/2;
          axis.setVisibleLogicalRange({from:mid-half,to:mid+half});
        }}
        selected={Boolean(chosen)} hasDrawings={draws.length>0} remove={removeSelected}
        clear={()=>{if(window.confirm(tr("Remove all drawings from this chart?","همهٔ رسم‌های این نمودار حذف شوند؟"))){replaceDrawings([]);selectTool("cursor");}}}
      />
      <div className={cn("relative min-w-0 flex-1",isReplay?"min-h-[360px] lg:min-h-0":"min-h-[580px]",fullscreen&&isReplay&&"min-h-0")} style={{backgroundColor:background}}>
        <div ref={containerRef} className="absolute inset-0" data-testid="chart-canvas"/>
        {pickableCandle && startX != null && startY != null && <svg data-replay-start-time={pickableCandle.time} aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 z-[14]" width={viewport.width} height={viewport.height} color="#2563eb">
          <rect x={startX} width={Math.max(0, viewport.width - startX)} height={viewport.height} fill="currentColor" opacity=".12"/>
          <line x1={startX} x2={startX} y1="0" y2={viewport.height} stroke="currentColor" strokeWidth="2"/>
          <line x1="0" x2={viewport.width} y1={startY} y2={startY} stroke="currentColor" strokeDasharray="5 4"/>
          <circle cx={startX} cy={startY} r="4" fill="currentColor"/>
        </svg>}
        <div className="pointer-events-none absolute left-3 right-20 top-2 z-10 space-y-1 text-[11px]" style={{color:dark?"#d1d4dc":"#161a25"}}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><strong className="text-sm">{symbol} · {TF_LABELS[timeframe]} · {isLive ? tr("Live market","بازار زنده") : isReplay?tr("Market Replay","بازپخش بازار"):tr("Trade review","بررسی معامله")}</strong>{candle&&<span className={candle.close>=candle.open?"text-emerald-600":"text-rose-500"}>O {format(candle.open)} H {format(candle.high)} L {format(candle.low)} C {format(candle.close)}</span>}</div>
          <div className="flex flex-wrap gap-1.5 pt-1">{[["Entry",props.entryPrice,"#2962ff"],["Exit",props.exitPrice,"#ff9800"],["SL",props.stopLoss,"#f23645"],["TP",props.takeProfit,"#089981"]].map(([label,value,color])=>number(value)===null?null:<span key={label} className="rounded border px-1.5 py-0.5 text-[10px]" style={{color:String(color),borderColor:`${color}55`,backgroundColor:background}}>{label} {format(number(value))}</span>)}</div>
          {settings.emaPeriods.length>0&&<div className="flex flex-wrap gap-3 pt-1">{settings.emaPeriods.map((period,i)=><span key={period} style={{color:EMA_COLORS[i%EMA_COLORS.length]}}>EMA {period}</span>)}</div>}
        </div>
        {!pickingStart && replay?.renderOverlay({ chart: chartRef.current, series: seriesRef.current, ...viewport, drawing: tool!=="cursor" })}
        {visible&&!pickingStart&&<svg data-chart-drawings="true" data-testid="drawing-overlay" width={viewport.width} height={viewport.height} className="pointer-events-none absolute left-0 top-0 z-[11] overflow-hidden" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
          {draws.map(drawing=>renderDrawing(drawing))}{draft&&renderDrawing(draft,true)}
        </svg>}
        {tool!=="cursor"&&!locked&&!drawingUnavailable&&<div data-chart-drawing-capture className="absolute left-0 top-0 z-[12] touch-none cursor-crosshair" style={{width:viewport.width,height:viewport.height}} title={pendingLabel} onClick={drawClick}
          onPointerDown={event=>{if(!freehand)return;event.currentTarget.setPointerCapture(event.pointerId);const point=anchorAt(event.clientX,event.clientY);brushRef.current=point?[point]:null;}}
          onPointerMove={event=>{const point=anchorAt(event.clientX,event.clientY);if(!point)return;if(brushRef.current&&brushRef.current.length<1500){brushRef.current.push(point);setPoints([...brushRef.current]);}setPreview(point);}}
          onPointerUp={()=>{if(brushRef.current){const path=brushRef.current;brushRef.current=null;if(path.length>1)finishDrawing(tool==="marker"?"marker":"brush",path);else{setPoints([]);setPreview(null);}}}}
          onPointerCancel={()=>{brushRef.current=null;setPoints([]);setPreview(null);}}/>}
        {(chosen||tool!=="cursor")&&<div className="absolute left-3 top-[92px] z-[15] flex max-w-[calc(100%-90px)] flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900" aria-label="Drawing style">
          <span className="px-1 text-[10px] text-slate-400">{toolName(chosen?.type??tool,language)}</span>
          <input aria-label="Drawing color" type="color" value={chosen?.color??style.color} disabled={locked} className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent p-0.5" onChange={event=>{setStyle(current=>({...current,color:event.target.value}));if(chosen)replaceDrawings(draws.map(row=>row.id===chosen.id?{...row,color:event.target.value}:row));}}/>
          <select aria-label="Line thickness" value={chosen?.width??style.width} disabled={locked} className="h-7 rounded bg-transparent px-1 text-xs" onChange={event=>{const width=Number(event.target.value);setStyle(current=>({...current,width}));if(chosen)replaceDrawings(draws.map(row=>row.id===chosen.id?{...row,width}:row));}}>{[1,2,3,4].map(width=><option key={width} value={width}>{width}px</option>)}</select>
          <select aria-label="Line style" value={chosen?.style??style.style} disabled={locked} className="h-7 rounded bg-transparent px-1 text-xs" onChange={event=>{const next=event.target.value as ChartDrawing["style"];setStyle(current=>({...current,style:next}));if(chosen)replaceDrawings(draws.map(row=>row.id===chosen.id?{...row,style:next}:row));}}>{["solid","dashed","dotted"].map(value=><option key={value}>{value}</option>)}</select>
          {(["text","callout"].includes(chosen?.type??tool))&&<input aria-label="Chart text" value={chosen?.text??text} maxLength={500} disabled={locked} className="h-7 w-32 rounded border border-slate-200 bg-transparent px-2 text-xs dark:border-slate-700" onChange={event=>{setText(event.target.value);if(chosen)replaceDrawings(draws.map(row=>row.id===chosen.id?{...row,text:event.target.value}:row));}}/>}
          {chosen&&<ToolButton label="Remove drawing" disabled={locked} onClick={removeSelected}><Trash2 size={15}/></ToolButton>}
          <ToolButton label="Close drawing toolbar" onClick={()=>{setSelected(null);setTool("cursor");setPoints([]);setPreview(null);}}><X size={15}/></ToolButton>
        </div>}
        {panel&&<div role="dialog" aria-label={panel==="indicators"?"Indicators":panel==="settings"?"Chart settings":"Object tree"} className="absolute right-3 top-3 z-[25] max-h-[500px] w-[min(320px,calc(100%-24px))] overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#1e222d]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 dark:border-slate-700"><h3 className="text-sm font-semibold">{panel==="indicators"?tr("Indicators","اندیکاتورها"):panel==="settings"?tr("Chart settings","تنظیمات چارت"):tr("Object tree","اشیای چارت")}</h3><ToolButton label="Close panel" onClick={()=>setPanel(null)}><X size={17}/></ToolButton></div>
          <div className="space-y-3 p-4 text-xs">
            {panel==="indicators"&&<><p className="text-[11px] text-slate-500">{tr("Exponential moving averages","میانگین متحرک نمایی")}</p>{[20,50,100,200].map((period,i)=><label key={period} className="flex cursor-pointer items-center justify-between"><span style={{color:EMA_COLORS[i]}}>EMA {period}</span><input type="checkbox" checked={settings.emaPeriods.includes(period)} onChange={()=>changeSettings({emaPeriods:settings.emaPeriods.includes(period)?settings.emaPeriods.filter(value=>value!==period):[...settings.emaPeriods,period].sort((a,b)=>a-b)})}/></label>)}<div className="border-t border-slate-100 pt-2 dark:border-slate-700"/>{([ ["rsi","RSI · 14"],["macd","MACD · 12, 26, 9"],["volume","Volume"] ] as const).map(([key,label])=><label key={key} className="flex cursor-pointer items-center justify-between"><span>{label}</span><input type="checkbox" checked={settings[key]} onChange={()=>changeSettings({[key]:!settings[key]})}/></label>)}</>}
            {panel==="settings"&&<>{([ ["upColor","Bullish candles"],["downColor","Bearish candles"],["background","Background"] ] as const).map(([key,label])=><label key={key} className="flex items-center justify-between"><span>{label}</span><input aria-label={label} type="color" value={settings[key]} onChange={event=>changeSettings({[key]:event.target.value})}/></label>)}<label className="flex items-center justify-between">Grid lines<input type="checkbox" checked={settings.grid} onChange={()=>changeSettings({grid:!settings.grid})}/></label><label className="flex items-center justify-between">Chart type<select className="rounded border bg-transparent p-1 dark:border-slate-600" value={settings.chartType} onChange={event=>changeSettings({chartType:event.target.value as ChartSettings["chartType"]})}><option value="candles">Candlesticks</option><option value="line">Line</option></select></label><button type="button" className="w-full rounded-lg border border-slate-200 p-2 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800" onClick={()=>changeSettings(emptyChartAnalysis().settings)}>Reset chart appearance</button></>}
            {panel==="objects"&&<>{!draws.length&&<p className="py-3 text-center text-slate-400">{isReplay ? tr("No drawings in this replay", "در این سشن بک‌تست رسمی وجود ندارد") : tr("No drawings on this timeframe","در این تایم‌فریم رسمی وجود ندارد")}</p>}{draws.map((drawing,i)=><div key={drawing.id} className="flex items-center gap-2"><button type="button" className={cn("flex-1 rounded px-2 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800",selected===drawing.id&&"text-[#2962ff]")} onClick={()=>{setSelected(drawing.id);setTool("cursor");setVisible(true);}}><span style={{color:drawing.color}}>●</span> {toolName(drawing.type,language)} {i+1}</button><ToolButton label={`Delete ${drawing.type} ${i+1}`} disabled={locked} onClick={()=>replaceDrawings(draws.filter(row=>row.id!==drawing.id))}><Trash2 size={14}/></ToolButton></div>)}{draws.length>0&&<button type="button" disabled={locked} className="w-full rounded border border-rose-200 p-2 text-rose-500 disabled:opacity-40" onClick={()=>{if(window.confirm(isReplay ? tr("Remove all drawings in this replay?", "همه رسم‌های این سشن بک‌تست حذف شوند؟") : tr("Remove all drawings on this timeframe?","همه رسم‌های این تایم‌فریم حذف شوند؟"))){replaceDrawings([]);setSelected(null);}}}>Remove all drawings</button>}</>}
          </div>
        </div>}
        {loading&&<div className="absolute inset-0 z-30 grid place-items-center bg-white/65 backdrop-blur-sm dark:bg-slate-950/65"><div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="animate-spin" size={18}/>{replay?.loadingMessage??tr("Loading market history…","دریافت داده‌های بازار…")}</div></div>}
        {replay&&!loading&&!candles.length&&<div className="absolute inset-0 z-20 grid place-items-center p-8 text-center text-sm text-slate-500">{replay.emptyMessage}</div>}
        {!loading&&error&&<div className="absolute inset-x-10 top-1/2 z-30 mx-auto max-w-sm -translate-y-1/2 rounded-xl border border-amber-200 bg-white p-5 text-center shadow-lg dark:border-amber-500/30 dark:bg-slate-900"><p className="text-sm">{tr("Market history is temporarily unavailable.","داده‌های بازار موقتاً در دسترس نیست.")}</p><button type="button" onClick={()=>setReload(value=>value+1)} className="mt-3 rounded bg-[#2962ff] px-4 py-2 text-xs text-white">{tr("Retry","تلاش مجدد")}</button></div>}
      </div>
    </div>
    <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-1 text-[11px] dark:border-slate-800">
      <div className="flex items-center gap-1">{(isReplay?[["1D",86400],["5D",432000],["1W",604800],["1M",2592000],["3M",7776000],["All",0]]:[["1D",86400],["5D",432000],["1M",2592000],["3M",7776000],["All",0]]).map(([label,seconds])=><button key={label} type="button" className="rounded px-2 py-1 hover:bg-blue-50 hover:text-[#2962ff] dark:hover:bg-slate-800" title="Show available loaded history" onClick={()=>{const chart=chartRef.current;if(!chart)return;if(!seconds)chart.timeScale().fitContent();else{const last=timesRef.current.at(-1);if(last)chart.timeScale().setVisibleLogicalRange({from:Math.max(0,timeToLogical(last-Number(seconds),timesRef.current,INTERVALS[timeframe])),to:timesRef.current.length+5});}}}>{label}</button>)}<span className="ml-2 hidden text-slate-400 sm:inline">{candles.length} bars</span></div>
      <div className="flex items-center gap-2 text-slate-500"><span>{isLive ? tr("Broker time", "ساعت بروکر") : "UTC"}</span><button type="button" aria-pressed={scale==="percent"} onClick={()=>setScale(scale==="percent"?"normal":"percent")} className={scale==="percent"?"text-[#2962ff]":""}>%</button><button type="button" aria-pressed={scale==="log"} onClick={()=>setScale(scale==="log"?"normal":"log")} className={scale==="log"?"text-[#2962ff]":""}>log</button><button type="button" onClick={resetView} className="rounded px-2 py-1 font-semibold text-[#2962ff] hover:bg-blue-50 dark:hover:bg-slate-800">{isLive ? tr("Auto / fit chart", "تنظیم خودکار چارت") : isReplay?"Auto / fit replay":"Auto / fit trade"}</button></div>
    </div>
    {tool!=="cursor"&&<div className="pointer-events-none absolute bottom-12 left-16 z-20 rounded bg-slate-900/85 px-3 py-1.5 text-[11px] text-white">{pendingLabel + tr(" · Esc to cancel"," · لغو با Esc")}</div>}
    {pickingStart&&!loading&&<div role="status" dir={language === "fa" ? "rtl" : "ltr"} className="pointer-events-none absolute bottom-12 left-16 right-6 z-20 w-fit max-w-[calc(100%-5rem)] rounded bg-slate-900/90 px-3 py-1.5 text-xs text-white">
      {tr("Select a candle to start a new replay and hide the candles to its right.", "یک کندل را انتخاب کنید تا بک‌تست تازه از همان‌جا شروع شود و کندل‌های سمت راست پنهان شوند.")}
    </div>}
    {notice&&<div role="status" className="absolute bottom-14 right-3 z-40 flex items-center gap-3 rounded-lg bg-slate-900 px-4 py-2 text-xs text-white">{notice}<button type="button" aria-label="Dismiss" onClick={()=>setNotice("")}><X size={14}/></button></div>}
  </div>;
}
