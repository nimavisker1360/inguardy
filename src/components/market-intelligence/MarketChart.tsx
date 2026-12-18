"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CandlestickSeries, ColorType, CrosshairMode, createChart, createSeriesMarkers, LineSeries, type AutoscaleInfoProvider, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "@/lib/market-intelligence/types";

export type PriceBand = { from?: number; to?: number; low?: number; high?: number; color: string; alpha: number; label?: string; detail?: string };
type Chart = { api: IChartApi; candles: ISeriesApi<"Candlestick">; line: ISeriesApi<"Line">; markers: ISeriesMarkersPluginApi<Time> };
const theme = (dark: boolean) => ({
  layout: { background: { type: ColorType.Solid as const, color: "transparent" }, textColor: dark ? "#94a3b8" : "#52657c", attributionLogo: true, fontFamily: "inherit" },
  grid: { vertLines: { color: dark ? "#222d3b" : "#e4eaf2" }, horzLines: { color: dark ? "#222d3b" : "#e4eaf2" } },
  timeScale: { borderColor: dark ? "#303c4c" : "#dce5ef", timeVisible: true, secondsVisible: false, rightOffset: 5 },
  rightPriceScale: { borderColor: dark ? "#303c4c" : "#dce5ef", scaleMargins: { top: 0.09, bottom: 0.09 } },
});

export function MarketChart({ candles, bands = [], line = false, precision = 5, fitKey, follow = false, scalePrices = [], height = "h-[350px] sm:h-[465px]", empty, badge, highlightedTime, highlightRequest, heatmapHelp }:
  { candles: Candle[]; bands?: PriceBand[]; line?: boolean; precision?: number; fitKey: string; follow?: boolean; scalePrices?: number[]; height?: string; empty?: string; badge?: string; highlightedTime?: number; highlightRequest?: number; heatmapHelp?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const chart = useRef<Chart | null>(null);
  const updateOverlay = useRef<() => void>(() => {});
  const mode = useRef({ line, bands, candles, scalePrices });
  const lastFit = useRef("");
  const [tooltip, setTooltip] = useState<string>();
  const [ready, setReady] = useState(false);
  const helpId = useId();

  useEffect(() => {
    if (!host.current || !overlay.current) return;
    const element = host.current;
    const canvas = overlay.current;
    const api = createChart(element, {
      autoSize: true, ...theme(document.documentElement.classList.contains("dark")),
      crosshair: { mode: CrosshairMode.Normal },
    });
    const candleSeries = api.addSeries(CandlestickSeries, {
      upColor: "#17af87", downColor: "#ee6570", borderVisible: false, wickUpColor: "#17af87", wickDownColor: "#ee6570",
      autoscaleInfoProvider: (original: Parameters<AutoscaleInfoProvider>[0]) => {
        const info = original();
        const prices = mode.current.scalePrices;
        if (!info?.priceRange || !prices.length) return info;
        return { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, ...prices), maxValue: Math.max(info.priceRange.maxValue, ...prices) } };
      },
    });
    const lineSeries = api.addSeries(LineSeries, { color: "#389cf5", lineWidth: 2 });
    chart.current = { api, candles: candleSeries, line: lineSeries, markers: createSeriesMarkers(candleSeries) };
    setReady(true);
    let frame = 0;
    let keyboardZone = -1;
    let zones: { x: number; y: number; w: number; h: number; detail: string }[] = [];

    function draw() {
      frame = 0;
      zones = [];
      const width = api.timeScale().width();
      const height = api.panes()[0]?.getHeight() ?? 0;
      if (!width || !height) return;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = width + "px";
        canvas.style.height = height + "px";
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const series = mode.current.line ? lineSeries : candleSeries;
      const range = api.timeScale().getVisibleRange();
      const data = mode.current.candles;
      if (!range || !data.length) return;
      function x(time: number) {
        const scale = api.timeScale();
        const exact = scale.timeToCoordinate(time as UTCTimestamp);
        if (exact !== null) return exact;
        let low = 0;
        let high = data.length;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          if (data[mid].time < time) low = mid + 1;
          else high = mid;
        }
        if (low === 0 || low === data.length) return null;
        const before = scale.timeToCoordinate(data[low - 1].time as UTCTimestamp);
        const after = scale.timeToCoordinate(data[low].time as UTCTimestamp);
        if (before === null || after === null) return null;
        return before + (after - before) * (time - data[low - 1].time) / (data[low].time - data[low - 1].time);
      }

      for (const band of mode.current.bands) {
        if ((band.from !== undefined && band.from > Number(range.to)) || (band.to !== undefined && band.to < Number(range.from))) continue;
        const from = band.from === undefined ? 0 : x(band.from) ?? 0;
        const to = band.to === undefined ? width : x(band.to) ?? width;
        const high = band.high === undefined ? 0 : series.priceToCoordinate(band.high);
        const low = band.low === undefined ? height : series.priceToCoordinate(band.low);
        if (high === null || low === null) continue;
        const h = Math.max(3, low - high);
        const w = Math.max(3, to - from);
        ctx.fillStyle = band.color;
        ctx.globalAlpha = band.alpha;
        ctx.fillRect(from, high - (h === 3 ? 1.5 : 0), w, h);
        if (band.label && w > 38) {
          ctx.globalAlpha = 0.95;
          ctx.font = "600 10px system-ui";
          ctx.fillText(band.label, Math.max(4, from + 5), Math.max(13, high + 13), w - 8);
        }
        if (band.detail) zones.push({ x: from, y: high - 4, w, h: Math.max(h + 6, 9), detail: band.detail });
      }
    }

    function requestDraw() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    const crosshair: Parameters<IChartApi["subscribeCrosshairMove"]>[0] = ({ point }) => {
      const zone = point && zones.findLast(region => point.x >= region.x && point.x <= region.x + region.w && point.y >= region.y && point.y <= region.y + region.h);
      setTooltip(zone ? zone.detail : undefined);
    };
    function focusHeatmap() {
      keyboardZone = zones.length - 1;
      setTooltip(zones[keyboardZone]?.detail);
    }
    function browseHeatmap(event: KeyboardEvent) {
      if (event.key === "Escape") setTooltip(undefined);
      if (!zones.length || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault();
      keyboardZone = (keyboardZone + (event.key === "ArrowUp" ? 1 : -1) + zones.length) % zones.length;
      setTooltip(zones[keyboardZone]?.detail);
    }
    const hideTooltip = () => setTooltip(undefined);
    const observer = new ResizeObserver(requestDraw);
    observer.observe(element);
    api.timeScale().subscribeVisibleLogicalRangeChange(requestDraw);
    api.subscribeCrosshairMove(crosshair);
    api.subscribeClick(crosshair);
    element.addEventListener("focus", focusHeatmap);
    element.addEventListener("blur", hideTooltip);
    element.addEventListener("keydown", browseHeatmap);
    element.addEventListener("pointermove", requestDraw);
    element.addEventListener("wheel", requestDraw, { passive: true });
    const themeObserver = new MutationObserver(() => {
      api.applyOptions(theme(document.documentElement.classList.contains("dark")));
      requestDraw();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-dashboard-theme"] });
    updateOverlay.current = requestDraw;
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      themeObserver.disconnect();
      element.removeEventListener("pointermove", requestDraw);
      element.removeEventListener("wheel", requestDraw);
      element.removeEventListener("focus", focusHeatmap);
      element.removeEventListener("blur", hideTooltip);
      element.removeEventListener("keydown", browseHeatmap);
      api.unsubscribeCrosshairMove(crosshair);
      api.unsubscribeClick(crosshair);
      api.remove();
      chart.current = null;
      lastFit.current = "";
    };
  }, []);

  useEffect(() => {
    mode.current = { line, bands, candles, scalePrices };
    if (!bands.length) setTooltip(undefined);
    updateOverlay.current();
  }, [line, bands, candles, scalePrices]);

  useEffect(() => {
    const item = chart.current;
    if (!item || !ready) return;
    const priceFormat = { type: "price" as const, precision, minMove: 10 ** -precision };
    item.line.applyOptions({ visible: line, priceFormat });
    item.candles.applyOptions({ visible: !line, priceFormat });
    item.candles.setData(candles.map(candle => ({ ...candle, time: candle.time as UTCTimestamp })));
    item.line.setData(candles.map(candle => ({ time: candle.time as Time, value: candle.close })));
    if (candles.length && lastFit.current !== fitKey) {
      lastFit.current = fitKey;
      item.api.timeScale().fitContent();
    } else if (follow && candles.length) {
      const scale = item.api.timeScale();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) scale.scrollToPosition(scale.options().rightOffset, false);
      else scale.scrollToRealTime();
    }
    updateOverlay.current();
  }, [candles, fitKey, follow, line, precision, ready]);

  const selectedIndex = highlightedTime === undefined ? -1 : candles.findIndex(candle => candle.time === highlightedTime);
  useEffect(() => {
    const item = chart.current;
    if (!item || !ready) return;
    item.markers.setMarkers(selectedIndex < 0 ? [] : [{
      time: highlightedTime as UTCTimestamp, position: "aboveBar", shape: "circle", color: "#0284c7", size: 1.3,
    }]);
    if (selectedIndex < 0) return;
    const scale = item.api.timeScale();
    const range = scale.getVisibleLogicalRange();
    if (!range || (selectedIndex >= range.from + 1 && selectedIndex <= range.to - 1)) return;
    const half = Math.max(4, (range.to - range.from) / 2);
    scale.setVisibleLogicalRange({ from: selectedIndex - half, to: selectedIndex + half });
  }, [highlightedTime, selectedIndex, ready, highlightRequest]);

  return (
    <div dir="ltr" className={`relative isolate overflow-hidden bg-[var(--mi-chart)] ${height}`}>
      <div aria-label="Interactive market chart" aria-describedby={heatmapHelp ? helpId : undefined} tabIndex={heatmapHelp ? 0 : undefined}
        data-highlighted-time={selectedIndex < 0 ? undefined : highlightedTime} className="absolute inset-0 focus-visible:outline-offset-[-3px]" ref={host} />
      {heatmapHelp && <p id={helpId} className="sr-only">{heatmapHelp}</p>}
      <canvas ref={overlay} className="pointer-events-none absolute left-0 top-0" aria-hidden="true" />
      {badge && <span className="pointer-events-none absolute left-3 top-3 max-w-[85%] rounded bg-[var(--mi-card)] px-2 py-1 text-[10px] font-semibold text-[var(--mi-text)] shadow-sm">{badge}</span>}
      {!candles.length && <div className="pointer-events-none absolute inset-0 grid place-items-center p-5"><span className="rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] p-3 text-center text-sm text-[var(--mi-muted)]">{empty ?? "Waiting for observations"}</span></div>}
      {tooltip && <div role="status" className="pointer-events-none absolute bottom-9 left-3 max-w-[90%] whitespace-pre-line rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2 text-xs shadow-lg">{tooltip}</div>}
    </div>
  );
}
