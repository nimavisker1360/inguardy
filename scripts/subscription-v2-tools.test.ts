import { test } from "node:test";
import assert from "node:assert/strict";
import { review } from "../src/lib/mentor";
import { optimize, variant } from "../src/lib/ai-backtest/optimizer";
import type { Trade } from "../src/lib/discipline/analytics";
import type { Rules, Instrument } from "../src/lib/ai-backtest/rules";

const end = Date.parse("2026-12-01T00:00:00Z");
const at = (min: number) => new Date(end + min * 60000).toISOString();
function row(id: string, when: number, accountId = "a"): Trade {
  return {
    id, accountId, book: "", name: "", version: "", currency: "USD",
    symbol: "XAUUSD", session: "", direction: "long", timeframe: "M5",
    source: "manual", opened: at(when), closed: at(when + 1),
    net: -1, r: null, rules: [], pre: null, riskExceeded: null, dailyLimit: 1,
    psychologyReviewed: false, lateReview: false,
  };
}
test("mentor excludes future events and distinguishes missing observations", () => {
  const x = review([row("1", -12000), row("2", -10), row("3", 0)], end, 7);
  assert.equal(x.n, 1);
  assert.equal(x.signals.some(s => s.title.startsWith("Risk")), false);
  assert.equal(review([row("1", -12000)], end, 30).n, 1);
  assert.deepEqual(review([],end,7).signals, []);
});
test("mentor evaluates rapid re-entry only after a closed loss on that account", () => {
  const x = review([row("1", -10),row("2", -9, "b"),row("3", -4)], end, 7);
  for (const title of ["Possible revenge","Overtrading"]) {
    const s = x.signals.find(s=>s.title.startsWith(title));
    assert.equal(s?.hits, 1);
    assert.equal(s?.n, title==="Overtrading"?3:1);
  }
  assert(!review([{...row("1",-10),closed:at(-2)},row("2",-5)],end,7).signals.some(s=>s.title.startsWith("Possible revenge")));
});
test("optimizer rejects a parameter outside the bounded grid", () => {
  assert.throws(()=>variant({} as Rules, 0, 2), /Unknown/);
  assert.throws(()=>variant({} as Rules, 1, Infinity), /Unknown/);
});
test("optimizer checks memory bound, sample size and chronology before simulating", async()=>{
  for (const n of [0,100,12001]) {
    let runs=0;
    await assert.rejects(optimize({start:end-1000000,end,minutes:{},candles:Array(n).fill({time:at(-5)})},{} as Rules,{} as Instrument,1,async()=>{runs++}),n>12000?/12,000/:/unordered/);
    assert.equal(runs,0);
  }
});