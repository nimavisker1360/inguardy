"use client";
import Readiness from "./Readiness";
import type { Details } from "@/lib/receipt-details";
import { ReceiptDetails } from "@/components/subscription/ReceiptDetails";

import Link from "next/link";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ChartColumn,
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock3,
  Copy,
  FlaskConical,
  History,
  Inbox,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Wallet,
  Webhook,
  X,
} from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { LocalTime } from "@/components/LocalTime";
import { LoadingState } from "@/components/admin/AdminUI";
import s from "./payments.module.css";

type Delivery = {
  kind: string;
  fingerprint: string;
  createdAt: string;
  processedAt: string | null;
  retries: number;
  cancelAtPeriodEnd?: boolean | null;
};
type Row = {
  details: Details;
  userId: string;
  providerStatus: string | null;
  order: string;
  user: string;
  email: string;
  currentEmail: string;
  whopEmail: string | null;
  checkout: string | null;
  payment: string | null;
  product: string;
  variant: string;
  plan: string;
  amount: number;
  method: string | null;
  status: string;
  created: string;
  confirmed: string | null;
  expires?: string;
  refund: number;
  dispute: string | null;
  review: string | null;
  checked: string | null;
  deliveries: Delivery[];
};
type Report = {
  plans: string[];
  totals: Record<string, number | null>;
  rows: Row[];
  total: number;
  breakdown: [string, number][][];
  history: Record<string, string>[];
  events: Delivery[];
};
const path = "/api/admin/billing";
const initial = { q: "", plan: "", status: "", from: "", to: "" };
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (n: number | null) => (n == null ? "—" : usd.format(n));
const states: Record<string, [string, string]> = {
  paid: ["Paid", "پرداخت شده"],
  pending: ["Pending", "در انتظار"],
  creating: ["Creating", "در حال ایجاد"],
  failed: ["Failed", "ناموفق"],
  partial_refund: ["Partial refund", "بازپرداخت جزئی"],
  refunded: ["Refunded", "بازپرداخت شده"],
  dispute: ["Dispute", "اختلاف"],
  review: ["Needs review", "نیاز به بررسی"],
};
function useLabels() {
  const fa = useLanguage().language === "fa";
  const t = (en: string, persian: string) => (fa ? persian : en);
  function planName(plan: string) {
    const match = /^(COACH|FULL_PATH)_(\d+)D$/.exec(plan);
    if (!match) return plan;
    return (
      (match[1] === "COACH"
        ? t("Coach", "مربی")
        : t("Full Path", "مسیر کامل")) +
      " · " +
      match[2] +
      t(" days", " روز")
    );
  }
  return {
    t,
    planName,
    state: (key: string) => states[key]?.[fa ? 1 : 0] ?? key,
  };
}
function Events({ items }: { items: Delivery[] }) {
  const { t } = useLabels();
  if (!items.length)
    return <p>{t("No deliveries yet.", "رویدادی ثبت نشده است.")}</p>;
  return items.map((e) => (
    <div className={s.line} key={e.fingerprint}>
      <div>
        <strong>{e.kind}</strong>
        <small>{e.fingerprint}</small>
        {e.kind === "membership.cancel_at_period_end_changed" && (
          <small>
            {t(
              "Audit only · cancel at period end",
              "فقط ثبت · لغو در پایان دوره",
            )}{" "}
            {e.cancelAtPeriodEnd == null
              ? "—"
              : e.cancelAtPeriodEnd
                ? t("Yes", "بله")
                : t("No", "خیر")}
          </small>
        )}
      </div>
      <span>
        {e.processedAt ? t("Processed", "پردازش شد") : t("Queued", "در صف")} ·{" "}
        {t("Retries", "تلاش مجدد")} {e.retries}
      </span>
      <LocalTime value={e.createdAt} />
    </div>
  ));
}
function Reference({ value }: { value: string | null }) {
  const { t } = useLabels();
  const [message, set] = useState("");
  if (!value) return <>—</>;
  return (
    <span className={s.reference}>
      <bdi>{value}</bdi>
      <button
        aria-label={t("Copy ", "کپی ") + value}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set(t("Copied", "کپی شد"));
          } catch {
            set(t("Select and copy manually", "به صورت دستی کپی کنید"));
          }
          setTimeout(() => set(""), 1800);
        }}
      >
        <Copy size={14} />
      </button>
      <span role="status">{message}</span>
    </span>
  );
}
function Transaction({ r }: { r: Row }) {
  const { t, planName, state } = useLabels();
  const [expanded, toggle] = useState(false);
  const details: [string, ReactNode][] = [
    [
      t("Inguardy email", "ایمیل اینگاردی"),
      <Reference key="account" value={r.email} />,
    ],
    [
      t("Whop email", "ایمیل درگاه"),
      r.whopEmail ? (
        <Reference key="payer" value={r.whopEmail} />
      ) : (
        t("Not provided by Whop", "از Whop دریافت نشده")
      ),
    ],
    ...(r.currentEmail !== r.email
      ? [
          [t("Current account", "حساب فعلی"), r.currentEmail] as [
            string,
            string,
          ],
        ]
      : []),
    [t("Order ID", "شناسه سفارش"), <Reference key="order" value={r.order} />],
    [
      t("Payment ID", "شناسه پرداخت"),
      <Reference key="payment" value={r.payment} />,
    ],
    [
      t("Checkout ID", "شناسه تسویه"),
      <Reference key="checkout" value={r.checkout} />,
    ],
    [t("Method", "روش"), r.method],
    [
      t("Whop status", "وضعیت درگاه"),
      r.providerStatus ?? t("No receipt yet", "هنوز رسیدی نیست"),
    ],
    [
      t("Customer profile", "حساب مشتری"),
      <Link
        key="profile"
        className="text-emerald-400 hover:underline"
        href={`/admin/users/${encodeURIComponent(r.userId)}`}
      >
        {t("View user", "مشاهده کاربر")} →
      </Link>,
    ],
    [
      t("Confirmed", "تأیید"),
      r.confirmed && <LocalTime key="paid" value={r.confirmed} />,
    ],
    [
      t("Last receipt check", "آخرین بررسی رسید"),
      r.checked && <LocalTime key="checked" value={r.checked} />,
    ],
    [
      t("Subscription ends", "پایان اشتراک"),
      r.expires && <LocalTime key="expiry" value={r.expires} />,
    ],
    [t("Refunded", "برگشتی"), money(r.refund)],
    [t("Dispute", "اختلاف"), r.dispute],
    [t("Product / variant", "محصول و پلن"), r.product + " / " + r.variant],
  ];
  return (
    <article className={s.transaction}>
      <button
        type="button"
        className={s.row}
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        <span className={s.person}>
          <span className={s.avatar} aria-hidden>
            {(r.user || r.email).trim().slice(0, 1).toUpperCase()}
          </span>
          <span>
            <strong dir="auto">{r.user || t("Customer", "خریدار")}</strong>
            <bdi>{r.email}</bdi>
            {r.whopEmail && (
              <small>
                Whop · <bdi>{r.whopEmail}</bdi>
              </small>
            )}
          </span>
        </span>
        <span className={s.plan}>
          {planName(r.plan)}
          <small dir="ltr">#{r.order.slice(-8)}</small>
        </span>
        <strong className={s.amount} dir="ltr">
          {money(r.amount)}
          {r.refund > 0 && <small>−{money(r.refund)}</small>}
        </strong>
        <span className={s.status}>
          <span className={s.badge} data-state={r.status}>
            {state(r.status)}
          </span>
          {r.review && <small>{state("review")}</small>}
          {r.dispute && (
            <small>
              {state("dispute")} · {r.dispute}
            </small>
          )}
        </span>
        <span className={s.date}>
          <LocalTime value={r.confirmed ?? r.created} part="date" />
          <small>
            <LocalTime value={r.confirmed ?? r.created} part="time" />
          </small>
        </span>
        <ChevronDown className={s.arrow} size={16} />
      </button>
      {expanded && (
        <section className={s.detail}>
          <ReceiptDetails data={r.details} open />
          {r.review && <p>{r.review}</p>}
          <dl className={s.grid}>
            {details.map(([label, v]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <details>
            <summary>
              {t("Webhook deliveries", "رویدادها")} ({r.deliveries.length})
            </summary>
            <Events items={r.deliveries} />
          </details>
        </section>
      )}
    </article>
  );
}

function Analytics({ data }: { data: Report }) {
  const { t, planName } = useLabels(),
    n = data.totals;
  const items = [
    [t("Gross", "ناخالص"), money(n.gross)],
    [t("Tax", "مالیات"), money(n.tax)],
    [t("Whop fees", "کارمزد درگاه"), money(n.fees)],
    [t("After fees", "خالص پس از کارمزد"), money(n.net)],
    [t("Refunds", "بازپرداخت‌ها"), n.refunds],
    [t("Refunded", "مبلغ برگشتی"), money(n.refunded)],
    [t("Disputes", "اختلافات"), n.disputes],
    [t("Confirmed incl. refunds", "تأیید شده با احتساب برگشتی"), n.successful],
  ];
  const subscribers = [
    [t("Active", "فعال"), n.active],
    [t("Expired", "منقضی"), n.expired],
    ["Coach", n.coach],
    ["Full Path", n.fullPath],
    [t("Expiring in 7 days", "انقضا در ۷ روز"), n.expiring7d],
    [t("Scheduled terms", "دوره‌های آینده"), n.scheduled],
  ];
  const stats = (pairs: typeof items) => (
    <dl className={s.grid}>
      {pairs.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <details className={s.panel}>
      <summary>
        <ChartColumn size={17} />
        {t("Revenue and subscriptions", "درآمد و اشتراک‌ها")}
        <ChevronDown size={16} />
      </summary>
      <section className={s.detail}>
        {stats(items)}
        {!!n.successful && (
          <div className={s.grid}>
            {data.breakdown.map((group, i) => (
              <div key={i}>
                <strong>
                  {
                    [
                      t("Gross by plan", "ناخالص هر پلن"),
                      t("Gross by day (UTC)", "ناخالص روزانه (UTC)"),
                      t("Gross by method", "ناخالص هر روش"),
                    ][i]
                  }
                </strong>
                {group.map(([key, value]) => (
                  <div key={key} className={s.line}>
                    {planName(key)}
                    <bdi>{money(value)}</bdi>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        <h3>
          {t(
            "All subscribers · independent of payment filters",
            "همه مشترکان · مستقل از فیلتر پرداخت‌ها",
          )}
        </h3>
        {stats(subscribers)}
      </section>
    </details>
  );
}
export default function Payments() {
  return (
    <Suspense fallback={<LoadingState />}>
      <PaymentSearch />
    </Suspense>
  );
}
function PaymentSearch() {
  const order = useSearchParams().get("order")?.slice(0, 120) ?? "";
  return <PaymentReport key={order} order={order} />;
}
function PaymentReport({ order }: { order: string }) {
  const { t, state, planName } = useLabels();
  const [data, set] = useState<Report>(),
    [filters, apply] = useState({ ...initial, q: order }),
    [page, go] = useState(0),
    [refresh, again] = useState(0),
    [more, show] = useState(false),
    [busy, wait] = useState(false),
    [loading, load] = useState(true),
    [error, fail] = useState(false),
    [sync, result] = useState(""),
    [term, search] = useState(order);
  const query = new URLSearchParams(filters).toString();
  const invalid = !!(filters.from && filters.to && filters.from > filters.to);
  const update = (patch: Partial<typeof initial>) => {
    go(0);
    apply((prev) => ({ ...prev, ...patch }));
  };
  const reset = () => {
    search("");
    apply(initial);
    go(0);
    show(false);
  };
  useEffect(() => {
    const timer = setTimeout(() => {
      if (term.trim() !== filters.q) update({ q: term.trim() });
    }, 350);
    return () => clearTimeout(timer);
  }, [term, filters.q]);
  useEffect(() => {
    const ctrl = new AbortController();
    if (invalid) return;
    load(true);
    fail(false);
    fetch(path + "?" + query + "&page=" + page, {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const report: Report = await r.json();
        if (ctrl.signal.aborted) return;
        if (page && report.total <= page * 20) {
          go(Math.max(0, Math.ceil(report.total / 20) - 1));
          return;
        }
        set(report);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) load(false);
      });
    return () => ctrl.abort();
  }, [query, page, refresh, invalid]);
  async function reconcile() {
    wait(true);
    result("");
    try {
      const r = await fetch(path, { method: "POST" });
      if (r.status === 429) {
        result(
          t(
            "Please wait a minute before checking again.",
            "یک دقیقه دیگر تلاش کنید.",
          ),
        );
        return;
      }
      if (!r.ok) throw Error();
      result(t("Whop check complete.", "تطبیق با Whop انجام شد."));
      again((x) => x + 1);
    } catch {
      result(
        t(
          "Could not sync with Whop. Try again.",
          "تطبیق انجام نشد. دوباره تلاش کنید.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  const active = Object.values(filters).some(Boolean);
  const dateCount = Number(!!filters.from) + Number(!!filters.to);
  const n = data?.totals;
  const summary = [
    {
      label: t("After refunds", "پس از بازپرداخت"),
      value: money(n?.revenue ?? null),
      icon: Wallet,
      tone: "blue",
    },
    { label: state("paid"), value: n?.paid, icon: CircleCheck, tone: "green" },
    { label: state("pending"), value: n?.pending, icon: Clock3, tone: "amber" },
    { label: state("failed"), value: n?.failed, icon: CircleX, tone: "red" },
  ];
  return (
    <div className={s.root}>
      <Readiness />
      <div className={s.top}>
        <h2>{t("Whop payments", "پرداخت‌های Whop")}</h2>
        <div className={s.actions}>
          <Link href="/admin/payments/whop-sandbox">
            <FlaskConical />
            {t("Sandbox", "محیط تست")}
          </Link>
          <a
            href={
              invalid ||
              loading ||
              error ||
              !data?.total ||
              term.trim() !== filters.q
                ? undefined
                : path + "?" + query + "&csv=1"
            }
          >
            <ArrowDownToLine />
            {t("Export CSV", "خروجی CSV")}
          </a>
          <button className={s.primary} disabled={busy} onClick={reconcile}>
            <RefreshCw className={busy ? "animate-spin" : ""} />
            {busy ? t("Checking…", "بررسی…") : t("Reconcile", "تطبیق")}
          </button>
        </div>
      </div>
      {sync && (
        <p className={s.message} role="status">
          {sync}
          <button aria-label={t("Close", "بستن")} onClick={() => result("")}>
            <X size={16} />
          </button>
        </p>
      )}
      <div className={s.metrics} aria-busy={loading}>
        {summary.map(({ label, value, icon: Icon, tone }) => (
          <div key={tone} className={s.metric}>
            <div>
              {label}
              <Icon size={17} data-tone={tone} />
            </div>
            <strong dir="ltr">{error || invalid || !data ? "—" : value}</strong>
          </div>
        ))}
      </div>
      <section className={s.panel}>
        <div className={s.toolbar}>
          <label className={s.search}>
            <Search size={17} />
            <input
              type="search"
              maxLength={120}
              value={term}
              onChange={(e) => search(e.target.value)}
              placeholder={t("Name, email or ID", "نام، ایمیل یا شناسه")}
              aria-label={t("Search payments", "جستجوی پرداخت‌ها")}
            />
          </label>
          <select
            aria-label={t("Plan", "پلن")}
            value={filters.plan}
            onChange={(e) => update({ plan: e.target.value })}
          >
            <option value="">{t("All plans", "همه پلن‌ها")}</option>
            {data?.plans.map((p) => (
              <option key={p} value={p}>
                {planName(p)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Status", "وضعیت")}
            value={filters.status}
            onChange={(e) => update({ status: e.target.value })}
          >
            <option value="">{t("All statuses", "همه وضعیت‌ها")}</option>
            {Object.keys(states).map((k) => (
              <option key={k} value={k}>
                {state(k)}
              </option>
            ))}
          </select>
          <button
            aria-expanded={more}
            className={s.dates}
            onClick={() => show(!more)}
          >
            <SlidersHorizontal />
            {t("Dates", "تاریخ")}
            {dateCount > 0 ? " · " + dateCount : ""}
          </button>
        </div>
        {more && (
          <div className={s.filters}>
            <label>
              {t("Created from (UTC)", "از تاریخ ثبت (UTC)")}
              <input
                type="date"
                value={filters.from}
                onChange={(e) => update({ from: e.target.value })}
              />
            </label>
            <label>
              {t("Through (UTC)", "تا تاریخ (UTC)")}
              <input
                type="date"
                value={filters.to}
                onChange={(e) => update({ to: e.target.value })}
              />
            </label>
          </div>
        )}
        {active && (
          <div className={s.applied}>
            <span>
              {invalid
                ? t(
                    "End date must be on or after the start date.",
                    "بازه تاریخ نامعتبر است.",
                  )
                : t("Filtered results", "نتایج فیلترشده")}{" "}
              {[filters.from, filters.to].filter(Boolean).join(" – ")}
            </span>
            <button onClick={reset}>
              <X size={14} />
              {t("Clear filters", "پاک کردن فیلترها")}
            </button>
          </div>
        )}
        {!invalid &&
          (error ? (
            <div className={s.empty} role="alert">
              {t("Payments could not be loaded.", "خطا در دریافت پرداخت‌ها")}
              <button onClick={() => again((x) => x + 1)}>
                {t("Try again", "تلاش دوباره")}
              </button>
            </div>
          ) : !data ? (
            <div className={s.detail}>
              <LoadingState
                label={t("Loading payments", "بارگذاری پرداخت‌ها")}
              />
            </div>
          ) : (
            <div aria-busy={loading} className={s.list}>
              <div className={s.head}>
                {[
                  t("Customer", "مشتری"),
                  t("Plan / order", "پلن و سفارش"),
                  t("Amount", "مبلغ"),
                  t("Status", "وضعیت"),
                  t("Created", "تاریخ ثبت"),
                ].map((v) => (
                  <span key={v}>{v}</span>
                ))}
              </div>
              {data.rows.map((r) => (
                <Transaction key={r.order} r={r} />
              ))}
              {!data.total && (
                <div className={s.empty}>
                  <Inbox />
                  {active
                    ? t(
                        "No matching payments",
                        "پرداختی با این مشخصات پیدا نشد",
                      )
                    : t("No payments yet", "هنوز پرداختی ثبت نشده")}
                </div>
              )}
              {!!data.total && (
                <div className={s.footer}>
                  <span aria-live="polite">
                    {page * 20 + 1}–{page * 20 + data.rows.length}{" "}
                    {t("of", "از")} {data.total} {t("payments", "پرداخت")}
                  </span>
                  {data.total > 20 && (
                    <>
                      <button
                        aria-label={t("Previous page", "قبلی")}
                        disabled={!page || loading}
                        onClick={() => go(page - 1)}
                      >
                        <ArrowLeft />
                      </button>
                      <span>
                        {page + 1} / {Math.ceil(data.total / 20)}
                      </span>
                      <button
                        aria-label={t("Next page", "بعدی")}
                        disabled={loading || (page + 1) * 20 >= data.total}
                        onClick={() => go(page + 1)}
                      >
                        <ArrowRight />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
      </section>
      {data && !invalid && !error && (
        <>
          <Analytics data={data} />
          <details className={s.panel}>
            <summary>
              <Webhook size={17} />
              {t("Recent webhook deliveries", "آخرین رویدادها")} (
              {data.events.length})<ChevronDown size={16} />
            </summary>
            <section className={s.detail}>
              <Events items={data.events} />
            </section>
          </details>
          <details className={s.panel}>
            <summary>
              <History size={17} />
              {t("Legacy transactions", "تراکنش‌های قدیمی")} (
              {data.history.length})<ChevronDown size={16} />
            </summary>
            <section className={s.detail}>
              {data.history.map((r) => (
                <div className={s.line} key={r.id}>
                  <div>
                    <bdi>{r.email}</bdi>
                    <small>
                      {r.provider} · {r.id}
                    </small>
                  </div>
                  <strong>
                    {r.amount} {r.currency}
                  </strong>
                  <span>{r.status}</span>
                  <LocalTime value={r.date} />
                </div>
              ))}
            </section>
          </details>
        </>
      )}
    </div>
  );
}
