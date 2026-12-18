"use client";
import {LocalTime} from "@/components/LocalTime";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, CheckCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language-context";
import { PRICE_ALERTS_PATH, currencyPair, formatPriceAlertTarget, type PriceAlertNotification } from "@/lib/price-alerts";

type RiskNotification = {
  id: string;
  accountId: string;
  accountName: string;
  createdAt: string;
  readAt: string | null;
  riskLevel: string;
  riskScore: number;
  marginLevel: number | null;
  reasons: unknown;
};
type Notification = (RiskNotification & { kind: "risk" }) | (PriceAlertNotification & { kind: "price"; createdAt: string });
type NotificationResponse<T> = { notifications: T[]; unreadCount: number };

const endpoints = {
  risk: "/api/risk-guardian/notifications",
  price: "/api/price-alerts/notifications",
};

async function loadNotifications<T>(endpoint: string, signal: AbortSignal) {
  const response = await fetch(endpoint, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Could not load notifications");
  return response.json() as Promise<NotificationResponse<T>>;
}

function notificationTitle(item: Notification, fa: boolean) {
  if (item.kind === "price") {
    return fa ? `قیمت ${currencyPair(item.symbol)} به هدف رسید` : `${currencyPair(item.symbol)} price alert reached`;
  }
  const reasons = Array.isArray(item.reasons) ? item.reasons as { code?: string }[] : [];
  if (reasons.some(reason => reason.code === "MARGIN_CALL_REACHED")) {
    return fa ? "سطح مارجین به حد کال مارجین رسید" : "Margin call level reached";
  }
  if (reasons.some(reason => reason.code === "MARGIN_CALL_APPROACHING")) {
    return fa ? "حساب به کال مارجین نزدیک می‌شود" : "Approaching margin call";
  }
  if (reasons.some(reason => reason.code === "STOP_OUT_PROXIMITY")) {
    return fa ? "حساب به استاپ‌اوت نزدیک است" : "Approaching stop-out";
  }
  const label = item.riskLevel.replaceAll("_", " ").toLowerCase();
  return fa ? `هشدار ریسک ${item.riskLevel === "CRITICAL" ? "بحرانی" : item.riskLevel === "HIGH_RISK" ? "بالا" : "حساب"}` : `${label} account risk alert`;
}

function notificationDescription(item: Notification) {
  if (item.kind === "price") return formatPriceAlertTarget(item.targetPrice, item.upperPrice);
  return `${item.accountName}${item.marginLevel == null ? "" : ` · ${item.marginLevel.toFixed(1)}%`}`;
}

function notificationHref(item: Notification) {
  return item.kind === "price" ? `${PRICE_ALERTS_PATH}#${encodeURIComponent(item.id)}` : `/dashboard/risk-guardian?accountId=${encodeURIComponent(item.accountId)}`;
}

export function RiskNotificationBell() {
  const { language } = useLanguage();
  const fa = language === "fa";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [risk, setRisk] = useState<NotificationResponse<RiskNotification> | null>(null);
  const [price, setPrice] = useState<NotificationResponse<PriceAlertNotification> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const refreshRequest = useRef<AbortController | null>(null);
  const knownIds = useRef<{ risk?: Set<string>; price?: Set<string> }>({});

  const unreadCount = (risk?.unreadCount ?? 0) + (price?.unreadCount ?? 0);
  const items: Notification[] = [
    ...(risk?.notifications ?? []).map(item => ({ ...item, kind: "risk" as const })),
    ...(price?.notifications ?? []).map(item => ({ ...item, kind: "price" as const, createdAt: item.triggeredAt })),
  ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const label = fa ? "اعلان‌ها" : "Notifications";

  const refresh = useCallback(async () => {
    refreshRequest.current?.abort();
    const controller = new AbortController();
    refreshRequest.current = controller;
    const [riskResult, priceResult] = await Promise.allSettled([
      loadNotifications<RiskNotification>(endpoints.risk, controller.signal),
      loadNotifications<PriceAlertNotification>(endpoints.price, controller.signal),
    ]);
    if (controller.signal.aborted) return;

    function announce(kind: Notification["kind"], notifications: Notification[]) {
      const previousIds = knownIds.current[kind];
      knownIds.current[kind] = new Set(notifications.map(item => item.id));
      const newest = previousIds && notifications.find(item => !item.readAt && !previousIds.has(item.id));
      if (newest) toast.warning(notificationTitle(newest, fa), {
        description: notificationDescription(newest),
        action: { label: fa ? "مشاهده" : "View", onClick: () => router.push(notificationHref(newest)) },
      });
    }
    if (riskResult.status === "fulfilled") {
      setRisk(riskResult.value);
      announce("risk", riskResult.value.notifications.map(item => ({ ...item, kind: "risk" })));
    }
    if (priceResult.status === "fulfilled") {
      setPrice(priceResult.value);
      announce("price", priceResult.value.notifications.map(item => ({ ...item, kind: "price", createdAt: item.triggeredAt })));
    }
    setError(riskResult.status === "rejected" || priceResult.status === "rejected");
    setLoading(false);
  }, [fa, router]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15_000);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      refreshRequest.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  async function markRead(item?: Notification) {
    setMarkingRead(true);
    const paths = item ? [endpoints[item.kind]] : Object.values(endpoints);
    try {
      const results = await Promise.allSettled(paths.map(async endpoint => {
        const response = await fetch(endpoint, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item ? { id: item.id } : { all: true }),
        });
        if (!response.ok) throw new Error("Could not mark as read");
      }));
      if (results.some(result => result.status === "rejected")) throw new Error("Could not mark as read");
    } catch {
      toast.error(fa ? "ثبت اعلان به‌عنوان خوانده‌شده ناموفق بود" : "Could not mark notification as read");
    } finally {
      setMarkingRead(false);
      void refresh();
    }
  }

  function openNotification(item: Notification) {
    if (!item.readAt) void markRead(item);
    setOpen(false);
    router.push(notificationHref(item));
  }

  return <div className="relative" ref={rootRef}>
    <button type="button" aria-label={label} aria-expanded={open}
      aria-haspopup="dialog" onClick={() => { setOpen(value => !value); if (!open) void refresh(); }}
      className="dashboard-topbar-control relative grid h-9 w-9 place-items-center rounded-lg transition hover:bg-white/[0.07] focus-visible:outline-2 focus-visible:outline-sky-300">
      <Bell className="h-[18px] w-[18px]" color="#e2e8f0" aria-hidden />
      {unreadCount > 0 && <span className="absolute end-0 top-0 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-red-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-[#12151b]">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button>
    {open && <div role="dialog" aria-label={label} dir={fa ? "rtl" : "ltr"}
      className="fixed left-3 right-3 top-[60px] z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[0_20px_60px_rgba(15,23,42,.25)] sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-[min(22rem,calc(100vw-1.5rem))] dark:border-slate-700 dark:bg-slate-900 dark:text-white">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
        <div><p className="text-sm font-bold">{label}</p><p className="text-xs text-slate-500 dark:text-slate-400">{fa ? `${unreadCount} اعلان خوانده‌نشده` : `${unreadCount} unread`}</p></div>
        {unreadCount > 0 && <button type="button" disabled={markingRead} onClick={() => void markRead()} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline disabled:opacity-50 dark:text-violet-300"><CheckCheck size={14} />{fa ? "خواندن همه" : "Mark all read"}</button>}
      </div>
      <div className="max-h-96 overflow-y-auto">
        {loading && <p className="px-4 py-6 text-center text-sm text-slate-500">{fa ? "در حال بارگذاری…" : "Loading…"}</p>}
        {!loading && error && <button type="button" onClick={() => void refresh()} className="w-full px-4 py-6 text-center text-sm text-rose-600">{fa ? "دریافت اعلان‌ها ناموفق بود. تلاش دوباره" : "Could not load notifications. Retry"}</button>}
        {!loading && !error && items.length === 0 && <p className="px-4 py-6 text-center text-sm text-slate-500">{fa ? "هنوز اعلانی ندارید." : "No notifications yet."}</p>}
        {items.map(item => <button key={`${item.kind}:${item.id}`} type="button" onClick={() => openNotification(item)}
          className={`flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-start transition last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800 ${item.readAt ? "opacity-70" : "bg-rose-50/50 dark:bg-rose-500/5"}`}>
          {item.kind === "price"
            ? <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"><BellRing size={16} aria-hidden /></span>
            : <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"><TriangleAlert size={16} aria-hidden /></span>}
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{notificationTitle(item, fa)}</span><span dir={item.kind === "price" ? "ltr" : undefined} className="mt-0.5 block truncate text-xs text-slate-600 dark:text-slate-300" style={{ textAlign: fa ? "right" : "left" }}>{notificationDescription(item)}</span><span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">{<LocalTime value={item.createdAt}/>}</span></span>
          {!item.readAt && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-hidden />}
        </button>)}
      </div>
    </div>}
  </div>;
}
