import { enabled } from "@/server/dna/model";
import { PlanTools } from "@/components/dashboard/PlanTools";
import { paidTier } from "@/server/plan-tools";
import { dashboardReceipt } from "@/server/payments/dashboard-receipt";
import { PaymentWelcome } from "@/components/dashboard/PaymentWelcome";
import { DashboardEntry } from "@/components/dna/Entry";
import { LearningWidget } from "@/components/academy/LearningWidget";
import { DashboardOverview } from "@/components/dashboard/DashboardOverview";
import { FirstDashboardVisit } from "@/components/dashboard/FirstDashboardVisit";
import { redirect } from "next/navigation";
import { getDashboardOverviewData } from "@/lib/dashboard-data";
import { getCurrentUser } from "@/lib/server-auth";
import { getSubscriptionDashboardState } from "@/lib/subscription";
import { getJournalAccessState } from "@/server/mt5/subscription-service";

type HomePageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getSingleParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const user = await getCurrentUser();
  const params = await (
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>)
  );
  if (getSingleParam(params.addAccount) === "1") redirect("/dashboard/accounts/new");
  const [data, journalAccess, subscription] = user
    ? await Promise.all([
        getDashboardOverviewData(user.id),
        getJournalAccessState(user.id),
        getSubscriptionDashboardState(user.id),
      ])
    : [{
        activeAccountId: null,
        accounts: [],
        trades: [],
        stats: { totalTrades: 0, closedTrades: 0, totalPnl: 0, winRate: 0, openTrades: 0, notReviewedTrades: 0 },
        pageStats: [],
        performanceTrades: [],
      }, {
        canUseJournal: false,
        status: "Subscription Required",
        message: null,
      }, null];

  const receiptKey = getSingleParam(params.receipt);
  const receipt = user ? await dashboardReceipt(user.id, receiptKey) : null;
  const dashboard = (
    <>
    {receiptKey && !receipt && <p role="status" className="mb-4 rounded-xl border p-4">Receipt unavailable. Sign in with the account used at checkout.</p>}
    {receipt && user && <PaymentWelcome userId={user.id} receipt={receipt} expanded={!!receiptKey} />}
    {user && <PlanTools tier={await paidTier(user.id)} />}
    {enabled() && !receiptKey && <DashboardEntry />}
    {user && <LearningWidget userId={user.id} />}
    <DashboardOverview
      userId={user?.id}
      userName={user?.name}
      initialAccounts={data.accounts}
      initialActiveAccountId={data.activeAccountId}
      initialTrades={data.trades}
      initialStats={data.stats}
      initialPageStats={data.pageStats}
      canUseAutoSync={journalAccess.canUseJournal}
      subscription={subscription}
    />
    </>
  );

  return !receipt && user?.accountSetupPromptHandledAt === null
    ? <FirstDashboardVisit assessment={enabled()} from="home">{dashboard}</FirstDashboardVisit>
    : dashboard;
}
