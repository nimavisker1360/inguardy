"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, CreditCard, LayoutDashboard, LogOut } from "lucide-react";
import { toast } from "sonner";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import { aiDailyResetLabel, aiPaidAllowancesLabel } from "@/lib/ai-daily-limit";
import { signOut } from "@/lib/auth-client";
import { useLanguage } from "@/lib/language-context";
import { cn } from "@/lib/utils";
import { CryptoBilling } from "./crypto-billing";

type Plan = {
  id: string;
  name: string;
  description?: string | null;
  priceUSDT: string;
  durationDays: number;
  isFree?: boolean;
  isTrial?: boolean;
};

type Payment = {
  id: string;
  planId?: string;
  amount: string;
  currency: string;
  network: string;
  walletAddress: string;
  automaticVerification?: boolean;
  expiresAt?: string | null;
  txid?: string | null;
  status: string;
  plan?: Plan | null;
  subscription?: unknown;
};

const networks = ["TRC20", "ERC20", "BEP20"] as const;

const localizedCopy = {
  en: {
    headerTitle: "Inguardy",
    headerSubtitle: "Subscription renewal",
    signOut: "Sign out",
    signingOut: "Signing out...",
    title: "Renew your subscription",
    accessPaused: "Your subscription is inactive. Your data is saved and will be available again after renewal.",
    subtitle:
      "Choose one paid plan, send USDT to the wallet address, then submit the transaction ID for admin confirmation.",
    benefitsTitle: "What your subscription unlocks",
    benefitsSubtitle: "Access is restored after admin confirmation.",
    benefits: [
      "Full dashboard access",
      "MT5 key generation and journal sync",
      "Trading accounts, trades, screenshots, and reports",
      "Playbooks, checklists, analytics, and daily journal tools",
      aiPaidAllowancesLabel("en"),
      "Advanced analytics",
    ],
    formTitle: "Payment form",
    formSubtitle: "One request is enough; admin will activate access after review.",
    plan: "Plan",
    network: "Network",
    loadingPlans: "Loading plans...",
    amount: "Amount:",
    duration: "Duration:",
    days: "days",
    createNew: "Create new payment request",
    create: "Create payment request",
    creating: "Creating payment...",
    sendPayment: "Send payment",
    sendPaymentText: "Send exactly {amount} {currency} on {network}, then paste the TXID below.",
    walletAddress: "Wallet address",
    txid: "Transaction ID",
    txidPlaceholder: "Paste TXID after payment",
    submitted: "Submitted for review",
    submitting: "Submitting...",
    submit: "Submit TXID",
    automaticSubtitle: "Choose a paid plan to get a unique USDT payment address.",
    automaticBenefits: "Access is restored after the network confirms your payment.",
    automaticForm: "Your subscription activates automatically after confirmation on TRON.",
    automaticSend: "Send exactly {amount} {currency} on {network} to this address.",
    automaticAddress: "Your payment address",
    automaticPending: "Awaiting confirmed payment",
    automaticNext: "After TRON confirms the transfer, your Pro subscription activates automatically. You can close this page after sending.",
    getPaymentAddress: "Get payment address",
    loadingPayment: "Loading payment…",
    changePaymentOptions: "Change plan or network",
    backToPayment: "Back to payment",
    copyAddress: "Copy payment address",
    copiedAddress: "Payment address copied.",
    copyFailed: "Couldn't copy the address. You can select and copy it manually.",
    paymentDeadline: "Pay before",
    automaticDeadlinePassed: "This address has expired. If you already paid before the deadline, your transfer is still being checked.",
    automaticExpired: "This request expired without a matching payment. If you sent USDT, contact support with your transaction ID.",
    confirmed: "Payment confirmed. Opening dashboard…",
  },
  fa: {
    headerTitle: "سیگنال مکس",
    headerSubtitle: "تمدید اشتراک",
    signOut: "خروج",
    signingOut: "در حال خروج...",
    title: "تمدید اشتراک",
    accessPaused: "اشتراک شما فعال نیست. اطلاعاتتان محفوظ است و پس از تمدید دوباره به آن‌ها دسترسی خواهید داشت.",
    subtitle:
      "یک پلن پولی انتخاب کنید، مبلغ USDT را به آدرس کیف پول ارسال کنید و سپس TXID را برای تایید ادمین ثبت کنید.",
    benefitsTitle: "با خرید اشتراک چه قابلیت‌هایی فعال می‌شود",
    benefitsSubtitle: "بعد از تایید ادمین، دسترسی شما دوباره فعال می‌شود.",
    benefits: [
      "دسترسی کامل به داشبورد",
      "ساخت کلید MT5 و همگام‌سازی ژورنال",
      "مدیریت اکانت‌های ترید، معاملات، اسکرین‌شات‌ها و گزارش‌ها",
      "پلی‌بوک‌ها، چک‌لیست‌ها، آنالیتیکس و ابزار ژورنال روزانه",
      aiPaidAllowancesLabel("fa"),
      "تحلیل پیشرفته",
    ],
    formTitle: "فرم پرداخت",
    formSubtitle: "یک درخواست کافی است؛ ادمین بعد از بررسی دسترسی را فعال می‌کند.",
    plan: "پلن",
    network: "شبکه",
    loadingPlans: "در حال بارگذاری پلن‌ها...",
    amount: "مبلغ:",
    duration: "مدت:",
    days: "روز",
    createNew: "ساخت درخواست پرداخت جدید",
    create: "ساخت درخواست پرداخت",
    creating: "در حال ساخت درخواست...",
    sendPayment: "ارسال پرداخت",
    sendPaymentText: "دقیقا {amount} {currency} روی شبکه {network} ارسال کنید و سپس TXID را پایین وارد کنید.",
    walletAddress: "آدرس کیف پول",
    txid: "شناسه تراکنش",
    txidPlaceholder: "TXID را بعد از پرداخت وارد کنید",
    submitted: "برای بررسی ارسال شد",
    submitting: "در حال ارسال...",
    submit: "ثبت TXID",
    automaticSubtitle: "یک پلن انتخاب کنید تا آدرس اختصاصی واریز USDT را دریافت کنید.",
    automaticBenefits: "بعد از تأیید پرداخت روی شبکه، دسترسی شما دوباره فعال می‌شود.",
    automaticForm: "اشتراک شما پس از تأیید پرداخت روی شبکهٔ ترون خودکار فعال می‌شود.",
    automaticSend: "دقیقاً {amount} {currency} روی شبکهٔ {network} به این آدرس واریز کنید.",
    automaticAddress: "آدرس اختصاصی پرداخت شما",
    automaticPending: "در انتظار تأیید پرداخت",
    automaticNext: "پس از تأیید واریز روی ترون، اشتراک Pro خودکار فعال می‌شود. بعد از واریز می‌توانید صفحه را ببندید.",
    getPaymentAddress: "دریافت آدرس پرداخت",
    loadingPayment: "در حال بارگذاری پرداخت…",
    changePaymentOptions: "تغییر پلن یا شبکه",
    backToPayment: "بازگشت به پرداخت",
    copyAddress: "کپی آدرس پرداخت",
    copiedAddress: "آدرس پرداخت کپی شد.",
    copyFailed: "آدرس کپی نشد. می‌توانید آن را دستی انتخاب و کپی کنید.",
    paymentDeadline: "مهلت واریز تا",
    automaticDeadlinePassed: "مهلت واریز تمام شده است. اگر پیش از پایان مهلت پرداخت کرده‌اید، تراکنش همچنان در حال بررسی است.",
    automaticExpired: "درخواست بدون دریافت پرداخت مطابق منقضی شد. اگر USDT فرستاده‌اید، شناسهٔ تراکنش را به پشتیبانی بدهید.",
    confirmed: "پرداخت تأیید شد. در حال باز کردن داشبورد…",
  },
} as const;

export function PremiumPaymentForm({
  nowPayments = false,
  initialBillingPeriod = "monthly",
  subscriptionRequired = false,
  automaticTrc20Available = false,
}: {
  initialBillingPeriod?: "monthly" | "yearly";
  nowPayments?: boolean;
  subscriptionRequired?: boolean;
  automaticTrc20Available?: boolean;
}) {
  const router = useRouter();
  const { language } = useLanguage();
  const text = localizedCopy[language];
  const backToDashboardLabel = language === "fa" ? "بازگشت به داشبورد" : "Back to dashboard";
  const [plans, setPlans] = useState<Plan[]>([]);
  const [directVisible, setDirectVisible] = useState(!nowPayments);
  const [planId, setPlanId] = useState("");
  const [network, setNetwork] = useState<(typeof networks)[number]>("TRC20");
  const [payment, setPayment] = useState<Payment | null>(null);
  const [editingPaymentOptions, setEditingPaymentOptions] = useState(false);
  const [txid, setTxid] = useState("");
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [creatingPayment, setCreatingPayment] = useState(false);
  const [restoringPayment, setRestoringPayment] = useState(true);
  const [submittingTxid, setSubmittingTxid] = useState(false);
  const [redirectingToDashboard, setRedirectingToDashboard] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState<number | null>(null);

  const automaticNetwork = automaticTrc20Available && network === "TRC20";
  const paymentDeadline = payment?.automaticVerification && payment.expiresAt ? new Date(payment.expiresAt) : null;
  const deadlinePassed = payment?.status === "EXPIRED" || (paymentDeadline !== null && now !== null && now >= paymentDeadline.getTime());
  const hasActiveAutomaticPayment = Boolean(payment?.automaticVerification && !deadlinePassed);
  const changingPaymentOptions = hasActiveAutomaticPayment && editingPaymentOptions;
  const showPaymentOptions = !restoringPayment && (!hasActiveAutomaticPayment || changingPaymentOptions);
  const samePaymentOptions = hasActiveAutomaticPayment && (payment?.planId ?? payment?.plan?.id) === planId && payment?.network === network;

  useEffect(() => {
    let mounted = true;

    fetch("/api/plans", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();

        if (!response.ok) {
          throw new Error(payload.message || "Failed to load plans.");
        }

        return payload;
      })
      .then((payload) => {
        if (!mounted) return;

        const paidPlans = (payload.plans || []).filter(
          (plan: Plan) => !plan.isFree && !plan.isTrial
        );

        setPlans(paidPlans);
        const requestedPlan = paidPlans.find((plan: Plan) => initialBillingPeriod === "yearly"
          ? plan.durationDays >= 360 && plan.durationDays <= 366
          : plan.durationDays >= 28 && plan.durationDays <= 31);
        setPlanId(requestedPlan?.id || paidPlans[0]?.id || "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load plans."))
      .finally(() => {
        if (mounted) setLoadingPlans(false);
      });

    return () => {
      mounted = false;
    };
  }, [initialBillingPeriod]);

  useEffect(() => {
    if (!directVisible) return;
    if (payment) {
      setRestoringPayment(false);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/payments/my?pendingAutomatic=${initialBillingPeriod}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || controller.signal.aborted) return;
        const { payments } = (await response.json()) as { payments?: Payment[] };
        if (!controller.signal.aborted && payments?.[0]) setPayment((current) => current ?? payments[0]);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setRestoringPayment(false);
      });
    return () => controller.abort();
  }, [directVisible, initialBillingPeriod, payment]);

  useEffect(() => {
    if (!directVisible || !payment || redirectingToDashboard) {
      return;
    }

    const currentPayment = payment;

    if (currentPayment.status === "CONFIRMED" || currentPayment.subscription) {
      setRedirectingToDashboard(true);
      router.replace("/dashboard");
      router.refresh();
      return;
    }

    if (!["PENDING", "UNDER_REVIEW", "WAITING_TXID"].includes(currentPayment.status)) {
      return;
    }

    let active = true;

    async function checkPaymentStatus() {
      try {
        setNow(Date.now());
        const response = await fetch(`/api/payments/${currentPayment.id}`, { cache: "no-store" });
        const payload = await response.json();

        if (!active || !response.ok) {
          return;
        }

        const updatedPayment = payload.payment as Payment | undefined;

        if (!updatedPayment) {
          return;
        }

        if (updatedPayment.status === "CONFIRMED" || updatedPayment.subscription) {
          setPayment(updatedPayment);
          setRedirectingToDashboard(true);
          toast.success(text.confirmed);
          router.replace("/dashboard");
          router.refresh();
          return;
        }

        if (
          updatedPayment.status !== currentPayment.status ||
          updatedPayment.txid !== currentPayment.txid
        ) {
          setPayment(updatedPayment);
        }
      } catch {
        // Keep polling; a transient network error should not block automatic access.
      }
    }

    const interval = window.setInterval(checkPaymentStatus, currentPayment.automaticVerification ? 5000 : 2000);
    void checkPaymentStatus();

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [directVisible, payment, redirectingToDashboard, router, text.confirmed]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === planId) || null,
    [planId, plans]
  );

  async function handleSignOut() {
    setSigningOut(true);

    try {
      const result = await signOut();
      if (result.error || !result.data?.success) throw new Error();
      window.location.replace("/");
    } catch {
      setSigningOut(false);
      toast.error("Failed to sign out.");
    }
  }

  async function createPayment() {
    if (!planId) {
      toast.error("Select a plan first.");
      return;
    }

    setError("");
    setCreatingPayment(true);

    try {
      const response = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, network }),
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.message || "Failed to create payment.");
      }

      setPayment(payload.payment);
      setEditingPaymentOptions(false);
      setTxid("");
      if (!payload.payment.automaticVerification) toast.success("Payment request created.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create payment.";
      setError(message);
      toast.error(message);
    } finally {
      setCreatingPayment(false);
    }
  }

  async function submitTxid() {
    if (!payment) return;

    if (!txid.trim()) {
      toast.error("Enter the transaction ID.");
      return;
    }

    setError("");
    setSubmittingTxid(true);

    try {
      const response = await fetch(`/api/payments/${payment.id}/submit-txid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txid }),
      });
      const payload = await response.json();

      if (!response.ok) {
        throw new Error(payload.message || "Failed to submit TXID.");
      }

      setPayment(payload.payment);
      toast.success("TXID submitted for admin review.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to submit TXID.";
      setError(message);
      toast.error(message);
    } finally {
      setSubmittingTxid(false);
    }
  }

  async function copyPaymentAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(text.copiedAddress);
    } catch {
      toast.error(text.copyFailed);
    }
  }

  function editPaymentOptions() {
    setPlanId(payment?.planId ?? payment?.plan?.id ?? planId);
    setNetwork("TRC20");
    setError("");
    setEditingPaymentOptions(true);
  }

  return (
    <div className="min-h-screen bg-white text-slate-950 dark:bg-black dark:text-white">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-black">
        <div className="mx-auto flex min-h-16 flex-wrap gap-2 py-2 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <div>
            <p className="text-sm font-semibold text-slate-950 dark:text-white">{text.headerTitle}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{text.headerSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              asChild
              type="button"
              variant="outline"
              className="border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100 hover:text-blue-800 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:bg-blue-500/20 dark:hover:text-blue-100"
            >
              <Link href="/dashboard" className="gap-2">
                <LayoutDashboard className="h-4 w-4" />
                <span>{backToDashboardLabel}</span>
              </Link>
            </Button>
            <LanguageSwitcher />
            <Button
              type="button"
              variant="outline"
              onClick={handleSignOut}
              disabled={signingOut}
              className="border-red-200 bg-white text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:border-red-500/40 dark:bg-black dark:text-red-300 dark:hover:bg-red-500/10 dark:hover:text-red-200"
            >
              <LogOut className="mr-2 h-4 w-4" />
              {signingOut ? text.signingOut : text.signOut}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-normal text-slate-950 dark:text-white">
            {text.title}
          </h1>
          {subscriptionRequired && (
            <p className="mt-3 max-w-2xl rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              {text.accessPaused}
            </p>
          )}
          {showPaymentOptions && directVisible && (
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">
              {automaticNetwork ? text.automaticSubtitle : text.subtitle}
            </p>
          )}
        </div>

        <CryptoBilling enabled={nowPayments} onDirectChange={setDirectVisible} plans={plans} selected={planId} select={setPlanId}>
        <section aria-busy={restoringPayment} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#050505] sm:p-6">
          {restoringPayment && <p className="text-sm text-slate-600 dark:text-slate-400" role="status">{text.loadingPayment}</p>}
          {showPaymentOptions && <>
            {!changingPaymentOptions && <div className="mb-5 rounded-lg border border-blue-100 bg-blue-50 p-4 dark:border-blue-500/25 dark:bg-blue-500/10">
              <div className="mb-3">
                <h2 className="text-sm font-semibold text-slate-950 dark:text-white">{text.benefitsTitle}</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{automaticNetwork ? text.automaticBenefits : text.benefitsSubtitle}</p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{aiDailyResetLabel[language]}</p>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {text.benefits.map((benefit) => (
                  <div key={benefit} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-blue-300" />
                    <span>{benefit}</span>
                  </div>
                ))}
              </div>
            </div>}

            <div className="mb-5 flex items-center gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">{text.formTitle}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">{automaticNetwork ? text.automaticForm : text.formSubtitle}</p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">{text.plan}</span>
                <select
                  value={planId}
                  onChange={(event) => setPlanId(event.target.value)}
                  disabled={loadingPlans || creatingPayment}
                  className="h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-black dark:text-white dark:focus:ring-blue-500/20"
                >
                  {loadingPlans ? (
                    <option>{text.loadingPlans}</option>
                  ) : !plans.length ? (
                    <option>No paid plans are available.</option>
                  ) : (
                    plans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} - {plan.priceUSDT} USDT - {plan.durationDays} days
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">{text.network}</span>
                <select
                  value={network}
                  onChange={(event) => setNetwork(event.target.value as (typeof networks)[number])}
                  disabled={creatingPayment}
                  className="h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-black dark:text-white dark:focus:ring-blue-500/20"
                >
                  {networks.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {selectedPlan && (
              <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-black dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <span>
                    <strong className="text-slate-950 dark:text-white">{text.amount}</strong> {selectedPlan.priceUSDT} USDT
                  </span>
                  <span>
                    <strong className="text-slate-950 dark:text-white">{text.duration}</strong> {selectedPlan.durationDays} {text.days}
                  </span>
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {changingPaymentOptions && (
                <Button type="button" variant="outline" disabled={creatingPayment} onClick={() => { setEditingPaymentOptions(false); setError(""); }}>
                  {text.backToPayment}
                </Button>
              )}
              <Button
                type="button"
                onClick={createPayment}
                disabled={creatingPayment || loadingPlans || restoringPayment || redirectingToDashboard || !plans.length || samePaymentOptions}
                className={cn("bg-blue-600 text-white hover:bg-blue-700", !changingPaymentOptions && "w-full")}
              >
                {creatingPayment ? text.creating : automaticNetwork ? text.getPaymentAddress : payment && !payment.automaticVerification ? text.createNew : text.create}
              </Button>
            </div>
          </>}

          {payment && !changingPaymentOptions && (
            <div className={cn("space-y-4 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-500/25 dark:bg-blue-500/10 sm:p-5", showPaymentOptions && "mt-6")}>
              <div className="flex items-start gap-3">
                <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-300" />
                <div>
                  <h2 className="text-base font-semibold text-slate-950 dark:text-white">{payment.automaticVerification ? text.automaticAddress : text.sendPayment}</h2>
                  {!deadlinePassed && <p className="text-sm text-slate-600 dark:text-slate-400">
                    {(payment.automaticVerification ? text.automaticSend : text.sendPaymentText)
                      .replace("{amount}", payment.amount)
                      .replace("{currency}", payment.currency)
                      .replace("{network}", payment.network)}
                  </p>}
                </div>
              </div>

              {!deadlinePassed && <div>
                <label htmlFor="renewal-wallet-address" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">{text.walletAddress}</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="renewal-wallet-address"
                    readOnly
                    dir="ltr"
                    value={payment.walletAddress}
                    className="h-11 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-950 dark:border-slate-700 dark:bg-black dark:text-white"
                  />
                  <Button
                    type="button"
                    variant={payment.automaticVerification ? "default" : "outline"}
                    onClick={() => copyPaymentAddress(payment.walletAddress)}
                    className={cn("h-11 shrink-0 gap-2", payment.automaticVerification ? "bg-blue-600 text-white hover:bg-blue-700" : "border-slate-300 bg-white dark:border-slate-700 dark:bg-black dark:text-white dark:hover:bg-slate-900")}
                  >
                    <Copy className="h-4 w-4" />
                    {text.copyAddress}
                  </Button>
                </div>
              </div>}

              {payment.automaticVerification ? (
                <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300" role="status">
                  {paymentDeadline && !deadlinePassed && (
                    <p>{text.paymentDeadline} <time dateTime={payment.expiresAt ?? undefined}>{paymentDeadline.toLocaleString(language === "fa" ? "fa-IR" : "en-US")}</time></p>
                  )}
                  <p className="font-medium text-slate-950 dark:text-white">{redirectingToDashboard ? text.confirmed : payment.status === "EXPIRED" ? text.automaticExpired : deadlinePassed ? text.automaticDeadlinePassed : text.automaticPending}</p>
                  {!deadlinePassed && !redirectingToDashboard && <p>{text.automaticNext}</p>}
                </div>
              ) : <>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">{text.txid}</span>
                <input
                  value={txid}
                  onChange={(event) => setTxid(event.target.value)}
                  placeholder={text.txidPlaceholder}
                  className="h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-black dark:text-white dark:placeholder:text-slate-500 dark:focus:ring-blue-500/20"
                />
              </label>

              <Button
                type="button"
                onClick={submitTxid}
                disabled={
                  submittingTxid ||
                  redirectingToDashboard ||
                  payment.status === "UNDER_REVIEW"
                }
                className={cn(
                  "w-full",
                  payment.status === "UNDER_REVIEW" || redirectingToDashboard
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-950 text-white hover:bg-slate-800"
                )}
              >
                {redirectingToDashboard
                  ? text.confirmed
                  : payment.status === "UNDER_REVIEW"
                  ? text.submitted
                  : submittingTxid
                    ? text.submitting
                    : text.submit}
              </Button>
              </>}
            </div>
          )}

          {hasActiveAutomaticPayment && !changingPaymentOptions && !redirectingToDashboard && (
            <Button type="button" variant="ghost" className="mt-3" onClick={editPaymentOptions}>
              {text.changePaymentOptions}
            </Button>
          )}

          {error && (
            <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
              {error}
            </p>
          )}
        </section>
        </CryptoBilling>
      </main>
    </div>
  );
}
