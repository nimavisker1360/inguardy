import { offers } from "@/server/market/policy";
import { redirect } from "next/navigation";
import { AiBacktestWorkspace } from "@/components/backtest/ai/AiBacktestWorkspace";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export default async function AiBacktestPage() {
  const session = await getSession();
  if (!session?.user.id) redirect("/login");
  const userId = session.user.id;
  const [playbooks, accounts] = await Promise.all([
    prisma.playbookStrategy.findMany({
      where: { userId, isActive: true },
      orderBy: { updatedAt: "desc" },
      select: { id: true, name: true },
    }),
    prisma.tradingAccount.findMany({
      where: {
        userId,
        directConnection: { userId, platform: "MT5", enabled: true, credentialEncrypted: { not: null } },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        broker: true,
        currency: true,
        directConnection: { select: { status: true, lastSyncAt: true } },
        symbolSpecifications: { select: { symbol: true }, orderBy: { symbol: "asc" }, take: 200 },
      },
    }),
  ]);
  return (
    <AiBacktestWorkspace
      playbooks={playbooks}
      offers={await offers(userId)}
      accounts={accounts.map(({ directConnection, ...account }) => ({
        ...account,
        connection: directConnection?.status,
        lastSync: directConnection?.lastSyncAt?.toISOString(),
      }))}
    />
  );
}
