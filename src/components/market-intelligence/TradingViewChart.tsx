"use client";

import { useEffect, useRef, useState } from "react";
import { parseDashboardTheme, type DashboardTheme } from "@/lib/dashboard-theme";
import { Empty, Fullscreen, Panel, control, muted, useMarketLanguage } from "./shared";

const symbols = [
  { pair: "XAU/USD", id: "OANDA:XAUUSD", venue: "OANDA", group: "Metals" },
  { pair: "XAG/USD", id: "OANDA:XAGUSD", venue: "OANDA", group: "Metals" },
  { pair: "EUR/USD", id: "OANDA:EURUSD", venue: "OANDA", group: "Forex" },
  { pair: "GBP/USD", id: "OANDA:GBPUSD", venue: "OANDA", group: "Forex" },
  { pair: "USD/JPY", id: "OANDA:USDJPY", venue: "OANDA", group: "Forex" },
  { pair: "USD/CHF", id: "OANDA:USDCHF", venue: "OANDA", group: "Forex" },
  { pair: "AUD/USD", id: "OANDA:AUDUSD", venue: "OANDA", group: "Forex" },
  { pair: "USD/CAD", id: "OANDA:USDCAD", venue: "OANDA", group: "Forex" },
  { pair: "NZD/USD", id: "OANDA:NZDUSD", venue: "OANDA", group: "Forex" },
  { pair: "BTC/USD", id: "COINBASE:BTCUSD", venue: "Coinbase", group: "Crypto" },
  { pair: "ETH/USD", id: "COINBASE:ETHUSD", venue: "Coinbase", group: "Crypto" },
] as const;

type TradingViewSymbol = (typeof symbols)[number];
const intervals = { "1": "1m", "5": "5m", "15": "15m", "30": "30m", "60": "1h", "240": "4h", D: "1D", W: "1W" } as const;
type Interval = keyof typeof intervals;
const groups = ["Forex", "Metals", "Crypto"] as const;

export function TradingViewChart({ initialSymbol, preferenceKey }: { initialSymbol?: string; preferenceKey: string }) {
  const { tr } = useMarketLanguage();
  const target = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<DashboardTheme | null>(null);
  const [preferences, setPreferences] = useState<{ symbol: TradingViewSymbol; interval: Interval } | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let saved: { symbol?: unknown; interval?: unknown } | null = null;
    try { saved = JSON.parse(window.localStorage.getItem(preferenceKey) ?? "null"); } catch { /* Storage is optional. */ }
    const requested = symbols.find(item => item.pair === initialSymbol || item.id === initialSymbol);
    const symbol = requested ?? symbols.find(item => item.id === saved?.symbol) ?? symbols[0];
    const interval = typeof saved?.interval === "string" && Object.hasOwn(intervals, saved.interval) ? saved.interval as Interval : "15";
    setPreferences({ symbol, interval });
  }, [initialSymbol, preferenceKey]);

  function save(symbol: TradingViewSymbol, interval: Interval) {
    setPreferences({ symbol, interval });
    try { window.localStorage.setItem(preferenceKey, JSON.stringify({ symbol: symbol.id, interval })); } catch { /* Storage is optional. */ }
  }

  useEffect(() => {
    const shell = target.current?.closest<HTMLElement>("[data-dashboard-theme]") ?? document.documentElement;
    const updateTheme = () => setTheme(parseDashboardTheme(shell.dataset.dashboardTheme));
    updateTheme();
    const observer = new MutationObserver(updateTheme);
    observer.observe(shell, { attributeFilter: ["data-dashboard-theme"] });
    return () => observer.disconnect();
  }, []);

  const symbol = preferences?.symbol ?? symbols[0];
  const interval = preferences?.interval ?? "15";
  const filter = query.trim().replace(/\//g, "").toUpperCase();
  const matches = symbols.filter(item => item.id.includes(filter) || item.group.toUpperCase().includes(filter));
  return <div className="market-tradingview min-w-0" ref={target}>
    <Panel title="TradingView" className="market-tradingview-panel" aside={<div className="flex min-w-0 flex-wrap items-center gap-2">
      <input type="search" className={control + " w-32 min-w-0"} aria-label={tr("Search featured markets", "جست‌وجوی بازارها")}
        placeholder={tr("Search symbols", "جست‌وجوی نماد")} value={query} onChange={event => setQuery(event.target.value)} />
      <select className={control} aria-label={tr("TradingView featured markets", "بازارهای منتخب TradingView")}
        value={symbol.id} onChange={event => {
          const selected = symbols.find(item => item.id === event.target.value);
          if (selected) { save(selected, interval); setQuery(""); }
        }}>
        {!matches.includes(symbol) && <option value={symbol.id}>{symbol.pair} · {symbol.venue}</option>}
        {groups.map(group => {
          const options = matches.filter(item => item.group === group);
          return options.length > 0 && <optgroup key={group} label={group}>
            {options.map(item => <option key={item.id} value={item.id}>{item.pair} · {item.venue}</option>)}
          </optgroup>;
        })}
      </select>
      <select className={control} aria-label={tr("Saved chart timeframe", "بازهٔ زمانی ذخیره‌شده")} value={interval}
        onChange={event => save(symbol, event.target.value as Interval)}>
        {Object.entries(intervals).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <Fullscreen target={target} />
    </div>}>
      {theme && preferences && <TradingViewEmbed key={symbol.id + theme + interval} symbol={symbol} theme={theme} interval={interval} />}
    </Panel>
  </div>;
}

function TradingViewEmbed({ symbol, theme, interval }: { symbol: TradingViewSymbol; theme: DashboardTheme; interval: Interval }) {
  const { tr } = useMarketLanguage();
  const mount = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const ticker = symbol.id.split(":")[1];
  const url = `https://www.tradingview.com/symbols/${ticker}/?exchange=${symbol.id.split(":")[0]}`;

  useEffect(() => {
    const container = mount.current;
    if (!container) return;

    // TradingView manages the hosted chart and its controls inside the iframe.
    const embed = document.createElement("div");
    embed.className = "tradingview-widget-container";
    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    const copyright = document.createElement("div");
    copyright.className = "tradingview-widget-copyright";
    const link = document.createElement("a");
    link.href = url;
    link.rel = "noopener nofollow";
    link.target = "_blank";
    const text = document.createElement("span");
    text.className = "blue-text";
    text.textContent = ticker + " chart";
    link.appendChild(text);
    const trademark = document.createElement("span");
    trademark.className = "trademark";
    trademark.textContent = " by TradingView";
    copyright.append(link, trademark);
    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.async = true;
    script.textContent = JSON.stringify({
      symbol: symbol.id,
      interval,
      timezone: "Etc/UTC",
      theme,
      style: "1",
      locale: "en",
      autosize: true,
      allow_symbol_change: true,
      hide_top_toolbar: false,
      hide_side_toolbar: false,
    });

    const timeout = window.setTimeout(() => setStatus("failed"), 20_000);
    const loaded = (event: Event) => {
      if (event.target instanceof HTMLIFrameElement) {
        window.clearTimeout(timeout);
        setStatus("ready");
      }
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      setStatus("failed");
    };
    container.addEventListener("load", loaded, true);
    embed.append(widget, copyright, script);
    container.appendChild(embed);
    return () => {
      window.clearTimeout(timeout);
      container.removeEventListener("load", loaded, true);
      script.onerror = null;
      container.replaceChildren();
    };
  }, [symbol, theme, interval, attempt, ticker, url]);

  return <div className="market-tradingview-embed">
    <div ref={mount} className="market-tradingview-frame" dir="ltr" />
    {status !== "ready" && <div className="market-tradingview-status">
      {status === "loading"
        ? <p className={`p-4 text-sm ${muted}`} role="status">{tr("Loading TradingView chart…", "در حال بارگیری نمودار TradingView…")}</p>
        : <Empty title={tr("TradingView chart could not load", "نمودار TradingView بارگیری نشد")}>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={control} onClick={() => { setStatus("loading"); setAttempt(value => value + 1); }}>
              {tr("Retry chart", "تلاش دوباره")}
            </button>
            <a className={control} href={url} rel="noopener nofollow" target="_blank">
              {tr("Open on TradingView", "باز کردن در TradingView")}
            </a>
          </div>
        </Empty>}
    </div>}
  </div>;
}
