import {
  BacktestReplayWorkspace,
  type BacktestAccountOption,
} from "@/components/backtest/BacktestReplayWorkspace";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export default async function BacktestPage() {
  const session = await getSession();
  const [playbooks, accountRecords] = session?.user.id
    ? await Promise.all([
        prisma.playbookStrategy.findMany({
          where: { userId: session.user.id, isActive: true },
          orderBy: { updatedAt: "desc" },
          select: { id: true, name: true },
        }),
        prisma.tradingAccount.findMany({
          where: { userId: session.user.id },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            name: true,
            broker: true,
            platform: true,
            mt5AccountNumber: true,
            accountType: true,
            currency: true,
            balance: true,
            directConnection: { select: { enabled: true, credentialEncrypted: true } },
            ctraderConnection: { select: { environment: true } },
            tradeLockerConnection: { select: { environment: true } },
            equitySnapshots: {
              orderBy: { timestamp: "desc" },
              take: 1,
              select: {
                timestamp: true,
                balance: true,
                equity: true,
                margin: true,
                freeMargin: true,
                marginLevel: true,
              },
            },
            symbolSpecifications: {
              orderBy: { symbol: "asc" },
              select: {
                symbol: true,
                tickSize: true,
                tickValue: true,
                volumeMin: true,
                volumeMax: true,
                volumeStep: true,
              },
            },
          },
        }),
      ])
    : [[], []];

  const accounts: BacktestAccountOption[] = accountRecords.map((account) => {
    const snapshot = account.equitySnapshots[0];
    return {
      id: account.id,
      name: account.name,
      broker: account.broker,
      platform: account.platform,
    accountSuffix: account.mt5AccountNumber?.slice(-4) ?? null,
      brokerHistory: Boolean(account.directConnection?.enabled && account.directConnection.credentialEncrypted),
      accountType:
        account.accountType ??
        account.tradeLockerConnection?.environment ??
        account.ctraderConnection?.environment ??
        null,
      currency: account.currency,
      balance: snapshot ? Number(snapshot.balance) : account.balance === null ? null : Number(account.balance),
      equity: snapshot ? Number(snapshot.equity) : account.balance === null ? null : Number(account.balance),
      margin: snapshot?.margin === null || snapshot?.margin === undefined ? null : Number(snapshot.margin),
      freeMargin: snapshot?.freeMargin === null || snapshot?.freeMargin === undefined ? null : Number(snapshot.freeMargin),
      marginLevel: snapshot?.marginLevel === null || snapshot?.marginLevel === undefined ? null : Number(snapshot.marginLevel),
      snapshotAt: snapshot?.timestamp.toISOString() ?? null,
      symbols: account.symbolSpecifications.map((specification) => ({
        symbol: specification.symbol,
        tickSize: specification.tickSize === null ? null : Number(specification.tickSize),
        tickValue: specification.tickValue === null ? null : Number(specification.tickValue),
        volumeMin: specification.volumeMin === null ? null : Number(specification.volumeMin),
        volumeMax: specification.volumeMax === null ? null : Number(specification.volumeMax),
        volumeStep: specification.volumeStep === null ? null : Number(specification.volumeStep),
      })),
    };
  });

  return <BacktestReplayWorkspace playbooks={playbooks} accounts={accounts} />;
}
