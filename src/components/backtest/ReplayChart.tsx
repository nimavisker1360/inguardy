"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { TradeAnalysisChart, type ChartSurface, type ReplayStartPicker } from "@/components/journal/TradeAnalysisChart";
import type { BacktestPriceLevel, SimulatedPosition } from "@/lib/backtest-simulation";
import type { ChartTimeframe } from "@/lib/chart-analysis";
import { cn } from "@/lib/utils";

export type ReplayCandle = { time: string; open: number; high: number; low: number; close: number; volume?: number };
type ReplayChartProps = {
  live?: boolean;
  chartKey?: string;
  sessionId: string | null;
  symbol: string;
  timeframe: ChartTimeframe;
  candles: ReplayCandle[];
  emptyMessage: string;
  loadingMessage: string;
  loading: boolean;
  language: "en" | "fa";
  onTimeframeChange: (timeframe: ChartTimeframe) => void;
  onPause: () => void;
  startPicker?: ReplayStartPicker;
  position?: SimulatedPosition | null;
  onPositionChange?: (level: BacktestPriceLevel, price: number) => void;
  entryLocked?: boolean;
  fullscreenContainerRef: RefObject<HTMLElement | null>;
  className?: string;
};

function PositionOverlay({ surface, position, onChange, entryLocked }: {
  surface: ChartSurface; position: SimulatedPosition | null | undefined;
  onChange: ReplayChartProps["onPositionChange"]; entryLocked: boolean;
}) {
  const rootRef = useRef<SVGSVGElement>(null);
  const [anchor, setAnchor] = useState({ id: position?.id, ratio: .48 });
  const [dragging, setDragging] = useState<BacktestPriceLevel | null>(null);
  const autoScaleRef = useRef(true);
  const currentRef = useRef({ surface, onChange });
  currentRef.current = { surface, onChange };
  const locked = position?.status === "WON" || position?.status === "LOST";

  useEffect(() => {
    if (!dragging || locked || surface.drawing) return;
    const move = (event: PointerEvent) => {
      const { surface: current, onChange: change } = currentRef.current;
      const bounds = rootRef.current?.getBoundingClientRect();
      if (!bounds || !current.series) return;
      const y = Math.max(0, Math.min(event.clientY - bounds.top, current.height));
      const price = current.series.coordinateToPrice(y);
      if (dragging === "entry") {
        const x = Math.max(24, Math.min(event.clientX - bounds.left, Math.max(24, current.width - 150)));
        setAnchor({ id: position?.id, ratio: x / Math.max(current.width, 1) });
      }
      if (price !== null && Number.isFinite(price)) change?.(dragging, price);
    };
    const stop = () => { currentRef.current.surface.series?.priceScale().setAutoScale(autoScaleRef.current); setDragging(null); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging, locked, surface.drawing, position?.id]);

  if (!position || locked || !surface.series || !surface.width) return null;
  const entry = surface.series.priceToCoordinate(position.entry);
  const stop = surface.series.priceToCoordinate(position.stopLoss);
  const target = surface.series.priceToCoordinate(position.takeProfit);
  if (entry === null || stop === null || target === null) return null;
  const ratio = anchor.id === position.id ? anchor.ratio : .48;
  const left = Math.max(24, Math.min(surface.width * ratio, Math.max(24, surface.width - 150)));
  const right = surface.width - 6;
  const label = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 5 });
  function handle(level: BacktestPriceLevel, y: number, color: string, title: string, price: number) {
    const disabled = surface.drawing || !onChange || (position?.status === "OPEN" && level === "entry" && entryLocked);
    return <g key={level}>
      <line x1={left} x2={right} y1={y} y2={y} stroke={color} strokeWidth={2}/>
      <rect x={right - 130} y={y - 10} width={130} height={20} rx={4} fill={color}/>
      <text x={right - 5} y={y + 4} textAnchor="end" fill="white" fontSize={10} fontFamily="Arial">{title} {label(price)}</text>
      <rect role="button" tabIndex={-1} aria-label={level === "entry" ? "Drag Entry horizontally and vertically" : `Drag ${title}`} aria-disabled={disabled} x={left - 8} y={y - 8} width={16} height={16} rx={4} fill={color} stroke="white" strokeWidth={2} pointerEvents={disabled?"none":"all"} style={{cursor:level==="entry"?"move":"ns-resize",touchAction:"none"}} onPointerDown={event=>{
        event.preventDefault();event.stopPropagation();event.currentTarget.setPointerCapture(event.pointerId);
        if(surface.series){autoScaleRef.current=surface.series.priceScale().options().autoScale;surface.series.priceScale().setAutoScale(false);}
        setDragging(level);
      }}/>
    </g>;
  }
  return <svg ref={rootRef} data-chart-position="true" aria-label="Simulated position" className={cn("pointer-events-none absolute left-0 top-0 overflow-hidden",surface.drawing?"z-10":"z-[13]")} width={surface.width} height={surface.height}>
    <rect x={left} y={Math.min(entry,target)} width={Math.max(0,right-left)} height={Math.max(2,Math.abs(entry-target))} fill="#10b98130"/>
    <rect x={left} y={Math.min(entry,stop)} width={Math.max(0,right-left)} height={Math.max(2,Math.abs(entry-stop))} fill="#f43f5e30"/>
    {handle("takeProfit",target,"#059669","TP",position.takeProfit)}
    {handle("entry",entry,"#2563eb","ENTRY",position.entry)}
    {handle("stopLoss",stop,"#e11d48","SL",position.stopLoss)}
    <text x={(left+right)/2} y={(entry+stop)/2} textAnchor="middle" fill="#475569" fontFamily="Arial" fontSize={11}>{position.direction} · {position.status}</text>
  </svg>;
}

export function ReplayChart({ live = false, chartKey, sessionId, symbol, timeframe, candles, emptyMessage, loadingMessage, loading, language, onTimeframeChange, onPause, startPicker, position, onPositionChange, entryLocked = false, fullscreenContainerRef, className }: ReplayChartProps) {
  return <div className={cn("flex h-[600px] min-h-0 min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131722] lg:h-full",className)}>
    <TradeAnalysisChart key={sessionId ?? `${chartKey}:${symbol}`} tradeId={`replay-${sessionId ?? `${chartKey}:${symbol}`}`} symbol={symbol} direction="BUY" status="REPLAY" entryPrice={null} exitPrice={null} stopLoss={null} takeProfit={null} openedAt={null} closedAt={null} language={language}
      fullscreenContainerRef={fullscreenContainerRef}
      replay={{live,sessionId,candles,timeframe,loading,emptyMessage,loadingMessage,priceLevels:position&&!startPicker?.active&&!['WON','LOST'].includes(position.status)?[position.entry,position.stopLoss,position.takeProfit]:[],onTimeframeChange,onPause,startPicker,renderOverlay:surface=><PositionOverlay surface={surface} position={position} onChange={onPositionChange} entryLocked={entryLocked}/>}}/>
  </div>;
}
