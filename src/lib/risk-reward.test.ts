import test from "node:test";
import assert from "node:assert/strict";
import { averageRR, displayRR } from "./risk-reward";
import { buildTradeAnalytics, type AnalyticsTrade } from "./analytics/tradeAnalytics";
import { calculateStrategyAnalytics } from "./playbooks/calculateStrategyAnalytics";

const cases: [Array<number | null>, number | null][] = [
  [[2,1],1.5], [[0],0], [[null,null],null], [[2,null,1],1.5], [[],null],
];
for (const [values, expected] of cases) {
  test("RR mean " + JSON.stringify(values), () => {
    assert.equal(averageRR(values),expected);
    assert.equal(displayRR(expected),expected == null ? "Insufficient Data" : expected.toFixed(2));
  });
  test("Journal and strategy integration " + JSON.stringify(values), () => {
    const trades = values.map((rr,i) => ({
      id: String(i), symbol: "LAB", direction: "BUY", status:"CLOSED",
      profitLoss: [20,-10,0][i], rr, tags: [], checklists: [], account: {name:"lab"},
      openedAt: new Date(), closedAt: new Date(), createdAt: new Date(),
    }));
    const overview = buildTradeAnalytics(trades as unknown as AnalyticsTrade[]).overview;
    assert.equal(overview.averageRR,expected);
    assert.equal(calculateStrategyAnalytics(trades).averageRR,expected);
  });
}
