"use client";

import {HistoryAdmin} from "./HistoryAdmin";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { sessionDefinitions } from "@/lib/market-intelligence/analytics";
import { frames, instruments, marketPath, type DemoInstrument, type Frame, type Instrument } from "@/lib/market-intelligence/types";
import type { MarketSettings } from "@/server/market-intelligence/settings";
import type { providerReport, ProviderIssue } from "@/server/market-intelligence/provider-transport";
import { Badge, Empty, Loading, Panel, activeControl, control, muted, useMarketLanguage } from "./shared";

type Report = { settings: MarketSettings; licenses: { twelveData: boolean; twelveDataKey: boolean; commercial: boolean; internalAllowed: boolean; live: boolean; lmaxPublic: boolean }; health: { price: Awaited<ReturnType<typeof providerReport>>; demo: string; instruments: DemoInstrument[] } };
const endpoint = "/api/admin/market-intelligence";
const issues: Record<ProviderIssue, string> = {
  "missing-key": "API key missing", disabled: "Internal testing is disabled", authentication: "Provider rejected the API key",
  subscription: "Subscription restriction", unsupported: "Symbol or interval unavailable",
  unavailable: "Provider temporarily unavailable", quota: "Provider quota exhausted",
  budget: "Market Intelligence request budget reached", "invalid-data": "Provider returned unusable values",
};
const formatTime = (value?: string | null) => value ? new Date(value).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—";
const consumerLabels = {
  "market-intelligence": "Market Intelligence", backtesting: "Backtesting", "ai-market-radar": "AI Market Radar",
  "market-education": "Market education", "risk-guardian": "Risk Guardian", "admin-diagnostics": "Admin diagnostics",
};

export function MarketAdmin() {
  const { tr } = useMarketLanguage();
  const [report, setReport] = useState<Report>();
  const [form, setForm] = useState<MarketSettings>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosticStatus, setDiagnosticStatus] = useState("");
  const [selected, setSelected] = useState<Instrument>("EUR/USD");
  const [frame, setFrame] = useState<Frame>("15m");

  async function refresh(reset: boolean, signal?: AbortSignal) {
    setLoading(true);
    try {
      const response = await fetch(endpoint, { signal, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message);
      setReport(data);
      if (reset) setForm(data.settings);
      setFailed(false);
    } catch (error) {
      if (signal?.aborted) return;
      setFailed(true);
      setNotice(error instanceof Error ? error.message : "Unable to load settings.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void refresh(true, controller.signal);
    return () => controller.abort();
  }, []);

  function field<K extends keyof MarketSettings>(key: K, value: MarketSettings[K]) {
    setForm(previous => previous ? { ...previous, [key]: value } : previous);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || saving) return;
    setNotice("");
    setSaving(true);
    try {
      const response = await fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message);
      setForm(data.settings);
      await refresh(false);
      setNotice(tr("Settings saved.", "تنظیمات ذخیره شد."));
    } catch (error) {
      setFailed(true);
      setNotice(error instanceof Error ? error.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function diagnose(action: "connection" | "instrument") {
    setDiagnosing(true);
    setDiagnosticStatus("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "connection" ? { action } : { action, symbol: selected, frame }) });
      const data = await response.json();
      if (!response.ok) throw new Error(issues[data.issue as ProviderIssue] || data.error || "Provider diagnostics are unavailable.");
      setDiagnosticStatus(action === "connection" ? "The provider authenticated the key and returned account usage." :
        `${data.result.symbol} · Quote ${data.result.quote ? "received" : "unavailable"} · ${data.result.candles} ${data.result.frame} candles`);
    } catch (error) {
      setDiagnosticStatus(error instanceof Error ? error.message : "Provider diagnostics are unavailable.");
    } finally {
      await refresh(false);
      setDiagnosing(false);
    }
  }

  const price = report?.health.price;
  const internalActive = Boolean(report?.settings.enabled && report.settings.twelveDataInternal && report.licenses.internalAllowed && report.licenses.twelveDataKey);
  const lastSuccess = price?.lastSuccess;
  const lastFailure = price?.lastFailure;
  const connectionFailed = lastFailure?.issue === "authentication" || lastFailure?.issue === "unavailable";
  const connected = lastSuccess && (!connectionFailed || lastSuccess.at >= (lastFailure?.at ?? ""));
  const connection = !report?.licenses.twelveDataKey ? "Key missing" : connected ? "Connection verified"
    : lastFailure?.issue ? issues[lastFailure.issue] : "Awaiting connection test";

  return <div className="market-workspace space-y-4">
    <Panel title={tr("Market Data Control Center", "مرکز مدیریت دادهٔ بازار")} aside={<div className="flex flex-wrap gap-2">
      <Link className={control} href={marketPath + "/liquidity-radar"}>{tr("Open Liquidity Radar", "باز کردن رادار نقدینگی")}</Link>
      <button type="button" className={control} disabled={loading || saving || diagnosing} onClick={() => { setNotice(""); void refresh(!form); }}>{tr("Refresh Provider Status", "تازه‌سازی وضعیت منبع")}</button>
    </div>}>
      {loading && !report ? <Loading /> : report && price ? <div className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
        <div className="min-w-0 space-y-3 rounded-lg border border-[var(--mi-border)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold"><span>Twelve Data</span><Badge tone={connected ? "green" : "amber"}>{connection}</Badge></div>
          <dl className="grid gap-3 text-xs sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["API key configured", report.licenses.twelveDataKey ? "Yes" : "No"],
              ["Provider plan", price.usage?.plan ?? "Unverified"],
              ["Internal testing", internalActive ? "Enabled" : "Disabled"],
              ["Commercial display", report.licenses.commercial ? "Server authorization enabled" : "Approval required"],
              ["Provider per-minute limit", price.usage?.minuteLimit ?? "Unverified"],
              ["Provider usage at check", price.usage ? `${price.usage.minuteUsed} / ${price.usage.minuteLimit} this minute` : "Unverified"],
              ["Provider daily remaining at check", price.usage?.dailyLimit == null || price.usage.dailyUsed == null ? "—" : Math.max(0, price.usage.dailyLimit - price.usage.dailyUsed)],
              ["Global credits reserved today (UTC)", `${price.totalToday} / ${price.limits.day}`],
              ["Global per-minute limit", price.limits.minute],
              ["Last successful request", formatTime(lastSuccess?.at)],
              ["Last failed request", lastFailure ? `${formatTime(lastFailure.at)} · ${lastFailure.issue ? issues[lastFailure.issue] : "Provider error"}` : "—"],
              ["Provider usage checked at", formatTime(price.usage?.checkedAt)],
              ...(price.retryAt ? [["Retry after", formatTime(price.retryAt)]] : []),
            ].map(([label, value]) => <div key={label}><dt className={muted}>{label}</dt><dd className="mt-1 font-semibold">{value}</dd></div>)}
          </dl>
          <p className={`text-xs ${muted}`}>Internal evaluation reports connection and instrument availability.</p>
          <div className="rounded border border-[var(--mi-border)] p-2">
            <table className="w-full text-xs">
              <caption className="mb-1 text-start font-semibold">Credits reserved by module</caption>
              <thead className={muted}><tr><th scope="col" className="text-start">Module</th><th scope="col" className="text-end">This minute</th><th scope="col" className="text-end">Today UTC</th></tr></thead>
              <tbody>{price.byModule.map(item => <tr key={item.consumer} className="border-t border-[var(--mi-border)]">
                <th scope="row" className="py-1 text-start font-normal">{consumerLabels[item.consumer]}</th><td className="text-end">{item.minute}</td><td className="text-end">{item.today}</td>
              </tr>)}
              {price.priorToday > 0 && <tr className="border-t border-[var(--mi-border)]"><th scope="row" className="py-1 text-start font-normal">Earlier unassigned usage</th><td className="text-end">—</td><td className="text-end">{price.priorToday}</td></tr>}</tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--mi-border)] pt-3">
            <button type="button" className={control} disabled={diagnosing || loading || saving} onClick={() => void diagnose("connection")}>Test API Connection</button>
            <select className={control} aria-label="Test instrument" value={selected} onChange={event => setSelected(event.target.value as Instrument)}>
              {instruments.map(symbol => <option key={symbol}>{symbol}</option>)}
            </select>
            <select className={control} aria-label="Test timeframe" value={frame} onChange={event => setFrame(event.target.value as Frame)}>
              {frames.map(item => <option key={item}>{item}</option>)}
            </select>
            <button type="button" className={control} disabled={diagnosing || loading || saving} onClick={() => void diagnose("instrument")}>Test Selected Instrument</button>
          </div>
          <p role="status" className={`text-xs ${muted}`}>{diagnosing ? "Checking Twelve Data…" : diagnosticStatus}</p>
          {price.checks.length > 0 && <div>
            <h3 className="mb-2 text-xs font-semibold">Instrument checks</h3>
            <ul className="grid gap-2 text-xs sm:grid-cols-2">
              {price.checks.map(item => <li className="rounded border border-[var(--mi-border)] p-2" key={item.symbol}>
                <strong>{item.symbol} · {item.frame}</strong>
                <p>Quote {item.quote ? "received" : item.quoteIssue ? issues[item.quoteIssue] : "unavailable"} · {item.candles ? `${item.candles} candles` : item.seriesIssue ? issues[item.seriesIssue] : "No candles"}</p>
                <p className={muted}>{item.observedAt ? `${formatTime(item.observedAt)} · ${item.stale ? "Stale observation" : "Within freshness threshold"}` : "Observation time unavailable"}</p>
                <p className={muted}>Checked {formatTime(item.at)}</p>
              </li>)}
            </ul>
          </div>}
        </div>
        <div className="space-y-2 rounded-lg border border-[var(--mi-border)] p-3">
          <div className="flex items-center justify-between gap-2 text-sm font-semibold"><span>LMAX Demo</span><Badge tone="amber">{report.health.demo}</Badge></div>
          <p className={`text-xs ${muted}`}>{report.licenses.lmaxPublic ? tr("Server redistribution permission configured", "مجوز توزیع تنظیم شده") : tr("Internal access only", "فقط دسترسی داخلی")}</p>
          {!!report.health.instruments.length && <p className={`text-xs ${muted}`}>{report.health.instruments.map(item => item.label).join(" · ")}</p>}
        </div>
      </div> : <Empty title={tr("Settings unavailable", "تنظیمات در دسترس نیست")} />}
    </Panel>
    {form && report && <form className="space-y-4" onSubmit={submit}>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={tr("Features and permissions", "امکانات و دسترسی‌ها")}>
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {([
              ["enabled", tr("Market Intelligence", "هوش بازار")], ["radar", tr("Liquidity Radar", "رادار نقدینگی")],
              ["twelveDataInternal", tr("Enable Twelve Data internal testing", "آزمایش داخلی Twelve Data")],
              ["simulation", tr("Educational simulation", "شبیه‌سازی آموزشی")], ["lmax", "LMAX Demo"],
              ["lmaxPublic", tr("Share LMAX Demo with eligible users", "نمایش LMAX Demo به کاربران مجاز")],
            ] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form[key]} disabled={key === "lmaxPublic" && !report.licenses.lmaxPublic && !form[key] ||
                key === "twelveDataInternal" && (!report.licenses.internalAllowed || !report.licenses.twelveDataKey) && !form[key]} onChange={event => field(key, event.target.checked)} />{label}
            </label>)}
            {([
              ["access", tr("Market access", "دسترسی بازار")], ["radarAccess", tr("Radar access", "دسترسی رادار")], ["futurePremium", tr("Future licensed features", "ویژگی‌های مجاز آینده")],
            ] as const).map(([key, label]) => <label key={key} className={`grid gap-1 text-xs ${muted}`}>{label}
              <select className={control} value={form[key]} onChange={event => {
                const value = event.target.value as MarketSettings["access"];
                if (key !== "futurePremium") field(key, value);
                else if (value !== "authenticated") field(key, value);
              }}>
                {key !== "futurePremium" && <option value="authenticated">{tr("All authenticated users", "همهٔ کاربران واردشده")}</option>}
                <option value="paid">{tr("Paid subscribers and admins", "مشترکان پولی و مدیران")}</option>
                <option value="admin">{tr("Admins only", "فقط مدیران")}</option>
              </select>
            </label>)}
          </div>
        </Panel>
        <Panel title={tr("Authorized prices and retention", "قیمت‌های مجاز و نگهداری")}>
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <label className={`grid gap-1 text-xs ${muted}`}>{tr("Price provider", "منبع قیمت")}
              <select className={control} value={form.provider} onChange={event => field("provider", event.target.value as MarketSettings["provider"])}>
                <option value="none">{tr("Unavailable", "دردسترس نیست")}</option>
                <option value="twelve-data" disabled={!report.licenses.twelveData}>Twelve Data</option>
              </select>
            </label>
            {([
              ["updateSeconds", tr("Price refresh (seconds)", "به‌روزرسانی قیمت (ثانیه)"), 15, 300],
              ["demoUpdateSeconds", tr("Demo refresh (seconds)", "به‌روزرسانی آزمایشی (ثانیه)"), 1, 10],
              ["retentionMinutes", tr("Demo snapshot retention (minutes)", "نگهداری نمای آزمایشی (دقیقه)"), 1, 60],
            ] as const).map(([key, label, min, max]) => <label key={key} className={`grid gap-1 text-xs ${muted}`}>{label}
              <input type="number" min={min} max={max} required className={control} value={form[key]} onChange={event => field(key, event.target.valueAsNumber)} />
            </label>)}
            <fieldset className="space-y-2 sm:col-span-2">
              <legend className="mb-1 text-xs font-semibold">{tr("Authorized symbols", "نمادهای مجاز")}</legend>
              <div className="flex flex-wrap gap-2">{instruments.map(item => <label className={control} key={item}><input type="checkbox" checked={form.instruments.includes(item)} onChange={event => field("instruments", event.target.checked ? [...form.instruments, item] : form.instruments.filter(symbol => symbol !== item))} />{item}</label>)}</div>
            </fieldset>
            <fieldset className="space-y-2 sm:col-span-2">
              <legend className="mb-1 text-xs font-semibold">{tr("Entitled timeframes", "بازه‌های زمانی مجاز")}</legend>
              <div className="flex flex-wrap gap-2">{frames.map(item => <label className={control} key={item}><input type="checkbox" checked={form.timeframes.includes(item)} onChange={event => field("timeframes", event.target.checked ? [...form.timeframes, item] : form.timeframes.filter(frame => frame !== item))} />{item}</label>)}</div>
            </fieldset>
          </div>
        </Panel>
      </div>
      <Panel title={tr("Session hours", "ساعت نشست‌ها")}>
        <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-4">{sessionDefinitions.map((item, index) => <fieldset key={item.id} className="flex flex-wrap items-center gap-2">
          <legend className="mb-1 text-xs font-semibold">{item.name} · {item.zone}</legend>
          {(["open", "close"] as const).map(side => <label key={side} className={`grid gap-1 text-xs ${muted}`}>{side === "open" ? tr("Local open", "باز شدن محلی") : tr("Local close", "بسته شدن محلی")}
            <input type="number" required min={0} max={23} className={control} value={form.hours[index][side]} onChange={event => field("hours", form.hours.map((hour, row) => row === index ? { ...hour, [side]: event.target.valueAsNumber } : hour))} />
          </label>)}
        </fieldset>)}</div>
      </Panel>
      <div className="flex items-center gap-3">
        <button className={control + " " + activeControl} disabled={saving || loading} type="submit">{saving ? tr("Saving…", "در حال ذخیره…") : tr("Save settings", "ذخیرهٔ تنظیمات")}</button>
        <p role={failed ? "alert" : "status"} className="text-sm">{notice}</p>
      </div>
    </form>}
    <HistoryAdmin />
  </div>;
}

