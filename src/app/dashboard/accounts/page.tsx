import { AccountsManager } from "@/components/dashboard/AccountsManager";
import { getAccountsPageData } from "@/lib/dashboard-data";
import { getSession } from "@/lib/server-auth";
import { marketAccess } from "@/server/market-intelligence/access";
import { getJournalAccessState } from "@/server/mt5/subscription-service";

export default async function AccountsPage() {
  const session = await getSession();
  const user = session?.user;
  const [accounts, journalAccess, access] = await Promise.all([
    user ? getAccountsPageData(user.id) : [],
    user ? getJournalAccessState(user.id) : {
      canUseJournal: false,
      status: "Subscription Required",
      message: "Journal sync disabled. Upgrade to continue receiving MT5 trades.",
    },
    user ? marketAccess(user) : null,
  ]);

  return (
    <AccountsManager
      userId={session?.user.id}
      initialAccounts={accounts}
      journalAccess={journalAccess}
      showLiquidityRadar={Boolean(access?.radar)}
    />
  );
}
