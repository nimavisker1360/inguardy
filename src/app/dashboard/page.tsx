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

  const dashboard = (
    <DashboardPerformance
      key={data.activeAccountId}
      userId={user?.id}
      initialAccounts={data.accounts}
      initialActiveAccountId={data.activeAccountId}
      initialStats={data.stats}
      initialPerformanceTrades={data.performanceTrades}
    />
  );

  return user?.accountSetupPromptHandledAt === null
    ? <FirstDashboardVisit from="dashboard">{dashboard}</FirstDashboardVisit>
    : dashboard;
}
