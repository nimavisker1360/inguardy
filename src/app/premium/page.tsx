import { redirect } from "next/navigation";
import { PremiumPaymentForm } from "./premium-payment-form";
import { getSession } from "@/lib/server-auth";

export default async function PremiumPage({
  searchParams,
}: {
  searchParams: Promise<{ billing?: string; reason?: string }>;
}) {
  const { billing, reason } = await searchParams;
  const initialBillingPeriod = billing === "yearly" ? "yearly" : "monthly";
  const session = await getSession();

  if (!session) {
    redirect(`/login?redirect=${encodeURIComponent(`/premium?billing=${initialBillingPeriod}`)}`);
  }

  return (
    <PremiumPaymentForm
      initialBillingPeriod={initialBillingPeriod}
      subscriptionRequired={reason === "subscription-required"}
      automaticTrc20Available={Boolean(process.env.USDT_TRC20_XPUB?.trim())}
    />
  );
}
