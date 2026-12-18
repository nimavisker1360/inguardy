"use client";

import { useEffect, useState } from "react";
import { Radio } from "lucide-react";
import { demoLiquidityStatus, liquidityTime, type DemoTransport } from "@/lib/market-intelligence/liquidity-radar";
import type { Book, DemoFeed } from "@/lib/market-intelligence/types";
import { muted, useMarketLanguage } from "./shared";

const emptyFeed: DemoFeed = { status: "Connecting", books: [], instruments: [] };

export function useLiquidityDemo(enabled: boolean) {
  const [feed, setFeed] = useState<DemoFeed>(emptyFeed);
  const [archive, setArchive] = useState<Record<string, Book[]>>({});
  const [transport, setTransport] = useState<DemoTransport>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setTransport("loading");
      return;
    }
    const stream = new EventSource("/api/market-intelligence/demo");
    // The server regularly closes an SSE stream so the browser can reconnect and recheck access.
    // Preserve earlier snapshots for the chart while requiring a fresh message for current metrics.
    setTransport("loading");
    stream.onmessage = ({ data }) => {
      try {
        const next = JSON.parse(data) as DemoFeed;
        if (typeof next.status !== "string" || !Array.isArray(next.books) || !Array.isArray(next.instruments)) throw new Error();
        setFeed(previous => ({ ...next, instruments: next.instruments.length ? next.instruments : previous.instruments }));
        setTransport("ready");
        setArchive(previous => {
          const now = Date.now();
          const result = Object.fromEntries(Object.entries(previous).map(([id, books]) => [id, books.filter(book => now - book.source.timestamp <= 60 * 60_000)]));
          for (const snapshot of next.books) {
            const id = snapshot.source.instrument;
            const recent = result[id] ?? [];
            if (snapshot.source.freshness === "current" && snapshot.source.marketStatus === "open" && snapshot.source.timestamp > (recent.at(-1)?.source.timestamp ?? 0)) {
              result[id] = [...recent.slice(-239), snapshot];
            }
          }
          return result;
        });
      } catch {
        setTransport("error");
      }
    };
    stream.onerror = () => setTransport(stream.readyState === EventSource.CLOSED ? "error" : "disconnected");
    return () => stream.close();
  }, [attempt, enabled]);
  return { feed, archive, transport, retry: () => setAttempt(value => value + 1) };
}

export function LiquiditySourceStatus({ simulation, demo, status, symbol, time }: {
  simulation: boolean; demo: boolean; status: ReturnType<typeof demoLiquidityStatus>; symbol?: string; time?: number;
}) {
  const { tr } = useMarketLanguage();
  const labels = {
    loading: tr("Loading order-book data", "در حال بارگیری دادهٔ دفتر سفارش"),
    disconnected: tr("Disconnected", "اتصال قطع است"),
    error: tr("Feed retrieval failed", "دریافت داده ناموفق بود"),
    maintenance: tr("Provider maintenance", "سرویس در حال نگهداری است"),
    unavailable: tr("Order-book data unavailable", "دادهٔ دفتر سفارش در دسترس نیست"),
    closed: tr("Venue order book closed", "دفتر سفارش بازار بسته است"),
    stale: tr("Stale snapshot", "نمای قدیمی"),
    waiting: tr("Waiting for a snapshot", "در انتظار نمای دفتر سفارش"),
    empty: tr("No displayed depth", "عمقی نمایش داده نشده است"),
    partial: tr("One side available", "یک سمت در دسترس است"),
    available: tr("Current snapshot available", "نمای به‌روز در دسترس است"),
  };
  return <div className="market-radar-status sticky top-[60px] z-20 flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] px-3 py-2 text-xs shadow-sm">
    <span className={`inline-flex items-center gap-1.5 font-semibold ${!simulation && status === "available" ? "text-[var(--mi-positive)]" : "text-[var(--mi-warning)]"}`} role={simulation ? undefined : "status"}>
      <Radio size={14} className="shrink-0" aria-hidden="true" />{simulation ? tr("Educational example", "نمونهٔ آموزشی") : labels[status]}
    </span>
    {(simulation || demo) && <span className={muted}>{simulation ? tr("Fictional data for learning.", "دادهٔ خیالی برای یادگیری.") : tr("LMAX Demo · Experimental venue data", "LMAX Demo · دادهٔ آزمایشی بازار")}</span>}
    {!simulation && symbol && <bdi className="font-medium">{symbol}</bdi>}
    {time !== undefined && <span className={muted}>
      {simulation ? tr("Example time", "زمان نمونه") : tr("Last venue snapshot", "زمان آخرین نمای بازار")} <time dateTime={new Date(time).toISOString()} dir="ltr">{liquidityTime(time)}</time>
    </span>}
  </div>;
}

export function useDemoExplanation(status: ReturnType<typeof demoLiquidityStatus>, demo: boolean) {
  const { tr } = useMarketLanguage();
  return {
    loading: tr("Liquidity Radar is opening the LMAX Demo feed.", "رادار نقدینگی در حال باز کردن منبع LMAX Demo است."),
    disconnected: tr("The LMAX Demo stream lost its connection and will retry. Earlier prices, when available, remain on the chart.", "اتصال جریان LMAX Demo قطع شده و دوباره برقرار می‌شود. قیمت‌های قبلی در صورت دسترسی روی نمودار می‌مانند."),
    error: tr("The LMAX Demo feed could not be read. Retry the feed or open the market price chart.", "خواندن دادهٔ LMAX Demo ناموفق بود. دوباره تلاش کنید یا نمودار قیمت بازار را باز کنید."),
    maintenance: tr("LMAX reports provider maintenance. Check again later or use the market price chart.", "LMAX در حال نگهداری است. بعداً بررسی کنید یا از نمودار قیمت بازار استفاده کنید."),
    unavailable: demo ? tr("The LMAX Demo worker is currently unavailable. Retry the feed or use the market price chart.", "سرویس LMAX Demo در حال حاضر در دسترس نیست. دوباره تلاش کنید یا از نمودار قیمت بازار استفاده کنید.")
      : tr("There is no authorized order-book feed for your account. Broker connections such as MT5 sync trades for your journal. Order-book depth requires a separate feed.", "منبع مجازی برای دفتر سفارش حساب شما وجود ندارد. اتصال‌هایی مانند MT5 معاملات را برای دفتر روزانه همگام می‌کنند. عمق دفتر سفارش به منبع جداگانه‌ای نیاز دارد."),
    closed: tr("LMAX Demo reports a closed book for this instrument. Choose another instrument or open the market price chart.", "دفتر سفارش این نماد در LMAX Demo بسته است. نماد دیگری انتخاب کنید یا نمودار قیمت بازار را باز کنید."),
    stale: tr("The latest LMAX Demo snapshot is too old for a current reading. Earlier prices remain visible when available.", "آخرین نمای LMAX Demo برای خوانش فعلی قدیمی است. قیمت‌های قبلی در صورت دسترسی نمایش داده می‌شوند."),
    waiting: tr("LMAX Demo is connected and has yet to send a usable snapshot for this instrument. Try another instrument or open the market price chart.", "LMAX Demo متصل است و هنوز نمای معتبری برای این نماد نفرستاده است. نماد دیگری انتخاب کنید یا نمودار قیمت بازار را باز کنید."),
    empty: tr("This snapshot has no displayed buy or sell levels. Use the market price chart for price-only information.", "این نما سطح خرید یا فروش قابل مشاهده ندارد. برای بررسی قیمت‌ها از نمودار قیمت بازار استفاده کنید."),
    partial: tr("This snapshot shows quotes on one side. A spread or two-sided balance needs buy and sell quotes.", "این نما مظنه‌های یک سمت را نشان می‌دهد. اسپرد و تعادل دوطرفه به مظنه‌های خرید و فروش نیاز دارند."),
    available: "",
  }[status];
}
