import { enabled } from "@/server/dna/model";
import { PlanTools } from "@/components/dashboard/PlanTools";
import { paidTier } from "@/server/plan-tools";
import { dashboardReceipt } from "@/server/payments/dashboard-receipt";
import { PaymentWelcome } from "@/components/dashboard/PaymentWelcome";
import { DashboardEntry } from "@/components/dna/Entry";
import { LearningWidget } from "@/components/academy/LearningWidget";
import { DashboardPerformance } from "@/components/dashboard/DashboardPerformance";
import { FirstDashboardVisit } from "@/components/dashboard/FirstDashboardVisit";
import { getDashboardOverviewData } from "@/lib/dashboard-data";
import { getCurrentUser } from "@/lib/server-auth";

type DashboardPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const user = await getCurrentUser();
  const params = await (
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>)
  );
  const data = user
    ? await getDashboardOverviewData(user.id, {
        accountId: first(params.accountId),
      })
    : {
        activeAccountId: null,
        accounts: [],
        trades: [],
        stats: { totalTrades: 0, closedTrades: 0, totalPnl: 0, winRate: 0, openTrades: 0, notReviewedTrades: 0 },
        pageStats: [],
        performanceTrades: [],
      };

  const receiptKey = first(params.receipt);
  const receipt = user ? await dashboardReceipt(user.id, receiptKey) : null;
  const dashboard = (<>
    {receipt && user && <PaymentWelcome userId={user.id} receipt={receipt} expanded={!!receiptKey} />}
    {user && <PlanTools tier={await paidTier(user.id)} />}
    {enabled() && !receiptKey && <DashboardEntry />}
    {user && <LearningWidget userId={user.id} />}

    <DashboardPerformance
      key={data.activeAccountId}
      userId={user?.id}
      initialAccounts={data.accounts}
      initialActiveAccountId={data.activeAccountId}
      initialStats={data.stats}
      initialPerformanceTrades={data.performanceTrades}
    /></>
  );

  return !receipt && user?.accountSetupPromptHandledAt === null
    ? <FirstDashboardVisit assessment={enabled()} from="dashboard">{dashboard}</FirstDashboardVisit>
    : dashboard;
}
