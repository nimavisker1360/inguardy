import { DashboardAiWorkspace } from "@/components/dashboard/DashboardAiWorkspace";
import { MarketEducation } from "@/components/market-intelligence/MarketEducation";
import prisma from "@/lib/prisma";
import { getCurrentUser, getSession } from "@/lib/server-auth";
import { marketAccess } from "@/server/market-intelligence/access";

export const dynamic = "force-dynamic";

type AiReaderPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AIReaderPage({ searchParams }: AiReaderPageProps) {
  const session = await getSession();
  const params = await (
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>)
  );
  const accounts = session?.user.id
    ? await prisma.tradingAccount.findMany({
        where: { userId: session.user.id },
        select: { id: true, name: true, broker: true, platform: true },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const requestedAccountId = first(params.accountId);
  const activeAccountId =
    accounts.find((account) => account.id === requestedAccountId)?.id ?? accounts[0]?.id ?? null;
  const user = await getCurrentUser();
  const market = user ? await marketAccess(user).catch(() => null) : null;

  return (
    <div className="space-y-4">
      {market?.market && <MarketEducation />}
      <DashboardAiWorkspace
        accounts={accounts}
        initialAccountId={first(params.scope) === "all" ? null : activeAccountId}
      />
    </div>
  );
}
