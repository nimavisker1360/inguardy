import { SandboxBadge } from "@/components/subscription/SandboxBadge";
import { requestedTerm } from "@/lib/billing";
import { PremiumHeader } from "@/components/subscription/PremiumHeader";
import { Billing } from "@/components/subscription/Billing";
import { enabled as dnaEnabled } from "@/server/dna/model";
import { whopEnabled } from "@/lib/billing";
import { redirect } from "next/navigation";
import { PremiumPaymentForm } from "./premium-payment-form";
import { getActiveSubscription } from "@/lib/active-subscription";
import { receiptFor, returnReference } from "@/server/payments/dashboard-receipt";
import { CheckoutReturn } from "./CheckoutReturn";
import { getSession, isAdminPanelOnlyUser, isAdminUser } from "@/lib/server-auth";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import PersonalSandbox from "./PersonalSandbox";
import { configuration } from "@/server/payments/nowpayments/config";

export default async function PremiumPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; payment_id?: string; receipt_id?: string; launch?: string; returned?: string; days?: string; plan?: string; billing?: string; reason?: string }>;
}) {
  const params = await searchParams;
  const { billing, reason, days, plan } = params;
  const ref = returnReference(params);
  const { tier: selected, days: term } = requestedTerm(plan, days);
  const initialBillingPeriod = billing === "yearly" ? "yearly" : "monthly";
  const session = await getSession();

  if (!session) {
    if (ref) redirect("/login?redirect=" + encodeURIComponent("/premium?" + ref.query));
    redirect(
      `/login?redirect=${encodeURIComponent(whopEnabled() ? "/premium" + (term ? "?days=" + term : "") + (selected ? "&plan="+plan : "") : `/premium?billing=${initialBillingPeriod}`)}`,
    );
  }

  if (ref) {
    const test = !!personalSandbox(session.user.id) && !ref.key.startsWith("live.");
    const result = await receiptFor(session.user.id, ref.key).catch(() => "pending" as const);
    if (typeof result === "string") return <CheckoutReturn test={test} status={result} />;
    const full = !isAdminPanelOnlyUser(session.user) &&
      (isAdminUser(session.user) || await getActiveSubscription(session.user.id));
    redirect((full || (result.test && result.remaining) ? "/dashboard/home" : "/premium/dashboard") + "?receipt=" + encodeURIComponent(result.key));
  }

  const sandbox = personalSandbox(session.user.id);
  const billingEnabled = whopEnabled();
  return (
    <>
      {(sandbox || billingEnabled) && <PremiumHeader />}
      <SandboxBadge/>
      {sandbox ? (
        <PersonalSandbox assessment={dnaEnabled()} selectedTier={selected} initialDays={term ?? 180} />
      ) : billingEnabled ? (
        <Billing assessment={dnaEnabled()} account selectedTier={selected} initialDays={term ?? 180} />
      ) : (
        <PremiumPaymentForm
          nowPayments={configuration()?.enabled ?? false}
          initialBillingPeriod={initialBillingPeriod}
          subscriptionRequired={reason === "subscription-required"}
          automaticTrc20Available={Boolean(process.env.USDT_TRC20_XPUB?.trim())}
        />
      )}
    </>
  );
}
