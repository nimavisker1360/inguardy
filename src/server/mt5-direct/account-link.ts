type AccountTarget = {
  platform: string | null;
  mt5AccountNumber: string | null;
  ctraderAccountId: string | null;
  tradeLockerAccountId: string | null;
  directConnection: { id: string } | null;
  _count: { trades: number };
};

export function canLinkMt5Account(target: AccountTarget, isSameConnection: boolean, platform: "MT4" | "MT5" = "MT5") {
  if (isSameConnection) return true;
  // Only an empty placeholder may acquire a new broker identity. Reconnecting
  // an existing login is handled by its connection, never by overwriting a card.
  return (!target.platform || [platform, `MetaTrader ${platform.slice(-1)}`].includes(target.platform)) &&
    !target.mt5AccountNumber && !target.ctraderAccountId && !target.tradeLockerAccountId &&
    !target.directConnection && target._count.trades === 0;
}
