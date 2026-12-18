"use client";
import {LocalTime} from "@/components/LocalTime";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { BellRing, CheckCircle2, Clock, Mail, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language-context";
import { MAX_ACTIVE_PRICE_ALERTS, PRICE_ALERT_SYMBOLS, currencyPair, formatPriceAlertTarget, parsePriceAlertPrice } from "@/lib/price-alerts";

type Alert = {
  id: string;
  symbol: string;
  targetPrice: string;
  upperPrice: string | null;
  triggeredAt: string | null;
  emailEnabled: boolean;
  emailSentAt: string | null;
};

type Alerts = { active: Alert[]; triggered: Alert[]; emailVerified: boolean };

const inputClass = "mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const panelClass = "rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-slate-900";

export function CurrencyPriceAlerts() {
  const { language } = useLanguage();
  const fa = language === "fa";
  const [data, setData] = useState<Alerts | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [symbol, setSymbol] = useState<string>(PRICE_ALERT_SYMBOLS.forex[0]);
  const [target, setTarget] = useState("");
  const [upper, setUpper] = useState("");
  const [useRange, setUseRange] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const pendingRequest = useRef<AbortController | null>(null);
  const scrolledTo = useRef("");

  const refresh = useCallback(async () => {
    pendingRequest.current?.abort();
    const controller = new AbortController();
    pendingRequest.current = controller;
    try {
      const response = await fetch("/api/price-alerts", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Could not load alerts");
      const current = await response.json() as Alerts;
      if (controller.signal.aborted) return;
      setData(current);
      setLoadError(false);
    } catch {
      if (!controller.signal.aborted) setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 15_000);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      pendingRequest.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id && scrolledTo.current !== id && data?.triggered.some(item => item.id === id)) {
      scrolledTo.current = id;
      document.getElementById(id)?.scrollIntoView({ block: "nearest" });
    }
  }, [data]);

  async function createAlert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const targetPrice = parsePriceAlertPrice(target);
    const upperPrice = useRange ? parsePriceAlertPrice(upper) : null;
    if (!targetPrice || (useRange && !upperPrice)) {
      setFormError(fa ? "قیمت معتبر و بزرگ‌تر از صفر وارد کنید." : "Enter a valid price greater than zero.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/price-alerts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol, targetPrice, upperPrice, emailEnabled: Boolean(data?.emailVerified && emailEnabled) }),
      });
      if (!response.ok) {
        const { error } = await response.json();
        if (error === "INVALID_RANGE") {
          setFormError(fa ? "سقف بازه باید از کف آن بالاتر باشد." : "The upper price must be greater than the lower price.");
          return;
        }
        if (error === "ACTIVE_LIMIT") {
          setFormError(fa ? `حداکثر ${MAX_ACTIVE_PRICE_ALERTS} هشدار فعال مجاز است.` : `You can have up to ${MAX_ACTIVE_PRICE_ALERTS} active alerts.`);
          return;
        }
        if (error === "EMAIL_UNVERIFIED") {
          setFormError(fa ? "برای دریافت ایمیل، نشانی ایمیل حساب را تأیید کنید." : "Verify your account email to receive price alerts by email.");
          await refresh();
          return;
        }
        throw new Error("Could not create alert");
      }
      const { alert } = await response.json() as { alert: Alert };
      setData(current => current && !current.active.some(item => item.id === alert.id) && !current.triggered.some(item => item.id === alert.id)
        ? { ...current, active: [alert, ...current.active] } : current);
      setTarget("");
      setUpper("");
      toast.success(fa ? "هشدار قیمت ثبت شد" : "Price alert set");
      await refresh();
    } catch {
      setFormError(fa ? "ثبت هشدار ممکن نشد. دوباره تلاش کنید." : "Could not save the alert. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function cancelAlert(id: string) {
    setCancelling(id);
    try {
      const response = await fetch(`/api/price-alerts/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (response.status === 404) {
        toast.info(fa ? "وضعیت این هشدار تغییر کرده است." : "This alert has already changed status.");
      } else if (response.ok) {
        setData(current => current ? { ...current, active: current.active.filter(item => item.id !== id) } : current);
        toast.success(fa ? "هشدار لغو شد" : "Alert cancelled");
      } else {
        throw new Error("Could not cancel alert");
      }
      await refresh();
    } catch {
      toast.error(fa ? "لغو هشدار ممکن نشد." : "Could not cancel the alert.");
    } finally {
      setCancelling(null);
    }
  }

  const targetLabel = useRange ? (fa ? "کف بازه" : "Lower price") : (fa ? "قیمت هدف" : "Target price");
  const quote = currencyPair(symbol).split("/")[1];

  return (
    <section className="mx-auto w-full max-w-6xl space-y-6 text-slate-950 dark:text-slate-50" dir={fa ? "rtl" : "ltr"} aria-labelledby="price-alerts-heading">
      <header className="flex items-start gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"><BellRing size={23} aria-hidden /></div>
        <div>
          <h1 id="price-alerts-heading" className="text-2xl font-bold sm:text-3xl">{fa ? "هشدار قیمت ارز" : "Currency price alerts"}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{fa ? "یک قیمت یا بازه تعیین کنید تا وقتی نرخ بازار به آن رسید، هشدار بگیرید." : "Get notified when the market reaches your price or enters your range."}</p>
        </div>
      </header>

      <form onSubmit={createAlert} className={`${panelClass} space-y-4 p-4 sm:p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{fa ? "هشدار جدید" : "New alert"}</h2>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={useRange} onChange={event => { setUseRange(event.target.checked); setFormError(null); }} />
            {fa ? "بازهٔ قیمتی" : "Use a price range"}
          </label>
        </div>
        <div className={`grid gap-3 ${useRange ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          <label className="text-sm font-medium">
            {fa ? "جفت‌ارز" : "Currency pair"}
            <select className={inputClass} value={symbol} onChange={event => setSymbol(event.target.value)}>
              <optgroup label={fa ? "فارکس" : "Forex"}>{PRICE_ALERT_SYMBOLS.forex.map(value => <option key={value} value={value}>{currencyPair(value)}</option>)}</optgroup>
              <optgroup label={fa ? "رمزارز" : "Crypto"}>{PRICE_ALERT_SYMBOLS.crypto.map(value => <option key={value} value={value}>{currencyPair(value)}</option>)}</optgroup>
              <optgroup label={fa ? "طلا" : "Gold"}>
                <option value={PRICE_ALERT_SYMBOLS.gold}>{fa ? "طلا" : "Gold"} ({currencyPair(PRICE_ALERT_SYMBOLS.gold)})</option>
              </optgroup>
            </select>
          </label>
          <label className="text-sm font-medium">
            {targetLabel} <span dir="ltr" className="text-xs font-normal text-slate-500 dark:text-slate-400">({quote})</span>
            <input required className={inputClass} value={target} onChange={event => setTarget(event.target.value)} inputMode="decimal" dir="ltr" maxLength={24} autoComplete="off" />
          </label>
          {useRange && <label className="text-sm font-medium">
            {fa ? "سقف بازه" : "Upper price"} <span dir="ltr" className="text-xs font-normal text-slate-500 dark:text-slate-400">({quote})</span>
            <input required className={inputClass} value={upper} onChange={event => setUpper(event.target.value)} inputMode="decimal" dir="ltr" maxLength={24} autoComplete="off" />
          </label>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-slate-600 dark:text-slate-400">
            {data?.emailVerified ? <label className="inline-flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={emailEnabled} onChange={event => setEmailEnabled(event.target.checked)} />
              {fa ? "ایمیل هم ارسال شود" : "Also send me an email"}
            </label> : data && (fa ? "با تأیید ایمیل حساب، می‌توانید هشدار ایمیلی را هم فعال کنید." : "Verify your account email to enable email alerts.")}
          </div>
          <button type="submit" disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-semibold text-white hover:bg-violet-600 disabled:opacity-60">
            <Plus size={17} aria-hidden />{saving ? (fa ? "در حال ثبت…" : "Saving…") : (fa ? "ثبت هشدار" : "Set alert")}
          </button>
        </div>
        {formError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{formError}</p>}
      </form>

      {loadError && <button type="button" onClick={() => void refresh()} className="text-sm font-medium text-rose-700 dark:text-rose-300">{fa ? "دریافت هشدارها ممکن نشد. تلاش دوباره" : "Could not load alerts. Retry"}</button>}
      {!data && !loadError && <p role="status" className="text-sm text-slate-500">{fa ? "در حال دریافت هشدارها…" : "Loading alerts…"}</p>}
      {data && <div className="grid items-start gap-4 lg:grid-cols-2">
        {([false, true] as const).map(triggered => {
          const items = triggered ? data.triggered : data.active;
          const Icon = triggered ? CheckCircle2 : Clock;
          return <section key={String(triggered)} className={panelClass}>
            <h2 className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 font-semibold sm:px-5 dark:border-white/10"><Icon size={17} className={triggered ? "text-emerald-600 dark:text-emerald-400" : "text-violet-600 dark:text-violet-400"} aria-hidden />
              {triggered ? (fa ? "هشدارهای ارسال‌شده" : "Triggered alerts") : (fa ? "هشدارهای فعال" : "Active alerts")}
            </h2>
            {!items.length && <p className="px-4 py-6 text-sm text-slate-500 sm:px-5 dark:text-slate-400">{triggered ? (fa ? "هنوز هشداری فعال نشده است." : "No alerts have triggered yet.") : (fa ? "هنوز هشدار فعالی ندارید." : "You have no active alerts.")}</p>}
            <ul className="max-h-[27rem] divide-y divide-slate-100 overflow-y-auto dark:divide-white/10">
              {items.map(item => <li key={item.id} id={item.id} className="flex min-h-16 items-center justify-between gap-3 px-4 py-2.5 sm:px-5 target:bg-violet-50 dark:target:bg-violet-500/15">
                <div className="min-w-0">
                  <p dir="ltr" className="flex flex-wrap items-baseline gap-x-2 text-sm tabular-nums" style={{ justifyContent: fa ? "flex-end" : undefined }}>
                    <strong>{currencyPair(item.symbol)}</strong><span className="text-slate-600 dark:text-slate-300">{formatPriceAlertTarget(item.targetPrice, item.upperPrice)}</span>
                  </p>
                  {item.triggeredAt && <time dateTime={item.triggeredAt} className="text-xs text-slate-500 dark:text-slate-400">{<LocalTime value={item.triggeredAt}/>}</time>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {item.emailEnabled && <span title={item.emailSentAt ? (fa ? "ایمیل ارسال شد" : "Email sent") : (fa ? "هشدار ایمیلی فعال است" : "Email enabled")} className="text-slate-500 dark:text-slate-400"><Mail size={16} /></span>}
                  {!triggered && <button type="button" disabled={cancelling !== null} onClick={() => void cancelAlert(item.id)} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-white/10"><X size={14} aria-hidden />{fa ? "لغو" : "Cancel"}</button>}
                </div>
              </li>)}
            </ul>
          </section>;
        })}
      </div>}
    </section>
  );
}
