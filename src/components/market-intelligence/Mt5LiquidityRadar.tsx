"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { ArrowDown, Radio } from "lucide-react";
import { liquidityEvents } from "@/lib/market-intelligence/liquidity-observation";
import { liquidityTime } from "@/lib/market-intelligence/liquidity-radar";
import { mt5DepthMetrics, mt5Spread, type Mt5MarketDepth, type Mt5MarketFeed, type Mt5RadarSource } from "@/lib/market-intelligence/mt5-market";
import { marketPath } from "@/lib/market-intelligence/types";
import { ObservationForm } from "./LiquidityObservationForm";
import { MarketChart } from "./MarketChart";
import { Fullscreen, Metric, Panel, activeControl, control, muted, number, signed, useMarketLanguage } from "./shared";

const formatQty = new Intl.NumberFormat("en", { maximumSignificantDigits: 12 });
const labelClass = `grid min-w-0 gap-1 text-xs ${muted}`;

function useMt5Market(accountId?: string, symbol?: string, enabled = true) {
  const url = accountId ? "/api/market-intelligence/mt5?" + new URLSearchParams({ accountId, ...(symbol && { symbol }) }) : null;
  const [state, setState] = useState<{ url: string; feed?: Mt5MarketFeed; inaccessible?: boolean }>({ url: "" });
  useEffect(() => {
    if (!url || !enabled) return;
    let request: AbortController | null = null;
    let timer: number | undefined;
    let disposed = false;
    let retry = 3000;

    async function refresh() {
      if (!url || disposed || document.hidden || request) return;
      const active = new AbortController();
      request = active;
      let repeat = true;
      try {
        const response = await fetch(url, { signal: active.signal, cache: "no-store" });
        if (active.signal.aborted || disposed) return;
        if ([401, 403, 404].includes(response.status)) {
          repeat = false;
          setState({ url, inaccessible: true });
          return;
        }
        if (!response.ok) throw new Error();
        const feed = await response.json() as Mt5MarketFeed;
        if (active.signal.aborted || disposed) return;
        retry = Math.min(30_000, Math.max(2500, feed.pollMs || 3000));
        repeat = symbol ? feed.connection !== "symbolUnavailable" : !feed.symbols;
        setState({ url, feed });
      } catch {
        if (active.signal.aborted || disposed) return;
        retry = Math.min(30_000, retry * 2);
        // Keep collected history during transport failure and suppress current values.
        setState(previous => ({ url, feed: { ...(previous.url === url ? previous.feed : null), connection: "disconnected", pollMs: retry,
          lastReceivedAt: previous.url === url ? previous.feed?.lastReceivedAt ?? null : null } }));
      } finally {
        if (request === active) {
          request = null;
          if (repeat && !disposed && !active.signal.aborted && !document.hidden) timer = window.setTimeout(refresh, retry);
        }
      }
    }

    function visibility() {
      window.clearTimeout(timer);
      if (document.hidden) {
        request?.abort();
        request = null;
        if (symbol) setState(previous => previous.url !== url || !previous.feed ? previous : { ...previous, feed: { ...previous.feed, connection: "checking" } });
      } else void refresh();
    }
    document.addEventListener("visibilitychange", visibility);
    void refresh();
    return () => {
      disposed = true;
      request?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled, symbol, url]);
  return state.url === url ? state : undefined;
}

export function Mt5LiquidityRadar({ sources, workspace, onExample }: {
  sources: Mt5RadarSource[]; workspace: RefObject<HTMLDivElement | null>; onExample?: () => void;
}) {
  const { tr } = useMarketLanguage();
  const [accountId, setAccountId] = useState(sources.find(source => source.connection === "direct")?.id ?? sources[0]?.id ?? "");
  const account = sources.find(source => source.id === accountId);
  return <>
    <Panel title={tr("MT5 market-data source", "منبع دادهٔ بازار MT5")}>
      <div className="flex flex-wrap items-end gap-3 p-3">
        {sources.length > 0 && <label className={labelClass}>{tr("Trading account", "حساب معاملاتی")}
          <select className={control} value={accountId} onChange={event => setAccountId(event.target.value)}>
            {sources.map(source => <option key={source.id} value={source.id}>{source.name}{source.server ? ` · ${source.server}` : ""}</option>)}
          </select>
        </label>}
        <Link href="/dashboard/accounts" className={control}>{tr("Open trading accounts", "باز کردن حساب‌های معاملاتی")}</Link>
      </div>
    </Panel>
    {account?.connection === "direct" ? <Mt5AccountFeed key={account.id} account={account} workspace={workspace} /> : <Panel>
      <div className="space-y-2 p-4">
        <h2 className="font-semibold">{account ? tr("Direct MT5 connection required", "اتصال مستقیم MT5 لازم است") : tr("No MT5 source connected", "منبع MT5 متصل نیست")}</h2>
        <p className={`text-sm ${muted}`}>{account?.connection === "journal"
          ? tr("The trade recorder sends journal events. Add a direct MT5 connection in Accounts to check market data.", "ثبت‌کنندهٔ معاملات رخدادهای دفتر روزانه را می‌فرستد. برای بررسی دادهٔ بازار یک اتصال مستقیم MT5 اضافه کنید.")
          : tr("Use Accounts to connect or resume an MT5 account. Then choose a symbol shown in Market Watch on the connected terminal.", "از حساب‌ها برای اتصال یا از سرگیری حساب MT5 استفاده کنید. سپس نمادی را از دیده‌بان بازار پایانه انتخاب کنید.")}</p>
        <div className="flex flex-wrap gap-2">
          {onExample && <button type="button" className={control + " " + activeControl} onClick={onExample}>{tr("Open educational example", "باز کردن نمونهٔ آموزشی")}</button>}
          <Link className={control} href={marketPath + "/chart"}>{tr("Open market price chart", "باز کردن نمودار قیمت بازار")}</Link>
        </div>
      </div>
    </Panel>}
  </>;
}

function useStatusCopy() {
  const { tr } = useMarketLanguage();
  return {
    connection: {
      checking: tr("Checking terminal connection", "در حال بررسی اتصال پایانه"),
      connected: tr("Terminal connected", "پایانه متصل است"),
      disconnected: tr("Connection interrupted. Keep the bridge terminal open and signed in to this account.", "اتصال قطع شد. پایانه را باز نگه دارید و به همین حساب وارد شوید."),
      busy: tr("The terminal is busy. Retrying shortly.", "پایانه مشغول است. به‌زودی دوباره تلاش می‌شود."),
      upgrade: tr("The Windows bridge needs a market-data update. The bridge operator installs it on the terminal computer.", "رابط ویندوز به‌روزرسانی دادهٔ بازار لازم دارد. اپراتور آن را روی رایانهٔ پایانه نصب می‌کند."),
      error: tr("The market-data request failed. Liquidity Radar will retry.", "درخواست دادهٔ بازار ناموفق بود. رادار دوباره تلاش می‌کند."),
      symbolUnavailable: tr("This exact symbol is unavailable. Check its name and visibility in the terminal’s Market Watch.", "این نماد در دسترس نیست. نام و نمایش آن را در دیده‌بان بازار پایانه بررسی کنید."),
    },
    quote: {
      checking: tr("Checking quotes", "در حال بررسی مظنه‌ها"), available: tr("Prices available", "قیمت‌ها در دسترس‌اند"),
      missing: tr("No valid bid and ask yet", "هنوز مظنهٔ خرید و فروش معتبر نیست"), stale: tr("Last quote is stale", "آخرین مظنه قدیمی است"),
      disconnected: tr("Prices disconnected", "اتصال قیمت‌ها قطع است"),
    },
    depth: {
      checking: tr("Checking broker depth", "در حال بررسی عمق کارگزار"),
      available: tr("Broker depth available", "عمق کارگزار در دسترس است"),
      partial: tr("Depth is available on one side", "عمق فقط در یک سمت در دسترس است"),
      empty: tr("Depth is temporarily empty", "عمق موقتاً خالی است"),
      unsupported: tr("MT5 reports that depth is unsupported", "MT5 عمق را پشتیبانی نمی‌کند"),
      subscriptionFailed: tr("The broker depth subscription failed", "اشتراک عمق کارگزار ناموفق بود"),
      readFailed: tr("No valid volume-bearing depth was received", "عمق معتبر دارای حجم دریافت نشد"),
      stale: tr("Last depth snapshot is stale", "آخرین نمای عمق قدیمی است"),
      disconnected: tr("Depth disconnected", "اتصال عمق قطع است"),
    },
  };
}

function Mt5AccountFeed({ account, workspace }: { account: Mt5RadarSource; workspace: RefObject<HTMLDivElement | null> }) {
  const { tr } = useMarketLanguage();
  const [symbol, setSymbol] = useState("");
  const [exact, setExact] = useState("");
  const catalogue = useMt5Market(account.id, undefined, !symbol);
  const request = catalogue?.feed;
  const copy = useStatusCopy();
  const listId = useId();
  return <>
    <Panel>
      <div className="space-y-2 p-3">
        <p className={`text-sm ${muted}`}>{tr("Choose the exact broker symbol visible in MT5 Market Watch. Broker suffixes are part of the symbol name.", "نام دقیق نماد را در دیده‌بان بازار MT5 انتخاب کنید. پسوند کارگزار بخشی از نام نماد است.")}</p>
        {catalogue?.inaccessible ? <p role="status" className="text-sm">{tr("This MT5 connection is no longer available. Review it in Accounts.", "این اتصال دیگر در دسترس نیست. آن را در حساب‌ها بررسی کنید.")}</p>
          : <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (exact.trim()) setSymbol(exact.trim()); }}>
            <label className={labelClass}>{tr("Broker symbol", "نماد کارگزار")}
              <input className={control + " text-start"} list={listId} required maxLength={64} value={exact} onChange={event => setExact(event.target.value)} placeholder="EURUSD" />
            </label>
            <datalist id={listId}>{request?.symbols?.map(name => <option key={name} value={name} />)}</datalist>
            <button className={control + " " + activeControl} disabled={!exact.trim()} type="submit">{tr("Use symbol", "استفاده از نماد")}</button>
            {request?.symbols && request.symbols.length > 0 && <label className={labelClass}>{tr("Market Watch symbols", "نمادهای دیده‌بان بازار")}
              <select className={control} value={request.symbols.includes(symbol) ? symbol : ""} onChange={event => { setSymbol(event.target.value); setExact(event.target.value); }}>
                <option value="" disabled>{tr("Select a symbol", "انتخاب نماد")}</option>
                {request.symbols.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>}
          </form>}
        {!symbol && !catalogue?.inaccessible && <p role="status" className={`text-xs ${muted}`}>{request?.symbols?.length === 0
          ? tr("Market Watch has no visible symbols. Show the instrument in MT5 and reopen this view.", "نمادی در دیده‌بان بازار دیده نمی‌شود. نماد را در MT5 نمایش دهید و این نما را دوباره باز کنید.")
          : copy.connection[request?.connection ?? "checking"]}</p>}
      </div>
    </Panel>
    {symbol && !catalogue?.inaccessible && <Mt5InstrumentFeed key={symbol} account={account} symbol={symbol} workspace={workspace} />}
  </>;
}

function Mt5InstrumentFeed({ account, symbol, workspace }: { account: Mt5RadarSource; symbol: string; workspace: RefObject<HTMLDivElement | null> }) {
  const { tr } = useMarketLanguage();
  const state = useMt5Market(account.id, symbol);
  const feed = state?.feed;
  const [selectedId, setSelectedId] = useState<string>();
  const [highlightRequest, setHighlightRequest] = useState(0);
  const chart = useRef<HTMLElement>(null);
  const copy = useStatusCopy();
  const current = feed?.current;
  const selected = feed?.events?.find(item => item.event.id === selectedId);
  const reading = selected?.reading ?? current;
  const connection = feed?.connection ?? "checking";
  const quoteStatus = connection === "connected" ? current?.quoteStatus ?? "checking" : connection === "checking" || connection === "busy" ? "checking" : "disconnected";
  const depthStatus = connection === "connected" ? current?.depthStatus ?? "checking" : connection === "checking" || connection === "busy" ? "checking" : "disconnected";
  const valuesCurrent = Boolean(selected) || connection === "connected";
  const quote = valuesCurrent && reading?.quoteStatus === "available" ? reading.quote : null;
  const depth = valuesCurrent && (reading?.depthStatus === "available" || reading?.depthStatus === "partial") ? reading.depth : null;
  const quoteTime = current?.quote?.sourceTime;
  const depthTime = current?.depthTime;
  const digits = reading?.instrument.digits ?? null;
  const spread = mt5Spread(quote, digits);
  const depthMetrics = mt5DepthMetrics(depth);
  const missing = tr("Unavailable", "ناموجود");
  const priceUnits = tr("quote price units", "واحد قیمت مظنه");
  const lots = tr("lots", "لات");
  const price = (value: number | null) => value === null ? missing : number(value, digits ?? 12);
  const quantity = (value: number | null) => value === null ? missing : formatQty.format(value);
  const chartTime = selected?.event.chartTime;
  const highlight = chartTime !== undefined && feed?.candles?.some(candle => candle.time === chartTime) ? chartTime : undefined;
  const reference = selected?.reference ?? feed?.reference;
  const observationTime = selected?.event.timestamp ?? quote?.sourceTime ?? depth?.collectedAt;
  const event = selected?.event;
  const eventCopy = event && liquidityEvents[event.kind];
  const scope = [account.name, account.broker, account.server].filter(Boolean).join(" · ");
  const eventValue = (value: number) => event?.kind === "spread" ? price(value) : event?.kind === "depth" ? quantity(value) : signed(value);

  if (state?.inaccessible) return <Panel><p role="status" className="p-4 text-sm">{tr("This MT5 connection is no longer available. Review it in Accounts.", "این اتصال دیگر در دسترس نیست. آن را در حساب‌ها بررسی کنید.")}</p></Panel>;
  return <>
    <div className="market-radar-status sticky top-[60px] z-20 space-y-1 rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2 text-xs shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold"><Radio size={14} aria-hidden="true" />{tr("MT5 broker feed", "دادهٔ کارگزار MT5")} · <bdi>{symbol}</bdi></span>
        <span className={muted}>{scope}</span>
        <strong role="status" className={connection === "connected" ? "text-[var(--mi-positive)]" : "text-[var(--mi-warning)]"}>{copy.connection[connection]}</strong>
      </div>
      <div className={`flex flex-wrap gap-x-3 gap-y-0.5 ${muted}`}>
        <span>{copy.quote[quoteStatus]}{quoteTime !== undefined && <> · <bdi>{liquidityTime(quoteTime)}</bdi></>}</span>
        <span>{copy.depth[depthStatus]}{depthTime != null && <> · {tr("Last collected", "آخرین گردآوری")} <bdi>{liquidityTime(depthTime)}</bdi></>}</span>
      </div>
    </div>

    <Panel className="market-radar-summary">
      <div className="space-y-1.5 p-3 sm:p-4">
        <h2 className={`text-xs font-semibold ${muted}`}>{tr("What changed?", "چه چیزی تغییر کرد؟")}</h2>
        <h3 className="text-lg font-semibold">{eventCopy ? tr(eventCopy.title, eventCopy.fa) : quote || depth
          ? tr("Current snapshot", "نمای فعلی") : tr("Waiting for usable market data", "در انتظار دادهٔ معتبر بازار")}</h3>
        <p className={`text-sm ${muted}`}>{eventCopy ? tr(eventCopy.impact, eventCopy.impactFa) : quote && !depth
          ? tr("Prices and spread are available from MT5. Depth and balance need a usable broker book.", "قیمت‌ها و اسپرد از MT5 در دسترس‌اند. عمق و تعادل به دفتر سفارش معتبر کارگزار نیاز دارند.")
          : quote || depth ? tr("Select a flagged change below to review its snapshot. Comparisons restart after a gap or a source change.", "برای بررسی نما، تغییر ثبت‌شده‌ای را انتخاب کنید. پس از وقفه یا تغییر منبع، مقایسه از نو آغاز می‌شود.") : copy.connection[connection]}</p>
        {event && <p className="text-xs font-semibold">{tr("Historical event", "رخداد تاریخی")} · <bdi>{eventValue(event.before)} → {eventValue(event.after)}</bdi> {event.kind === "spread" ? priceUnits : event.kind === "depth" ? lots : ""} · <bdi>{liquidityTime(event.timestamp)}</bdi></p>}
        {highlight !== undefined && <button type="button" className={control + " " + activeControl} onClick={() => {
          setHighlightRequest(value => value + 1);
          chart.current?.focus({ preventScroll: true });
          chart.current?.scrollIntoView({ block: "start", behavior: "instant" });
        }}>{tr("Show on chart", "نمایش روی نمودار")}<ArrowDown size={14} aria-hidden="true" /></button>}
      </div>
    </Panel>

    <section ref={chart} tabIndex={-1} className="market-radar-chart" aria-label={tr("MT5 price chart", "نمودار قیمت MT5")}>
      <Panel title={tr("Price chart · 1m midpoint", "نمودار قیمت · میانگین یک دقیقه‌ای")} aside={<Fullscreen target={workspace} />}>
        <MarketChart candles={feed?.candles ?? []} precision={Math.min(12, (current?.instrument.digits ?? 6) + 1)} fitKey={`${symbol}:${feed?.segment ?? 0}`}
          follow={!selected && connection === "connected"} highlightedTime={highlight} highlightRequest={highlightRequest} badge="MT5" height="h-[270px] sm:h-[370px]"
          empty={tr("Waiting for a fresh bid and ask to chart.", "در انتظار مظنهٔ تازهٔ خرید و فروش برای نمودار.")} />
        <p className={`border-t border-[var(--mi-border)] px-3 py-2 text-xs ${muted}`}>{tr("One-minute bars group received quote midpoints. Collection starts with the first usable quote and restarts after a gap.", "کندل‌های یک دقیقه‌ای از میانگین مظنه‌های دریافت‌شده ساخته می‌شوند. گردآوری با اولین مظنهٔ معتبر شروع می‌شود و پس از وقفه از نو آغاز می‌شود.")}</p>
      </Panel>
    </section>

    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label={tr("Bid / ask", "خرید / فروش")} value={<bdi>{price(quote?.bid ?? null)} / {price(quote?.ask ?? null)}</bdi>} detail={tr("Latest usable buy and sell quotes in the selected snapshot.", "آخرین مظنه‌های معتبر خرید و فروش در نمای انتخاب‌شده.")} />
      <Metric label={tr("Spread", "اسپرد")} value={price(spread)} detail={priceUnits} />
      <Metric label={tr("Displayed buy / sell depth", "عمق نمایش‌داده‌شدهٔ خرید / فروش")} value={<bdi>{quantity(depthMetrics.buy)} / {quantity(depthMetrics.sell)}</bdi>}
        detail={depth ? tr(`${lots} across up to ${depth.limit} levels per side`, `${lots} تا ${depth.limit} سطح در هر سمت`) : copy.depth[depthStatus]} />
      <Metric label={tr("Order-book balance", "تعادل دفتر سفارش")} value={depthMetrics.balance === null ? missing : signed(depthMetrics.balance * 100)} detail={tr("Difference divided by total displayed size. It requires both sides.", "اختلاف تقسیم بر حجم کل نمایش‌داده‌شده. هر دو سمت لازم‌اند.")} />
    </div>
    <Panel title={tr("Liquidity events", "رخدادهای نقدینگی")} aside={selected && <button type="button" className={control} onClick={() => setSelectedId(undefined)}>{tr("Current snapshot", "نمای فعلی")}</button>}>
      {feed?.events?.length ? <ul className="max-h-52 divide-y divide-[var(--mi-border)] overflow-y-auto">
        {feed.events.slice().reverse().map(({ event }) => <li key={event.id}>
          <button type="button" aria-pressed={event.id === selectedId} className={`w-full px-3 py-2 text-start text-sm ${event.id === selectedId ? "bg-[var(--mi-cyan)]" : "hover:bg-[var(--mi-soft)]"}`} onClick={() => setSelectedId(event.id)}>
            <strong>{tr(liquidityEvents[event.kind].title, liquidityEvents[event.kind].fa)}</strong> · <bdi className={muted}>{liquidityTime(event.timestamp)}</bdi>
          </button></li>)}
      </ul> : <p className={`p-3 text-sm ${muted}`}>{tr("No supported event threshold has been reached in the comparable snapshots collected so far.", "تا کنون هیچ آستانهٔ رخدادی در نماهای قابل مقایسه فعال نشده است.")}</p>}
    </Panel>

    <details className="rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)] p-3">
      <summary className="cursor-pointer text-sm font-semibold">{tr("Advanced details", "جزئیات پیشرفته")}</summary>
      <div className={`mt-3 space-y-2 text-xs ${muted}`}>
        <p>{tr("Depth covers the displayed price levels and quantities supplied by this broker. OTC books can reflect broker quotes. Comparisons use the same displayed prices on both sides.", "عمق شامل سطوح قیمتی و حجم ارائه‌شده توسط همین کارگزار است. دفتر سفارش خارج از بورس می‌تواند بازتاب مظنهٔ کارگزار باشد. مقایسه‌ها از قیمت‌های یکسان دو سمت استفاده می‌کنند.")}</p>
        {current && <p>{tr("Server received", "دریافت سرور")} <bdi>{liquidityTime(current.receivedAt)}</bdi> · {tr("Point size", "اندازهٔ پوینت")} <bdi>{number(current.instrument.point, 12)}</bdi> · {tr("Tick size", "اندازهٔ تیک")} <bdi>{number(current.instrument.tickSize, 12)}</bdi></p>}
        {depth && <DepthTable depth={depth} price={price} />}
      </div>
    </details>
    <ObservationForm candidate={reference && observationTime !== undefined ? { mode: "mt5", frame: "1m", scenario: null, symbol,
      timestamp: observationTime, event: event ? { kind: event.kind, side: event.side } : null, reference, accountScope: scope } : null} />
  </>;
}

function DepthTable({ depth, price }: { depth: Mt5MarketDepth; price: (value: number) => string }) {
  const { tr } = useMarketLanguage();
  return <div className="max-h-60 overflow-auto" tabIndex={0} role="region" aria-label={tr("MT5 depth levels", "سطوح عمق MT5")}>
    <table className="w-full text-sm tabular-nums">
      <thead className="sticky top-0 bg-[var(--mi-card)]"><tr>
        <th scope="col" className="p-2 text-start">{tr("Side", "سمت")}</th><th scope="col" className="p-2 text-end">{tr("Price", "قیمت")}</th><th scope="col" className="p-2 text-end">{tr("Quantity (lots)", "حجم (لات)")}</th>
      </tr></thead>
      <tbody>{(["bids", "asks"] as const).flatMap(side => depth[side].map(level => <tr key={side + level.price} className="border-t border-[var(--mi-border)]">
        <td className="p-2">{side === "bids" ? tr("Buy", "خرید") : tr("Sell", "فروش")}</td>
        <td className="p-2 text-end"><bdi>{price(level.price)}</bdi></td><td className="p-2 text-end"><bdi>{formatQty.format(level.quantity)}</bdi></td>
      </tr>))}</tbody>
    </table>
  </div>;
}
