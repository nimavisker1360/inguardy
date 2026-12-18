import { ReceiptDetails } from "@/components/subscription/ReceiptDetails";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Fingerprint,
  NotebookPen,
  WalletCards,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { LocalTime } from "@/components/LocalTime";
import { formatAmount } from "@/lib/premium";
import { enabled } from "@/server/dna/model";
import {
  gettingStarted,
  type Receipt,
} from "@/server/payments/dashboard-receipt";

export async function PaymentWelcome({
  userId,
  receipt: r,
  expanded = false,
  preview = false,
}: {
  userId: string;
  receipt: Receipt;
  expanded?: boolean;
  preview?: boolean;
}) {
  const progress = await gettingStarted(userId);
  const access = preview ? r.test && !!r.remaining : progress.access;
  const plan = r.tier === "COACH" ? "Inguardy Coach" : "Inguardy Full Path";
  const steps = [
    ...(enabled()
      ? [
          {
            icon: Fingerprint,
            label: progress.assessment
              ? "View your Trader DNA"
              : "Take the 15-question assessment",
            done: progress.assessment,
            href: "/assessment",
          },
        ]
      : []),
    {
      icon: BookOpen,
      label: progress.lesson
        ? "Continue your learning path"
        : r.tier === "COACH"
          ? "Start Trading Foundations"
          : "Start your learning path",
      done: progress.lesson,
      href: access ? "/dashboard/academy" : null,
    },
    {
      icon: WalletCards,
      label: progress.account
        ? "Manage your trading accounts"
        : "Add an account or connect MT5",
      done: progress.account,
      href: access
        ? progress.account
          ? "/dashboard/accounts"
          : "/dashboard/accounts/new"
        : null,
    },
    {
      icon: NotebookPen,
      label: progress.trade ? "Review your journal" : "Log your first trade",
      done: progress.trade,
      href: access && progress.account ? "/journal" : null,
    },
  ];
  const done = steps.filter((s) => s.done).length;
  const title = r.test
    ? r.paymentStatus === "refunded"
      ? "Refunded"
      : r.paymentStatus === "disputed"
        ? "Payment disputed"
        : r.refund
          ? "Partially refunded"
          : "Payment Successful"
    : r.refund
      ? "Partially refunded"
      : "Payment Successful";
  const now = Date.now();
  const term =
    r.accessStatus ??
    (!r.active
      ? "Revoked"
      : +r.end <= now
        ? "Expired"
        : +r.start > now
          ? "Scheduled"
          : "Active");
  return (
    <details
      data-testid="payment-welcome"
      open={expanded || (done < steps.length && now - +r.date < 7 * 86400000)}
      className="group mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:p-6 [&::-webkit-details-marker]:hidden">
        <span
          className={
            "grid size-11 shrink-0 place-items-center rounded-full " +
            (r.test
              ? "bg-amber-100 text-amber-800"
              : "bg-emerald-100 text-emerald-700")
          }
        >
          <ShieldCheck size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold sm:text-xl">{title}</h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            {plan} · {r.days} days · {formatAmount(r.amount, "USD")} USD
          </p>
        </div>
        <span className="hidden text-sm font-semibold text-blue-600 dark:text-blue-400 sm:block">
          Receipt &amp; setup
        </span>
        <ChevronDown
          size={18}
          className="shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      {r.test && (
        <p className="bg-amber-100 px-5 py-2 text-sm font-semibold text-amber-950">
          Sandbox · No real charge. Dates and amounts are simulated.
        </p>
      )}
      <div className="grid gap-6 border-t border-slate-200 p-4 dark:border-slate-700 sm:p-6 lg:grid-cols-2">
        <section className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-semibold">Payment details</h3>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-200">
              {term}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800 [&_dt]:mb-1 [&_dt]:text-xs [&_dt]:text-slate-500 dark:[&_dt]:text-slate-400">
            <div>
              <dt>Actual payment date</dt>
              <dd>
                {r.details.actual ? (
                  <LocalTime value={r.details.actual} />
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Payment method</dt>
              <dd className="break-words capitalize">
                {r.test
                  ? r.method
                  : "Whop" + (r.method !== "Whop" ? " · " + r.method : "")}
              </dd>
            </div>
            <div>
              <dt>Access start date</dt>
              <dd>
                <LocalTime value={r.start} />
              </dd>
            </div>
            <div>
              <dt>Purchased period ends</dt>
              <dd>
                <LocalTime value={r.end} />
              </dd>
            </div>
            {r.paymentStatus && (
              <>
                <div>
                  <dt>Payment status</dt>
                  <dd className="capitalize">
                    {r.paymentStatus === "partial"
                      ? "Partially refunded"
                      : r.paymentStatus}
                  </dd>
                </div>
                <div>
                  <dt>Access status</dt>
                  <dd data-testid="receipt-access">{term}</dd>
                </div>
                <div>
                  <dt>Payment amount</dt>
                  <dd>{formatAmount(r.amount, "USD")} USD</dd>
                </div>
                {r.tax != null && (
                  <div>
                    <dt>Tax amount</dt>
                    <dd>{formatAmount(r.tax, "USD")} USD</dd>
                  </div>
                )}
                <div>
                  <dt>Total remaining access</dt>
                  <dd data-testid="receipt-days">{r.remaining} days</dd>
                </div>
                <div>
                  <dt>Expires on · Total access</dt>
                  <dd>{r.totalEnd ? <LocalTime value={r.totalEnd} /> : "—"}</dd>
                </div>
              </>
            )}
            {r.refund > 0 && (
              <div className="col-span-2">
                <dt>Refunded</dt>
                <dd>{formatAmount(r.refund, "USD")}</dd>
              </div>
            )}
            <div className="col-span-2 min-w-0">
              <dt>Payment ID</dt>
              <dd className="select-all break-all font-mono text-xs">
                {r.reference}
              </dd>
            </div>
          </dl>
          <ReceiptDetails data={r.details} open={expanded} />
          <nav className="mt-3 flex flex-wrap gap-4 text-sm font-semibold text-blue-600 dark:text-blue-400">
            <Link href="/dashboard">Go to Dashboard</Link>
            {access && <Link href="/dashboard/academy">Start Learning</Link>}
          </nav>
          <Link
            href="/premium"
            className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-blue-600 dark:text-blue-400"
          >
            View billing history <ArrowRight size={14} />
          </Link>
        </section>
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold">
              {done === steps.length ? "Your next steps" : "Get started"}
            </h3>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-300">
              {done} of {steps.length} complete
            </span>
          </div>
          <div className="mb-3 h-1.5 rounded-full bg-slate-100 dark:bg-slate-700">
            <div
              className="h-full rounded-full bg-blue-600"
              style={{ width: (100 * done) / steps.length + "%" }}
            />
          </div>
          <ol className="space-y-2">
            {steps.map(({ icon: Icon, label, done, href }) => {
              const content = (
                <>
                  <Icon className="shrink-0" size={17} />
                  <span className="flex-1">{label}</span>
                  {done ? (
                    <CheckCircle2
                      aria-label="Complete"
                      className="shrink-0 text-emerald-600"
                      size={17}
                    />
                  ) : href ? (
                    <ArrowRight className="shrink-0" size={16} />
                  ) : (
                    <LockKeyhole aria-label="Locked" size={16} />
                  )}
                </>
              );
              const row =
                "flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium dark:border-slate-700 ";
              return (
                <li key={label}>
                  {href ? (
                    <Link
                      href={href}
                      prefetch={false}
                      className={
                        row +
                        "hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-300"
                      }
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className={row + "text-slate-500 dark:text-slate-400"}>
                      {content}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {(!access || !progress.account) && (
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
              {access
                ? "Add a trading account to start your journal."
                : "Locked steps require an active subscription."}
            </p>
          )}
        </section>
      </div>
    </details>
  );
}
