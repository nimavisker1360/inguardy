import type { Item } from "./run";
export type Plan = {
  plannedLots?: number;
  id: string;
  version: number;
  name: string;
  riskPerTrade: number | null;
  minRiskReward: number | null;
  setupRules: string | null;
  maxDailyRisk: number | null;
};
export type FrozenTemplate = {
  id: string;
  version: number;
  title: string;
  category: string | null;
  stage: string;
  isDefault: boolean;
  items: (Item & { id: string; sortOrder: number })[];
};
export type CandidateTrade = {
  id: string;
  symbol: string;
  accountId: string;
  direction: string;
  openedAt: Date | string | null;
  timeframe: string | null;
  playbookId: string | null;
};
export type CandidateCheck = {
  id: string;
  symbol: string;
  accountId: string | null;
  direction: string;
  checkedAt: Date | string | null;
  timeframe: string;
  playbookId: string | null;
};
export function timing(checked: Date | string | null, opened: Date | string | null) {
  if (!checked || !opened) return "UNKNOWN";
  const diff = +new Date(checked) - +new Date(opened);
  return !Number.isFinite(diff) ? "UNKNOWN" : diff <= 0 ? "PRE_TRADE" : "RETROSPECTIVE";
}
export function distance(t: CandidateTrade, r: CandidateCheck) {
  if (
    t.symbol.toUpperCase() !== r.symbol.toUpperCase() ||
    t.direction !== r.direction ||
    (r.accountId && t.accountId !== r.accountId) ||
    (t.playbookId && r.playbookId && t.playbookId !== r.playbookId)
  )
    return null;
  const time =
    t.openedAt && r.checkedAt
      ? Math.abs(+new Date(t.openedAt) - +new Date(r.checkedAt))
      : Number.MAX_SAFE_INTEGER / 2;
  const frame =
    t.timeframe && r.timeframe && t.timeframe.toUpperCase() !== r.timeframe.toUpperCase() ? 86400000 : 0;
  return time + frame;
}
export function realizedR(net: number | null, risk: number | null) {
  return net !== null && Number.isFinite(net) && risk !== null && risk > 0 && Number.isFinite(risk)
    ? net / risk
    : null;
}
export function disciplineRate(
  runs: ({ reviewType: string | null; completed: boolean; compliance: number | null } | null | undefined)[],
) {
  const rates = runs.flatMap((r) =>
    r?.reviewType === "PRE_TRADE" && r.completed && r.compliance != null ? [r.compliance] : [],
  );
  return {
    discipline: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
    disciplineCount: rates.length,
  };
}
