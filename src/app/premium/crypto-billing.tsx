"use client";
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Copy, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import type { history, safe } from "@/server/payments/nowpayments/http";

type Wire<T> = T extends Date
  ? string
  : T extends object
    ? { [K in keyof T]: Wire<T[K]> }
    : T;
type Invoice = Wire<ReturnType<typeof safe>>;
type History = Wire<Awaited<ReturnType<typeof history>>>;
type Plan = {
  id: string;
  name: string;
  durationDays: number;
  priceUSDT: string;
};
const root = "/api/payments/nowpayments/";
const card =
  "rounded-xl border border-slate-200 p-4 dark:border-slate-800 sm:p-6 space-y-4 min-w-0";
const final = ["expired", "failed", "review", "finished", "refunded"];
export const labels: Record<string, [string, string]> = {
  waiting: ["Awaiting payment", "در انتظار واریز"],
  confirming: ["Confirming on TRON", "در انتظار تأیید شبکه"],
  confirmed: ["Confirmed · Processing", "تأیید شد، در حال پردازش"],
  sending: ["Settling payment", "در حال تسویه"],
  partially_paid: [
    "Insufficient amount. Contact support.",
    "مبلغ کافی نیست. با پشتیبانی تماس بگیرید.",
  ],
  finished: ["Payment receipt", "رسید پرداخت"],
  failed: ["Payment failed", "پرداخت ناموفق"],
  expired: ["Payment expired", "مهلت پرداخت تمام شد"],
  refunded: ["Refunded · Under review", "بازگشت وجه، در حال بررسی"],
  review: [
    "Under review · Contact support",
    "در حال بررسی، با پشتیبانی تماس بگیرید",
  ],
  uncertain: [
    "Checking with provider. Do not pay again.",
    "در حال استعلام از درگاه. دوباره پرداخت نکنید.",
  ],
  checking: [
    "Time elapsed · Checking payment",
    "پایان مهلت، در حال بررسی واریز",
  ],
  creating: ["Preparing payment…", "در حال آماده‌سازی پرداخت…"],
  processing: ["Verifying payment", "در حال بررسی پرداخت"],
  ACTIVE: ["Active", "فعال"],
  TRIAL: ["Trial", "آزمایشی"],
  MANUAL: ["Active", "فعال"],
  CONFIRMED: ["Paid", "پرداخت شده"],
  PENDING: ["Pending", "در انتظار"],
  UNDER_REVIEW: ["Under review", "در حال بررسی"],
  REJECTED: ["Rejected", "رد شده"],
  WAITING_TXID: ["Awaiting transaction ID", "منتظر شناسه تراکنش"],
  EXPIRED: ["Expired", "منقضی"],
};
async function request(path: string, body?: unknown) {
  const r = await fetch(root + path, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}
export function CryptoBilling({
  enabled,
  onDirectChange,
  plans,
  selected,
  select,
  children,
}: {
  enabled: boolean;
  onDirectChange?: (visible: boolean) => void;
  plans: Plan[];
  selected: string;
  select: (id: string) => void;
  children: ReactNode;
}) {
  const { language } = useLanguage(),
    fa = language === "fa",
    t = (en: string, faText: string) => (fa ? faText : en);
  const label = (s: string) => labels[s]?.[fa ? 1 : 0] ?? s;
  const router = useRouter();
  const [mode, setMode] = useState<"direct" | "crypto" | "history">(
    enabled ? "crypto" : "direct",
  );
  useEffect(() => {
    onDirectChange?.(mode === "direct");
  }, [mode, onDirectChange]);
  const [page, setPage] = useState(0),
    [list, setList] = useState<History>();
  const [bill, setBill] = useState<Invoice>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [clock, setClock] = useState(Date.now),
    offset = useRef(0),
    key = useRef(""),
    version = useRef(0);
  const plan = plans.find((p) => p.id === selected);
  const date = (s: string) =>
    new Date(s).toLocaleString(fa ? "fa-IR" : "en-US");
  const until = bill?.expiresAt ? Date.parse(bill.expiresAt) : null;
  const left = until ? Math.max(0, Math.ceil((until - clock) / 1000)) : null;
  const status =
    bill?.status === "waiting" && left === 0 ? "checking" : bill?.status;
  const receive = useCallback((data: Invoice) => {
    offset.current = Date.parse(data.serverTime) - Date.now();
    setClock(Date.now() + offset.current);
    setBill(data);
    setError("");
  }, []);
  const check = useCallback(
    async (order: string, id: string) => {
      const turn = ++version.current;
      try {
        const data = await request(
          "status/" +
            encodeURIComponent(order) +
            "?attempt=" +
            encodeURIComponent(id),
        );
        if (turn === version.current) receive(data);
      } catch {
        if (turn === version.current) setError("check");
      }
    },
    [receive],
  );
  function open(a: Invoice) {
    setMode("crypto");
    window.history.replaceState(
      null,
      "",
      "/premium?order=" + a.orderId + "&attempt=" + a.id,
    );
    receive(a);
  }
  function change(next: typeof mode) {
    version.current++;
    setMode(next);
    setBill(undefined);
    setError("");
    key.current = "";
    window.history.replaceState(null, "", "/premium");
  }
  useEffect(() => {
    const query = new URLSearchParams(window.location.search),
      order = query.get("order"),
      id = query.get("attempt");
    if (order && id) {
      setMode("crypto");
      void check(order, id);
    }
  }, [check]);
  useEffect(() => {
    let active = true;
    request("history?page=" + page)
      .then((x) => {
        if (active) setList(x);
      })
      .catch(() => {
        if (active && mode === "history") setError("check");
      });
    return () => {
      active = false;
    };
  }, [page, mode, bill?.activatedAt]);
  const id = bill?.id,
    order = bill?.orderId,
    complete = !!bill?.activatedAt;
  useEffect(() => {
    if (complete) router.refresh();
  }, [complete, router]);
  useEffect(() => {
    if (!id || !order || !status || final.includes(status)) return;
    let active = true,
      delay = 5000,
      handle: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!document.hidden) await check(order!, id!);
      delay = Math.min(45000, Math.ceil(delay * 1.5));
      if (active) handle = setTimeout(poll, delay);
    }
    handle = setTimeout(poll, delay);
    return () => {
      active = false;
      clearTimeout(handle);
    };
  }, [id, order, status, check]);
  useEffect(() => {
    if (!until || status !== "waiting") return;
    const timer = setInterval(
      () => setClock(Date.now() + offset.current),
      1000,
    );
    return () => clearInterval(timer);
  }, [until, status]);
  async function start(p: Plan) {
    if (busy) return;
    setBusy(true);
    setError("");
    key.current ||= crypto.randomUUID();
    try {
      const data = await request("create", {
        planId: p.id,
        billingPeriod: p.durationDays,
        idempotencyKey: key.current,
      });
      key.current = "";
      version.current++;
      open(data);
    } catch (e) {
      if (
        e instanceof Error &&
        [
          "minimum",
          "unsupported",
          "provider_error",
          "unavailable",
          "rate_limit",
        ].includes(e.message)
      )
        key.current = "";
      setError(e instanceof Error ? e.message : "check");
    } finally {
      setBusy(false);
    }
  }
  function copy(s: string, name: string) {
    return (
      <button
        type="button"
        onClick={() =>
          navigator.clipboard
            .writeText(s)
            .then(() => toast.success(t("Copied", "کپی شد")))
            .catch(() =>
              toast.error(
                t("Select and copy manually", "متن را انتخاب و کپی کنید"),
              ),
            )
        }
        className="inline-flex items-center gap-2 py-2 text-sm text-blue-600 dark:text-blue-300"
      >
        <Copy size={15} />
        {name}
      </button>
    );
  }
  const current = list?.current;
  return (
    <div
      dir={fa ? "rtl" : "ltr"}
      className="space-y-5 text-sm [overflow-wrap:anywhere]"
    >
      <nav className="flex flex-wrap gap-2">
        {(["direct", "crypto", "history"] as const).map((m) =>
          m === "crypto" && !enabled && !bill ? null : (
            <Button
              key={m}
              disabled={busy || mode === m}
              aria-pressed={mode === m}
              variant={mode === m ? "default" : "outline"}
              onClick={() => change(m)}
            >
              {m === "direct"
                ? t("Direct transfer", "انتقال مستقیم")
                : m === "crypto"
                  ? t("Pay with Crypto", "پرداخت رمزارزی")
                  : t("Subscription & receipts", "اشتراک و رسیدها")}
            </Button>
          ),
        )}
      </nav>
      {error && (
        <p role="alert" className="text-red-600 dark:text-red-400">
          {error === "minimum"
            ? t("Below the provider minimum.", "مبلغ کمتر از حداقل درگاه است.")
            : t(
                "Unable to complete this request. Check your payment history or contact support.",
                "درخواست انجام نشد. سوابق پرداخت را بررسی کنید یا با پشتیبانی تماس بگیرید.",
              )}
        </p>
      )}
      {mode === "direct" && children}
      {mode === "history" && (
        <section className={card}>
          <h2 className="font-semibold text-lg">
            {current
              ? current.name + " · " + label(current.status)
              : list
                ? t("No active subscription", "اشتراک فعال ندارید")
                : t("Loading…", "در حال بارگذاری…")}
          </h2>
          {current && (
            <p>
              {date(current.start)} — {date(current.end)} ·{" "}
              {Math.max(
                0,
                Math.ceil((Date.parse(current.end) - Date.now()) / 86400000),
              )}{" "}
              {t("days left", "روز باقی مانده")}
            </p>
          )}
          {list && !(list.items.length + list.direct.length) && (
            <p>{t("No payments yet", "هنوز پرداختی ثبت نشده است")}</p>
          )}
          {list?.items.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                open(x);
                void check(x.orderId, x.id);
              }}
              className="block w-full border-t pt-4 text-start hover:text-blue-500"
            >
              <b>
                {x.name} · {x.total} USD · {label(x.status)}
              </b>
              <br />
              {date(x.createdAt)} · NOWPayments · {x.orderId} ↗
            </button>
          ))}
          {list?.direct.map((x) => (
            <div key={x.id} className="border-t pt-4">
              <b>
                {x.name} · {x.total} {x.currency} · {x.network} ·{" "}
                {label(x.status)}
              </b>
              <br />
              {date(x.createdAt)} · {x.id}
              <br />
              {x.txHash} {x.until && date(x.until)}
            </div>
          ))}
          <div className="flex gap-3">
            {page > 0 && (
              <Button onClick={() => setPage(page - 1)}>
                {t("Previous", "قبلی")}
              </Button>
            )}
            {list?.more && (
              <Button onClick={() => setPage(page + 1)}>
                {t("More", "بیشتر")}
              </Button>
            )}
          </div>
        </section>
      )}
      {mode === "crypto" && (
        <section className={card}>
          <div className="flex flex-wrap justify-between items-center gap-2">
            <strong className="text-lg">Inguardy · NOWPayments</strong>
            <span
              dir="ltr"
              className="inline-flex items-center gap-2 font-medium"
            >
              <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden>
                <circle cx="16" cy="16" r="16" fill="#169e80" />
                <path d="M8 7h16v4h-6v14h-4V11H8Z" fill="white" />
                <ellipse
                  cx="16"
                  cy="16"
                  rx="11"
                  ry="2"
                  fill="none"
                  stroke="white"
                />
              </svg>
              USDT · TRON (TRC20)
            </span>
          </div>
          {!bill && enabled && (
            <>
              <label className="block">
                {t("Plan and billing period", "پلن و دورهٔ اشتراک")}
                <select
                  disabled={busy}
                  value={selected}
                  onChange={(e) => {
                    key.current = "";
                    select(e.target.value);
                  }}
                  className="block w-full mt-2 border rounded-lg bg-background p-3"
                >
                  {plans.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name} · {p.durationDays} {t("days", "روز")} ·{" "}
                      {p.priceUSDT} USD
                    </option>
                  ))}
                </select>
              </label>
              <Button
                className="w-full bg-blue-600 text-white hover:bg-blue-700"
                disabled={!plan || busy}
                onClick={() => plan && start(plan)}
              >
                {busy
                  ? label("creating")
                  : t("Create USDT TRC20 payment", "ایجاد پرداخت USDT TRC20")}
              </Button>
            </>
          )}
          {bill && status && (
            <>
              <p>
                {bill.name} · {bill.days} {t("days", "روز")} · {bill.original}{" "}
                USD {bill.discount !== "0.00" && " − " + bill.discount + " USD"}{" "}
                ·{" "}
                <b>
                  {t("Total", "جمع")} {bill.total} USD
                </b>
              </p>
              <div
                role="status"
                className="flex gap-2 items-center rounded-lg bg-blue-50 dark:bg-blue-950 p-3 font-medium"
              >
                {bill.activatedAt && <CheckCircle2 size={20} />}
                {label(status)}
              </div>
              {bill.address && bill.expected && status === "waiting" && (
                <>
                  <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr]">
                    <QRCodeSVG
                      title={t("TRON deposit address", "نشانی واریز ترون")}
                      value={bill.address}
                      size={168}
                      marginSize={4}
                      className="mx-auto rounded-lg"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-2xl" dir="ltr">
                        {bill.expected} USDT
                      </p>
                      {copy(bill.expected, t("Copy amount", "کپی مبلغ"))}
                      <p className="font-mono select-all" dir="ltr">
                        {bill.address}
                      </p>
                      {copy(bill.address, t("Copy address", "کپی آدرس"))}
                      {left !== null && (
                        <p className="tabular-nums">
                          {t("Time remaining", "مهلت باقی‌مانده")}{" "}
                          <b dir="ltr">
                            {Math.floor(left / 60)}:
                            {String(left % 60).padStart(2, "0")}
                          </b>
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="rounded-lg bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 p-3">
                    {t(
                      "Send only USDT on the TRON (TRC20) network. Sending funds through another network may result in permanent loss.",
                      "فقط USDT روی شبکهٔ ترون (TRC20) بفرستید. انتقال از شبکهٔ دیگر ممکن است باعث از دست رفتن همیشگی دارایی شود.",
                    )}
                  </p>
                  <p>
                    {t(
                      "Send the exact amount shown above. Your subscription will activate automatically after payment verification.",
                      "دقیقاً مبلغ بالا را ارسال کنید. پس از تأیید پرداخت، اشتراک به‌صورت خودکار فعال می‌شود.",
                    )}
                  </p>
                </>
              )}
              <div className="space-y-1 text-slate-600 dark:text-slate-300">
                <p>
                  {t("Order", "سفارش")} · {bill.orderId} ·{" "}
                  {date(bill.createdAt)}
                </p>
                {bill.expected && status !== "waiting" && (
                  <p>
                    {t("Expected", "مبلغ درخواستی")} · {bill.expected} USDT
                  </p>
                )}
                {bill.paid && (
                  <p>
                    {t("Paid", "پرداخت شده")} · {bill.paid} USDT
                  </p>
                )}
                {bill.txHash && <p dir="ltr">{bill.txHash}</p>}
                {bill.until && (
                  <p>
                    {t("Subscription ends", "پایان اشتراک")} ·{" "}
                    {date(bill.until)}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {bill.activatedAt ? (
                  <Button asChild>
                    <Link href="/dashboard">{t("Dashboard", "داشبورد")}</Link>
                  </Button>
                ) : (
                  <Button onClick={() => check(bill.orderId, bill.id)}>
                    {t("Check payment status", "بررسی وضعیت پرداخت")}
                  </Button>
                )}
                {enabled && ["failed", "expired"].includes(status) && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      select(bill.planId);
                      change("crypto");
                    }}
                  >
                    {t("New payment", "پرداخت جدید")}
                  </Button>
                )}
                <Button variant="outline" onClick={() => change("history")}>
                  {t("Return to history", "بازگشت به سوابق")}
                </Button>
              </div>
            </>
          )}
          <Link
            className="inline-block text-blue-600 dark:text-blue-300 underline"
            href="/contact"
          >
            {t("Contact support", "تماس با پشتیبانی")}
          </Link>
        </section>
      )}
    </div>
  );
}
