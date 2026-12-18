"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, ColorType, createChart, type UTCTimestamp } from "lightweight-charts";
import {frameRange,type Frame,type Offer} from "@/lib/market-history";
import type { Candle } from "@/server/market/market-data-service";
import { button, panel, primary, field, Field, muted } from "@/components/backtest/ai/ui";
import { definitions, type Feature } from "@/lib/ai-backtest/features";
const url = "/api/backtest/history";
type View = { bars: Candle[]; at: string; levels: Partial<Record<Feature, number | null>> };
export default function History() {
  const [items, set] = useState<Offer[]>([]),
    [offer, select] = useState<Offer>(),
    [date, setDate] = useState(""),
    [frame, setFrame] = useState("M5");
  const [view, show] = useState<View>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const range=offer?frameRange(offer,frame as Frame):undefined
  const host = useRef<HTMLDivElement>(null);
  function choose(o: Offer) {
    select(o);
    setFrame(o.frames.includes("M5") ? "M5" : o.frames[0]);
    setDate(o.last);
    show(undefined);
  }
  useEffect(() => {
    fetch(url, { cache: "no-store" })
      .then((r) => r.json())
      .then(({ items }) => {
        if (items?.length) {
          set(items);
          choose(items[0]);
        } else fail("No authorized archive available.");
      })
      .catch(() => fail("Unable to load archives."));
  }, []);
  useEffect(() => {
    if (!view || !host.current || !offer) return;
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8492a9" },
      timeScale: { timeVisible: true },
      grid: { vertLines: { color: "#94a3b822" }, horzLines: { color: "#94a3b822" } },
    });
    const tick = offer.profile.instrument.tickSize;
    const series = chart.addSeries(CandlestickSeries, {
      priceFormat: { type: "price", precision: Math.max(0, -Math.floor(Math.log10(tick))), minMove: tick },
    });
    series.setData(view.bars.map((b) => ({ ...b, time: (Date.parse(b.time) / 1000) as UTCTimestamp })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [view, offer]);
  async function load(next = false) {
    if (!offer || !date) return;
    wait(true);
    fail("");
    try {
      const params = new URLSearchParams({
        version: offer.version,
        frame,
        at: next && view ? view.at : date + "T12:00:00.000Z",
      });
      if (next) params.set("next", "1");
      const r = await fetch(url + "?" + params, { cache: "no-store" });
      const data = await r.json();
      if (!r.ok) fail(data.error ?? "Access unavailable.");
      else show(data);
    } catch {
      fail("History unavailable.");
    } finally {
      wait(false);
    }
  }
  return (
    <main className="space-y-4" dir="ltr">
      <div className={panel + " space-y-4"}>
        <Link href="/dashboard/backtest" className={muted}>
          ← Market Replay
        </Link>
        <h1 className="text-xl font-semibold">Inguardy Market Data · Replay</h1>
        {offer&&<div className="space-y-1 break-words text-sm"><b>{offer.description} · Historical archive</b>
        <p>Available historical range · {range?.first} – {range?.last} UTC · {offer.frames.join(" / ")}</p>
        <p>Gaps checked on load · 0 runs · 0 AI credits · estimated 1–5 seconds</p></div>}
        <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-3">
          <Field label="Instrument">
            <select
              className={field}
              value={offer?.version}
              onChange={(e) => choose(items.find((o) => o.version === e.target.value)!)}
            >
              {items.map((o) => (
                <option key={o.version} value={o.version}>
                  {o.symbol} · {o.description}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Timeframe">
            <select
              className={field}
              value={frame}
              onChange={(e) => {
                show(undefined);
                setFrame(e.target.value);
                if(offer)setDate(frameRange(offer,e.target.value as Frame).last);
              }}
            >
              {offer?.frames.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </Field>
          <Field label="Start at 12:00 UTC">
            <input
              className={field}
              type="date"
              value={date}
              min={range?.first}
              max={range?.last}
              onChange={(e) => {
                show(undefined);
                setDate(e.target.value);
              }}
            />
          </Field>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button className={primary} disabled={!date || busy} onClick={() => void load()}>
            Start replay
          </button>
          <button className={button} disabled={!view || busy} onClick={() => void load(true)}>
            Next closed bar
          </button>
          <span>{busy ? "Loading…" : view?.at}</span>
        </div>
        {error && <p role="alert">{error}</p>}
        <div ref={host} className="h-[390px]" />
        <p className={muted + " break-all"}>{offer?.credit}</p>
      </div>
      {view && (
        <section className={panel}>
          <h2 className="font-semibold">Liquidity Radar · OHLC structure</h2>
          <p className={muted}>
            Price patterns only. No order book, tick flow or depth. London session 08–16. Direction +1 bullish, −1
            bearish, 0 neutral.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
            {Object.entries(view.levels).map(([key, v]) => (
              <div title={definitions[key as Feature]} key={key}>
                <span className={muted}>{key}</span>
                <div>{v ?? "—"}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
