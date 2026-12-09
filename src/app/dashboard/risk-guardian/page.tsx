import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/server-auth";
import { redirect } from "next/navigation";
import { RiskGuardianClient } from "@/components/dashboard/RiskGuardianClient";
import { RiskMarketContext } from "@/components/market-intelligence/RiskMarketContext";

export default async function RiskGuardianPage({ searchParams }: { searchParams: Promise<{ accountId?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?redirect=/dashboard/risk-guardian");
  const accounts = await prisma.tradingAccount.findMany({ where: { userId: user.id },
    select: { id: true, name: true, broker: true, currency: true, ingestionMode: true }, orderBy: { createdAt: "desc" } });
  const { accountId } = await searchParams;
  return <>
    <RiskGuardianClient accounts={accounts} initialAccountId={accounts.some(account => account.id === accountId) ? accountId : undefined} />
    <RiskMarketContext user={user} />
  </>;
}
