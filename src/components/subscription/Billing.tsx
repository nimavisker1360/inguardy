"use client";
import { ReceiptDetails } from "./ReceiptDetails";
import { paymentMessage } from "@/lib/sandbox-status";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { Journey } from "./Journey";
import {
  ArrowRight,
  BookOpen,
  Moon,
  Sun,
  LayoutDashboard,
  ReceiptText,
} from "lucide-react";
import { BillingBoundary } from "./BillingBoundary";
import {
  checkoutSession,
  formatAmount,
  readBilling,
  type BillingState,
} from "@/lib/premium";
import { requestedTerm } from "@/lib/billing";
import { useLanguage, LearningLanguageScope } from "@/lib/language-context";
import { LocalTime } from "../LocalTime";
import { DASHBOARD_THEME_STORAGE_KEY } from "@/lib/dashboard-theme";
import { MemberOverview } from "./MemberOverview";
import s from "./journey.module.css";
import { refreshCredits } from "../AIUsageIndicator";
import { noticeText } from "@/lib/billing-notices";
const panel =
  "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-7";
const action =
  "block w-full rounded-xl bg-blue-600 px-4 py-3 text-center text-sm font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";
const muted = "text-sm leading-6 text-slate-600 dark:text-slate-300";
export function Billing({
  account = false,
  selectedTier,
  initialDays = 180,
  sandbox,
}: {
  account?: boolean;
  initialDays?: number;
  selectedTier?: string;
  assessment?: boolean;
  sandbox?: {
    notice: ReactNode;
    history: ReactNode;
    busy: string;
    available: (slug: string, price: number) => boolean;
    checkout: (slug: string) => void;
  };
}) {
  const [language, setLang] = useState(useLanguage().language);
  const [mode, theme] = useState<"light" | "dark">();
  useEffect(() => {
    try {
      const lang =
        new URLSearchParams(location.search).get("lang") ??
        localStorage.getItem("inguardy-pricing-language");
      if (lang === "fa" || lang === "en") {
        setLang(lang);
        localStorage.setItem("inguardy-pricing-language", lang);
      }
      const saved =
        localStorage.getItem("inguardy-pricing-theme") ??
        localStorage.getItem(DASHBOARD_THEME_STORAGE_KEY);
      if (saved === "dark" || saved === "light") theme(saved);
    } catch {}
  }, []);
  const fa = language === "fa",
    t = (en: string, ir: string) => (fa ? ir : en);
  const [selected, setSelected] = useState(selectedTier);
  const [data, set] = useState<BillingState>(),
    [error, fail] = useState(false),
    [days, select] = useState(initialDays),
    [busy, wait] = useState(false),
    [order, watch] = useState(""),
    [now, time] = useState(0);
  const anchor = useRef(0),
    key = useRef({ slug: "", key: "" });
  const pending = useRef<AbortController | null>(null);
  const buying = useRef(false);
  const load = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const r = await fetch("/api/billing" + (account ? "?account=1" : ""), {
        cache: "no-store",
        signal: controller.signal,
      });
      if (pending.current !== controller) return;
      if (r.status === 401 || r.status === 403) {
        set(undefined);
        watch("");
      }
      if (!r.ok) throw Error();
      const result = readBilling(await r.json(), account);
      if (pending.current !== controller) return;
      if (result.serverTime) {
        anchor.current = Date.parse(result.serverTime) - performance.now();
        time(Date.parse(result.serverTime));
      }
      set(result);
      fail(false);
    } catch {
      if (pending.current === controller) fail(true);
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
    }
  }, [account]);
  useEffect(() => {
    void load();
    const restore = () => {
      const params = new URLSearchParams(location.search);
      if (account) watch(params.get("order") || "");
      const requested = requestedTerm(params.get("plan"), params.get("days"));
      setSelected(requested.tier ?? selectedTier);
      let next = requested.days;
      try {
        next ??= requestedTerm(
          null,
          localStorage.getItem("inguardy-days"),
        ).days;
        if (requested.days)
          localStorage.setItem("inguardy-days", String(requested.days));
      } catch {}
      select(next ?? initialDays);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      pending.current?.abort();
      pending.current = null;
    };
  }, [account, load, initialDays, selectedTier]);
  function updateUrl(value: number, orderId?: string) {
    const url = new URL(location.href);
    url.searchParams.set("days", String(value));
    if (selected) url.searchParams.set("plan", selected + "_" + value + "D");
    if (orderId) url.searchParams.set("order", orderId);
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  const status = data?.receipts?.find((r) => r.id === order)?.status;
  const settled =
    !!status &&
    ["paid", "failed", "refunded", "partial_refund"].includes(status);
  useEffect(() => {
    if (!account) return;
    if (settled) {
      refreshCredits();
    }
    const id = setInterval(
      () => {
        if (!document.hidden && !pending.current) void load();
      },
      order && !settled ? 3500 : 60000,
    );
    const clock = setInterval(
      () => time(anchor.current + performance.now()),
      1000,
    );
    window.addEventListener("sandbox-change", load);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(id);
      clearInterval(clock);
      window.removeEventListener("sandbox-change", load);
      window.removeEventListener("focus", load);
    };
  }, [order, settled, account, load]);
  async function buy(slug: string) {
    if (sandbox) return sandbox.checkout(slug);
    if (
      buying.current ||
      !data?.plans.some(
        (p) =>
          p.slug === slug &&
          p.enabled &&
          !(p.tier === "COACH" && data.guide?.protectedFull),
      )
    )
      return;
    buying.current = true;
    wait(true);
    fail(false);
    try {
      if (key.current.slug !== slug || settled)
        key.current = { slug, key: crypto.randomUUID() };
      const offer = data?.plans.find((p) => p.slug === slug);
      const acceptedDue =
        offer?.credit !== undefined && offer.difference !== undefined
          ? Math.round(offer.difference * 100)
          : undefined;
      const r = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...key.current, acceptedDue }),
      });
      if (!r.ok) throw Error();
      const v = checkoutSession.parse(await r.json());
      watch(v.orderId);
      updateUrl(days, v.orderId);
      window.location.assign(v.purchaseUrl);
    } catch {
      fail(true);
    } finally {
      buying.current = false;
      wait(false);
    }
  }
  const current = data?.current,
    left = current ? Math.max(0, Date.parse(current.end) - now) : 0;
  const locked = error || busy || !!sandbox?.busy;
  return (
    <LearningLanguageScope language={language}>
      <section
        lang={language}
        data-theme={mode}
        id="pricing"
        style={{ scrollMarginTop: "82px" }}
        dir={fa ? "rtl" : "ltr"}
        className={
          s.shell +
          " " +
          (mode === "dark" ? "dark " : "") +
          (account
            ? "min-h-screen bg-slate-50 px-4 pt-6 pb-14 text-slate-950 dark:bg-slate-950 dark:text-slate-100 sm:px-6 sm:pt-8"
            : "bg-slate-50 px-3 py-10 text-slate-950 dark:bg-slate-950 dark:text-slate-100 sm:px-6")
        }
      >
        <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-6">
          <div className={s.controls}>
            <button
              type="button"
              onClick={() => {
                const next = fa ? "en" : "fa";
                setLang(next);
                const u = new URL(location.href);
                u.searchParams.set("lang", next);
                history.replaceState(null, "", u);
                try {
                  localStorage.setItem("inguardy-pricing-language", next);
                } catch {}
              }}
            >
              {fa ? "English" : "فارسی"}
            </button>
            <button
              type="button"
              className={s.theme}
              aria-label={t("Switch pricing theme", "تغییر نمای قیمت‌ها")}
              onClick={(e) => {
                const next =
                  getComputedStyle(e.currentTarget)
                    .getPropertyValue("--night")
                    .trim() === "1"
                    ? "light"
                    : "dark";
                theme(next);
                try {
                  localStorage.setItem("inguardy-pricing-theme", next);
                } catch {}
              }}
            >
              <Moon size={17} />
              <Sun size={17} />
            </button>
          </div>
          {account && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-2xl font-bold tracking-tight sm:text-[2rem]">
                {t("Your subscription", "اشتراک شما")}
              </h1>
              <Link
                href={
                  current?.status === "SANDBOX"
                    ? "/dashboard/home"
                    : current
                      ? "/dashboard"
                      : "/dashboard/academy"
                }
                className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300"
              >
                {current ? (
                  <LayoutDashboard className="size-4" />
                ) : (
                  <BookOpen className="size-4" />
                )}
                {current
                  ? t("Dashboard", "داشبورد")
                  : t("Learning path", "مسیر آموزشی")}
                <ArrowRight className="size-4 rtl:rotate-180" />
              </Link>
            </div>
          )}
          {error && (
            <button className={action} onClick={load} role="alert">
              {t(
                "Could not complete the request. Check status and retry.",
                "درخواست انجام نشد. وضعیت را دوباره بررسی کنید.",
              )}
            </button>
          )}
          {!data && !error && (
            <p role="status" style={{ minHeight: "100svh" }}>
              {t("Loading plans…", "در حال بارگذاری…")}
            </p>
          )}
          {data && !data.enabled && (
            <Link className={action} href="/premium">
              {t("View subscriptions", "مشاهده اشتراک‌ها")}
            </Link>
          )}
          {data?.enabled && (
            <>
              {account && (
                <BillingBoundary area="account" onRetry={load}>
                  {!current && (
                    <p className={muted}>
                      {data.expired ? (
                        <>
                          {t("Paid access expired", "پایان اشتراک")} ·{" "}
                          <LocalTime value={data.expired} />
                        </>
                      ) : (
                        t("Free access", "دسترسی رایگان")
                      )}
                    </p>
                  )}
                  {current && (
                    <MemberOverview data={data} fa={fa} left={left} />
                  )}
                  {data.scheduled && (
                    <p className={muted}>
                      {t("Scheduled plan", "پلن رزرو شده")} ·{" "}
                      {data.scheduled.name} ·{" "}
                      <LocalTime value={data.scheduled.start} />
                    </p>
                  )}
                  {!!data.notices?.length && (
                    <div className="space-y-1 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                      {data.notices.slice(0, 4).map((n) => (
                        <p key={n.id} className={muted}>
                          {noticeText(n.kind, fa)} ·{" "}
                          <LocalTime value={n.dueAt} />
                        </p>
                      ))}
                    </div>
                  )}
                </BillingBoundary>
              )}
              {order && (
                <p role="status" className={panel}>
                  {status === "failed"
                    ? t("Payment failed", "پرداخت ناموفق")
                    : settled
                      ? noticeText(status!, fa)
                      : t(
                          "Waiting for verified payment",
                          "در انتظار تأیید پرداخت",
                        )}{" "}
                  · <bdi>{order}</bdi>
                </p>
              )}
              {sandbox?.notice}
              <BillingBoundary area="offers" onRetry={load}>
                <Journey
                  fa={fa}
                  data={data}
                  days={days}
                  selected={selected}
                  account={account}
                  locked={locked}
                  busy={busy}
                  test={sandbox}
                  buy={buy}
                  choose={(n) => {
                    select(n);
                    try {
                      localStorage.setItem("inguardy-days", String(n));
                    } catch {}
                    updateUrl(n);
                  }}
                />
              </BillingBoundary>
              {account && (
                <BillingBoundary area="history" onRetry={load}>
                  <div id="history" className="scroll-mt-24">
                    {sandbox ? sandbox.history : <History data={data} />}
                  </div>
                </BillingBoundary>
              )}
            </>
          )}
        </div>
      </section>
    </LearningLanguageScope>
  );
}

function History({ data }: { data: BillingState }) {
  const fa = useLanguage().language === "fa",
    t = (en: string, ir: string) => (fa ? ir : en);
  return (
    <div className={panel}>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
        <ReceiptText className="size-5 text-blue-600 dark:text-blue-300" />
        {t("Billing History", "سوابق پرداخت")}
      </h2>
      {!data.receipts?.length && (
        <p className={muted}>
          {t("No transactions yet.", "تراکنشی وجود ندارد.")}
        </p>
      )}
      {data.receipts?.map((r, i) => (
        <div
          key={r.id + i}
          className="flex flex-wrap justify-between gap-2 border-t py-3 text-sm"
        >
          <div className="min-w-0">
            <b>{r.name}</b> · {r.provider} ·{" "}
            {r.details ? paymentMessage(r.status, fa) : r.status}
            <div className="break-all text-xs">{r.id}</div>
          </div>
          <div>
            <bdi>{formatAmount(r.amount, r.currency, fa)}</bdi> ·{" "}
            {r.details && !r.details.actual
              ? t("Order created", "ثبت سفارش") + " "
              : ""}
            <LocalTime value={r.date} />
          </div>
          {r.details && <ReceiptDetails data={r.details} />}
        </div>
      ))}
    </div>
  );
}
