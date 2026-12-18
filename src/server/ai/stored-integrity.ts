import { Prisma } from "@prisma/client";
import { checkData, recordedNet, type TradeEvidence } from "./data-integrity";

export function withRecordedNet<T extends TradeEvidence>(trade: T) {
  const net = recordedNet(trade);
  return { ...trade, profitLoss: net == null ? null : new Prisma.Decimal(net) };
}

// Compare each closed position with its own broker deals, never a whole
// account balance or a ledger filtered by the journal's opening date.
export async function checkStoredTrades(
  db: Pick<Prisma.TransactionClient, "mt5BrokerDeal">,
  trades: readonly TradeEvidence[],
  options: { minimum?: number; statistics?: boolean } = {},
) {
  const accounts = new Map<string, Map<string, string>>();
  for (const trade of trades) {
    if (
      trade.status !== "CLOSED" ||
      !trade.id ||
      !trade.accountId ||
      !trade.mt5Ticket ||
      (trade.source !== "MT5_DIRECT" && trade.source !== "MT4")
    )
      continue;
    const tickets = accounts.get(trade.accountId) ?? new Map<string, string>();
    tickets.set(trade.mt5Ticket, trade.id);
    accounts.set(trade.accountId, tickets);
  }
  const brokerNet = new Map<string, number>();
  for (const [accountId, tickets] of accounts) {
    const groups = await db.mt5BrokerDeal.groupBy({
      by: ["externalPositionId", "entryType"],
      where: { accountId, externalPositionId: { in: [...tickets.keys()] }, dealType: { in: [0, 1] } },
      _sum: { profit: true, commission: true, swap: true, fee: true },
    });
    const totals = new Map<string, { entry: boolean; exit: boolean; cents: number }>();
    for (const { externalPositionId, entryType, _sum } of groups) {
      const position = totals.get(externalPositionId) ?? { entry: false, exit: false, cents: 0 };
      position.entry ||= entryType === 0 || entryType === 2;
      position.exit ||= entryType === 1 || entryType === 2 || entryType === 3;
      for (const amount of Object.values(_sum)) position.cents += Math.round(Number(amount) * 100);
      totals.set(externalPositionId, position);
    }
    for (const [ticket, total] of totals) {
      if (total.entry && total.exit) brokerNet.set(tickets.get(ticket)!, total.cents / 100);
    }
  }
  return checkData({ trades, ...options, brokerNet });
}
