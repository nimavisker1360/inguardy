"use client";
import {UtcTime} from "@/components/LocalTime";

import { Analytics } from "./Analytics";
import { describeExpression } from "./RuleSummary";
import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  LineSeries,
  BaselineSeries,
  ColorType,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type AutoscaleInfoProvider,
  type SeriesMarker,
  type UTCTimestamp,
} from "lightweight-charts";
import { useTheme } from "next-themes";
import { Performance, signed, tone } from "./Performance";
import styles from "./Performance.module.css";
import type { BacktestReport } from "@/lib/ai-backtest/engine";
import type { Instrument, Rules } from "@/lib/ai-backtest/rules";
import type { Candle } from "@/server/market/market-data-service";
import { button, muted, panel, type Translate } from "./ui";

type Trade = BacktestReport["trades"][number];
export type TradeView = {
  trade: Trade;
  zones?: import("@/lib/ai-backtest/features").Zone[];
  candles: Candle[];
  lines?: { id: string; kind: string; values: (number | null)[] }[];
};
export type Result = Pick<BacktestReport, "metrics" | "monthly" | "equity" | "ambiguous" | "skipped"> & {
  research?:ReturnType<typeof import("@/lib/ai-backtest/research").advancedReport>
  elapsedMs?: number;
  filtered: number;
  trades: (Trade & { index: number })[];
  charts: BacktestReport["charts"];
  validation?: Awaited<ReturnType<typeof import("@/lib/ai-backtest/validation").validateStrategy>>;
  evaluationMetrics?: BacktestReport["metrics"];
  hasEvaluation: boolean;
  engineVersion: string;
  quality?: string;
  missing?: number;
  chartAllowed?: boolean;
  exportAllowed?: boolean;
  source: string;
  dataVersion: string;
  instrument: Instrument;
  conversion: number;
  testBars: number;
  warmupBars: number;
  start: string;
  end: string;
  skipCounts: Record<string, number>;
  page: number;
};

function utc(value: string) {
  return (Date.parse(value) / 1000) as UTCTimestamp;
}

function TradeChart({ selected, instrument, tx }: { selected: TradeView; instrument: Instrument; tx: Translate }) {
  const [limit, setLimit] = useState<number | null>(null);
  const element = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  useEffect(() => {
    if (!element.current) return;
    const chart = createChart(element.current, {
      height: 345,
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: dark ? "#0f172a" : "#ffffff" },
        textColor: dark ? "#cbd5e1" : "#475569",
        attributionLogo: true,
      },
      grid: { vertLines: { color: dark ? "#1e293b" : "#f1f5f9" }, horzLines: { color: dark ? "#1e293b" : "#f1f5f9" } },
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    const fraction = instrument.tickSize.toFixed(12).replace(/0+$/, "").split(".")[1];
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#e11d48",
      wickUpColor: "#10b981",
      wickDownColor: "#e11d48",
      borderVisible: false,
      priceFormat: { type: "price", minMove: instrument.tickSize, precision: fraction?.length ?? 0 },
    });
    const { trade } = selected;
    const candles = selected.candles.slice(0, limit ?? selected.candles.length);
    const exited = !!candles.find((c) => c.time === trade.exitBar);
    for (const [index, line] of (selected.lines ?? []).entries()) {
      if (
        ![
          "EMA",
          "SMA",
          "priorHigh",
          "priorLow",
          "VWAP",
          "upperBand",
          "lowerBand",
          "support",
          "resistance",
          "previousDayHigh",
          "previousDayLow",
        ].includes(line.kind)
      )
        continue;
      const indicator = chart.addSeries(LineSeries, {
        title: line.id,
        color: ["#f59e0b", "#3b82f6", "#14b8a6"][index % 3],
        lineWidth: 1,
        lastValueVisible: false,
        priceLineVisible: false,
      });
      indicator.setData(
        candles.flatMap((bar, i) => (line.values[i] == null ? [] : [{ time: utc(bar.time), value: line.values[i]! }])),
      );
    }
    const events: SeriesMarker<UTCTimestamp>[] = [];
    for (const line of selected.lines ?? []) {
      if (!["sweep", "BOS", "CHoCH", "breakout", "mitigation"].includes(line.kind)) continue;
      candles.forEach((b, i) => {
        const v = line.values[i];
        if (v)
          events.push({
            time: utc(b.time),
            text: line.kind,
            color: v > 0 ? "#059669" : "#dc2626",
            position: v > 0 ? "belowBar" : "aboveBar",
            shape: "circle",
          });
      });
    }
    for (const zone of (selected.zones ?? []).filter((z) => z.confirmed <= candles.at(-1)!.time).slice(-30)) {
      const within = candles.filter(
        (b) => b.time >= zone.confirmed && (!zone.invalidated || b.time < zone.invalidated),
      );
      if (!within.length) continue;
      const color = zone.side > 0 ? "#10b981" : "#e11d48";
      for (const value of [zone.low, zone.high]) {
        const edge = chart.addSeries(LineSeries, {
          color,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          lastValueVisible: false,
          priceLineVisible: false,
        });
        edge.setData(within.map((b) => ({ time: utc(b.time), value })));
      }
      events.push({ time: utc(within[0].time), position: "aboveBar", color, shape: "square", text: zone.kind });
    }
    const windowBars = candles.filter((b) => b.time >= trade.entryBar && b.time <= trade.exitBar);
    for (const price of [trade.stop, trade.target]) {
      if (price === null || windowBars.length < 2) continue;
      const tint = price === trade.stop ? "rgba(244,63,94,0.14)" : "rgba(16,185,129,0.16)";
      const box = chart.addSeries(BaselineSeries, {
        baseValue: { type: "price", price: trade.entry },
        topFillColor1: tint,
        topFillColor2: tint,
        bottomFillColor1: tint,
        bottomFillColor2: tint,
        lineVisible: false,
        lastValueVisible: false,
        priceLineVisible: false,
      });
      box.setData(windowBars.map((bar) => ({ time: utc(bar.time), value: price })));
    }
    series.setData(candles.map((bar) => ({ ...bar, time: utc(bar.time) })));
    const entry = trade.signal.side === "long" ? "Buy" : "Sell",
      exit = tx("خروج", "Exit");
    const markers: SeriesMarker<UTCTimestamp>[] = [
      {
        time: utc(trade.entryBar),
        position: trade.signal.side === "long" ? "belowBar" : "aboveBar",
        color: "#6366f1",
        shape: trade.signal.side === "long" ? "arrowUp" : "arrowDown",
        text: entry,
      },
      {
        time: utc(trade.exitBar),
        position: "aboveBar",
        color: trade.net > 0 ? "#059669" : trade.net < 0 ? "#e23b47" : "#77869c",
        shape: "arrowDown",
        text: exit,
      },
    ];
    createSeriesMarkers(
      series,
      markers
        .slice(0, exited ? 2 : 1)
        .concat(events)
        .sort((a, b) => a.time - b.time),
    );
    const levels = [
      { price: trade.entry, title: entry, color: "#6366f1" },
      ...(exited
        ? [{ price: trade.exit, title: exit, color: trade.net > 0 ? "#059669" : trade.net < 0 ? "#e23b47" : "#77869c" }]
        : []),
      { price: trade.stop, title: tx("استاپ", "Stop"), color: "#e11d48" },
      ...(trade.target === null ? [] : [{ price: trade.target, title: tx("تارگت", "Target"), color: "#16a34a" }]),
    ];
    for (const level of levels)
      series.createPriceLine({ ...level, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true });
    const autoscaleInfoProvider: AutoscaleInfoProvider = (original) => {
      const info = original();
      if (!info?.priceRange) return info;
      return {
        ...info,
        priceRange: {
          minValue: Math.min(info.priceRange.minValue, ...levels.map((level) => level.price)),
          maxValue: Math.max(info.priceRange.maxValue, ...levels.map((level) => level.price)),
        },
      };
    };
    series.applyOptions({ autoscaleInfoProvider });
    const from = Math.max(0, candles.findIndex((bar) => bar.time === trade.entryBar) - 8);
    const to = !exited
      ? candles.length
      : Math.min(candles.length - 1, candles.findIndex((bar) => bar.time === trade.exitBar) + 8);
    chart.timeScale().setVisibleLogicalRange({ from: from - 0.4, to: Math.max(from + 2, to) + 0.4 });
    return () => chart.remove();
  }, [selected, instrument.tickSize, dark, tx, limit]);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          onClick={() => setLimit(selected.candles.findIndex((b) => b.time === selected.trade.entryBar) + 1)}
        >
          {tx("مرور از ورود", "Replay from entry")}
        </button>
        {limit !== null && (
          <>
            <button className={button} disabled={limit >= selected.candles.length} onClick={() => setLimit(limit + 1)}>
              {tx("کندل بعدی", "Next bar")}
            </button>
            <button className={button} onClick={() => setLimit(null)}>
              {tx("نمای کامل", "Full chart")}
            </button>
          </>
        )}
      </div>
      <div
        ref={element}
        dir="ltr"
        className="min-h-[345px] w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800"
      />
    </>
  );
}

export function BacktestResult({
  sort,
  filter,
  onSort,
  onFilter,
  csvUrl,
  result,
  rules,
  tx,
  locale,
  evaluation,
  switchPeriod,
  selectTrade,
  tradeView,
  tradeLoading,
  changePage,
  edit,
}: {
  sort: string;
  filter: string;
  onSort: (value: string) => void;
  onFilter: (value: string) => void;
  csvUrl: string;
  result: Result;
  rules: Rules;
  tx: Translate;
  locale: string;
  evaluation: boolean;
  switchPeriod: (value: boolean) => void;
  selectTrade: (index: number) => void;
  tradeView: TradeView | null;
  tradeLoading: boolean;
  changePage: (page: number) => void;
  edit: () => void;
}) {
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: rules.accountCurrency,
    maximumFractionDigits: 2,
  });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const { metrics, page } = result;

  const chartRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tradeView) chartRef.current?.scrollIntoView({ block: "center" });
  }, [tradeView]);
  const range = rules.outOfSample && evaluation ? rules.outOfSample : rules;
  const exitLabel = (reason: Trade["reason"]) =>
    ({
      stop: tx("استاپ", "Stop loss"),
      target: tx("تارگت", "Take profit"),
      exitRule: tx("قانون خروج", "Exit rule"),
      sessionEnd: tx("پایان سشن", "Session end"),
      periodEnd: tx("پایان بازه", "End of test"),
    })[reason];
  const skipLabel: Record<string, string> = {
    positionAlreadyOpen: tx("موقعیت باز", "Position already open"),
    outsideSession: tx("خارج از سشن", "Outside session"),
    dailyLimit: tx("سقف روزانه", "Daily limit"),
    invalidLevels: tx("سطوح نامعتبر", "Invalid levels"),
    capitalDepleted: tx("سرمایه ناکافی", "Capital depleted"),
    invalidFixedLot: tx("حجم ثابت نامعتبر", "Invalid fixed lots"),
    belowMinimumLot: tx("زیر حداقل لات", "Below minimum lot"),
    conflictingSignals: tx("سیگنال متعارض", "Conflicting signals"),
    endOfTest: tx("پایان بازه", "End of test"),
    sameOpenReentryDisabled: tx("ورود هم‌زمان با خروج غیرفعال", "Same-open reentry disabled"),
  };
  return (
    <div className={styles.report + " space-y-4"}>
      <section className={panel}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{tx("نتیجهٔ بکتست", "Backtest result")}</h2>
            <p className={muted}>
              <bdi>
                {rules.symbol} · {rules.timeframe} · {range.startDate} – {range.endDate} UTC
              </bdi>
            </p>
          </div>
          <button type="button" className={button} onClick={edit}>
            {tx("ویرایش و اجرای مجدد", "Edit and rerun")}
          </button>
        </div>
        {result.hasEvaluation && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={button} aria-pressed={!evaluation} onClick={() => switchPeriod(false)}>
              {tx("دورهٔ اصلی", "Main period")}
            </button>
            <button type="button" className={button} aria-pressed={evaluation} onClick={() => switchPeriod(true)}>
              {tx("خارج از نمونه", "Out-of-sample")}
            </button>
          </div>
        )}
        <Performance result={result} tx={tx} capital={rules.initialCapital} money={money} number={number} />
        <p className={`${muted} mt-3`}>
          {!metrics.count
            ? tx(
                "این بازه معاملهٔ بسته‌شده‌ای ندارد. شاخص‌های وابسته به معامله N/A هستند.",
                "This period has zero closed trades. Trade-dependent metrics are N/A.",
              )
            : metrics.profitFactor === null
              ? tx(
                  "Profit Factor به‌دلیل نبود معاملهٔ بازنده محاسبه نمی‌شود.",
                  "Profit Factor is N/A because there are no losing trades.",
                )
              : null}
        </p>
        <details open={rules.dataSource.kind === "inguardy"} className="mt-3 space-y-2 text-sm">
          <summary className="cursor-pointer font-semibold">
            {tx("داده، نسخه و فرض‌های اجرا", "Data, versions and execution assumptions")}
          </summary>
          <p className={muted}>
            <bdi>
              {result.elapsedMs != null ? result.elapsedMs + " ms · " : ""}
              <span className="break-all">{result.source}</span>
              {result.quality &&
                " · " + result.quality + " · " + result.missing + " missing · Simulated execution costs"}
            </bdi>{" "}
            · {number.format(result.testBars)} {tx("کندل دوره", "test candles")} · {number.format(result.warmupBars)}{" "}
            {tx("کندل آماده‌سازی", "warm-up candles")}
          </p>
          <p className={muted}>
            {tx("نسخهٔ قرارداد و موتور", "Rules schema and engine versions")}{" "}
            <bdi>
              {rules.schemaVersion} · {result.engineVersion}
            </bdi>
          </p>
          <p className={muted}>
            {tx("شناسهٔ داده", "Dataset fingerprint")}{" "}
            <bdi className="break-all font-mono text-xs">{result.dataVersion}</bdi>
          </p>
          <p className={muted}>
            {tx("اندازهٔ قرارداد، تیک، حداقل لات و گام لات", "Contract size, tick size, minimum lots and lot step")}{" "}
            <bdi>
              {result.instrument.contractSize} · {result.instrument.tickSize} · {result.instrument.volumeMin} ·{" "}
              {result.instrument.volumeStep}
            </bdi>
          </p>
          <p className={muted}>
            {tx("نرخ ثابت تبدیل", "Fixed conversion")}{" "}
            <bdi>
              {result.instrument.quoteCurrency} → {rules.accountCurrency} · {result.conversion}
            </bdi>
          </p>
          <p className={muted}>
            {result.engineVersion === "1.0.0"
              ? "Legacy reference price fills"
              : tx(
                  "خروج خرید با Bid و خروج فروش با Ask. اسپرد درون کندل ثابت فرض می‌شود.",
                  "Bid for long exits, ask for short exits. One spread estimate per bar.",
                )}{" "}
            · {rules.spreadMode === "historical" ? "Previous bar spread" : rules.spread + " ticks"} ·{" "}
            {rules.swap ? "Manual swap" : "Swap excluded"} · {rules.marginPerLot ?? "Margin unchecked"}
          </p>
          <p className={muted}>
            {tx(
              "برخورد هم‌زمان استاپ و تارگت در OHLC با اولویت استاپ",
              "OHLC bars with both stop and target touched, using stop first",
            )}{" "}
            · {result.ambiguous}
          </p>
          {rules.assumptions.map((assumption, index) => (
            <p key={index} dir="auto" className={muted}>
              {assumption}
            </p>
          ))}
        </details>
      </section>
      <Analytics result={result} tx={tx} money={money} />
      <section className={panel}>
        <h3 className="font-semibold">{tx("معاملات شبیه‌سازی‌شده", "Trade log")}</h3>
        {metrics.count ? (
          <p className={muted}>
            {tx(
              "برای دیدن چارت، جزئیات سیگنال و هزینه‌ها، یک معامله را انتخاب کنید.",
              "Select a trade to inspect its chart, signal and costs.",
            )}
          </p>
        ) : (
          <p className={muted}>{tx("معامله‌ای برای نمایش وجود ندارد.", "There are no trades to display.")}</p>
        )}
        {metrics.count > 0 && (
          <div className="mt-3 min-w-0">
            <div className="mb-2 flex flex-wrap gap-2">
              <select aria-label="Filter" className={button} value={filter} onChange={(e) => onFilter(e.target.value)}>
                <option value="">All trades</option>
                {["win", "loss", "long", "short", "stop", "target", "exitRule", "periodEnd", "sessionEnd"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <select aria-label="Sort" className={button} value={sort} onChange={(e) => onSort(e.target.value)}>
                <option value="">Earliest</option>
                {["latest", "best", "worst", "duration"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              {result.exportAllowed !== false && (
                <a className={button} href={csvUrl}>
                  CSV ↓
                </a>
              )}
              <button className={button} onClick={() => window.print()}>
                {tx("چاپ گزارش", "Print report")}
              </button>
            </div>
            <div
              className={styles.trades}
              dir="ltr"
              tabIndex={0}
              role="region"
              aria-label={tx("معاملات شبیه‌سازی‌شده", "Trade log")}
            >
              <table className="w-full whitespace-nowrap text-xs">
                <thead>
                  <tr>
                    {[
                      "ID",
                      "Net",
                      "Gross",
                      "R",
                      "Side",
                      "Entry UTC",
                      "Exit UTC",
                      "Fill",
                      "Exit",
                      "SL",
                      "TP",
                      "Lots",
                      "Commission",
                      "Spread",
                      "Slippage",
                      "Swap",
                      "Exit rule",
                      "Entry group",
                      "Minutes",
                    ].map((key) => (
                      <th scope="col" key={key}>
                        {key}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.trades.map((t) => (
                    <tr
                      className={result.chartAllowed !== false ? "cursor-pointer" : ""}
                      key={t.index}
                      onClick={() => result.chartAllowed !== false && selectTrade(t.index)}
                    >
                      <td>
                        <button
                          disabled={result.chartAllowed === false}
                          title={result.chartAllowed === false ? "Chart unavailable under data license" : undefined}
                          className={tone(t.net)}
                        >
                          #{t.index + 1}
                        </button>
                      </td>
                      <td>
                        <bdi className={styles.badge + " " + tone(t.net)}>{signed(t.net, money)}</bdi>
                      </td>
                      <td className={tone(t.gross)}>{signed(t.gross, money)}</td>
                      <td className={tone(t.r)}>{signed(t.r, number)}</td>
                      <td className="capitalize">{t.signal.side}</td>
                      <td><UtcTime value={t.entryBar}/></td>
                      <td>
                        <UtcTime value={t.exitTime}/>
                        {t.exitPrecision === "withinBar" ? " ≈" : ""}
                      </td>
                      {[t.entry, t.exit, t.stop, t.target, t.lots].map((v, i) => (
                        <td key={i}>{v == null ? "N/A" : Number(v.toPrecision(10))}</td>
                      ))}
                      {[t.commission, t.spreadCost, t.slippageAndRounding].map((cost, i) => (
                        <td key={"cost" + i} className={tone(-cost)}>
                          {cost == null ? "N/A" : Number(cost.toPrecision(10))}
                        </td>
                      ))}
                      <td className={tone(rules.swap ? t.swap : null)}>{rules.swap ? signed(t.swap, money) : "N/A"}</td>
                      <td>{exitLabel(t.reason)}</td>
                      <td>{t.signal.groups.join(", ")}</td>
                      <td>{t.holdingMinutes == null ? "N/A" : Number(t.holdingMinutes.toPrecision(10))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" className={button} disabled={page === 0} onClick={() => changePage(page - 1)}>
                {tx("قبلی", "Previous")}
              </button>
              <button
                type="button"
                className={button}
                disabled={(page + 1) * 25 >= result.filtered}
                onClick={() => changePage(page + 1)}
              >
                {tx("بعدی", "Next")}
              </button>
            </div>
          </div>
        )}
        {tradeLoading && (
          <p role="status" className={`${muted} mt-3`}>
            {tx("در حال دریافت چارت…", "Loading trade chart…")}
          </p>
        )}
        {tradeView && (
          <div ref={chartRef} className="mt-4 space-y-3">
            <p className={muted}>
              {describeExpression(
                tradeView.trade.signal.groups.map(
                  (g) => (tradeView.trade.signal.side === "long" ? rules.longEntry : rules.shortEntry)[g - 1],
                ),
                rules,
              )}
            </p>
            <TradeChart key={tradeView.trade.entryBar} selected={tradeView} instrument={result.instrument} tx={tx} />
            <p className={muted}>
              {tx("ورود، خروج، استاپ، تارگت", "Entry, exit, stop, target")}{" "}
              <bdi>
                {[
                  tradeView.trade.entry,
                  tradeView.trade.exit,
                  tradeView.trade.stop,
                  tradeView.trade.target ?? "N/A",
                ].join(" · ")}
              </bdi>{" "}
              · {tx("حجم", "Lots")} <bdi>{tradeView.trade.lots}</bdi>
            </p>
            <p className={muted}>
              {tx("سیگنال ورود", "Entry signal")} <bdi>{tradeView.trade.signal.time}</bdi> ·{" "}
              {tx("گروه‌های فعال", "Matched groups")} <bdi>{tradeView.trade.signal.groups.join(", ")}</bdi>
            </p>
            <p className={muted}>
              <bdi>
                {Object.entries(tradeView.trade.signal.values)
                  .map(([id, value]) => `${id} ${value === null ? "N/A" : value.toPrecision(6)}`)
                  .join(" · ")}
              </bdi>
            </p>
            <p className={muted}>
              {tx("خروج", "Exit")} · {exitLabel(tradeView.trade.reason)} · <bdi>{tradeView.trade.exitTime}</bdi>{" "}
              {tradeView.trade.exitPrecision === "withinBar" && tx("(داخل این کندل)", "(within this candle)")}
            </p>
            {tradeView.trade.exitSignal && (
              <p className={muted}>
                {tx("گروه‌های فعال خروج", "Matched exit groups")}{" "}
                <bdi>{tradeView.trade.exitSignal.groups.join(", ")}</bdi>
              </p>
            )}
            <p className={muted}>
              {tx(
                "ناخالص / خالص / کمیسیون / اسپرد / لغزش و گرد کردن",
                "Gross / net / commission / spread / slippage and rounding",
              )}{" "}
              <bdi dir="ltr">
                <span className={tone(tradeView.trade.gross)}>{signed(tradeView.trade.gross, money)}</span> ·{" "}
                <strong className={tone(tradeView.trade.net)}>{signed(tradeView.trade.net, money)}</strong>
                {[tradeView.trade.commission, tradeView.trade.spreadCost, tradeView.trade.slippageAndRounding].map(
                  (cost, i) => (
                    <span key={i} className={tone(-cost)}>
                      {" "}
                      · {money.format(cost)}
                    </span>
                  ),
                )}{" "}
                · <span className={tone(tradeView.trade.r)}>{signed(tradeView.trade.r, number)} R</span>
              </bdi>
            </p>
          </div>
        )}
        {Object.keys(result.skipCounts).length > 0 && (
          <details className="mt-3 space-y-2 text-sm">
            <summary className="cursor-pointer font-semibold">{tx("سیگنال‌های ردشده", "Skipped signals")}</summary>
            <p className={muted}>
              {Object.entries(result.skipCounts)
                .map(([reason, count]) => `${skipLabel[reason] ?? reason} (${number.format(count)})`)
                .join(" · ")}
            </p>
            <ul className={muted}>
              {result.skipped.map((skip, index) => (
                <li key={index}>
                  <bdi>{skip.time}</bdi> · {skipLabel[skip.reason] ?? skip.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      {result.monthly.length > 0 && (
        <section className={panel}>
          <h3 className="mb-2 font-semibold">{tx("عملکرد ماهانه (UTC)", "Monthly performance (UTC)")}</h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {result.monthly.map((month) => (
              <li
                key={month.month}
                className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-900"
              >
                <bdi>{month.month}</bdi>
                <span>
                  {number.format(month.trades)} {tx("معامله", "trades")}
                </span>
                <bdi dir="ltr" className={styles.badge + " " + tone(month.net)}>
                  {signed(month.net, money)}
                </bdi>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
