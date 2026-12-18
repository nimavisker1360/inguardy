import test from "node:test";
import assert from "node:assert/strict";
import {estimate, setupSchema} from "./pre-trade";
import {calculatePositionSize} from "./position-sizing";

test("SELL with deposit currency tick value reconciles with position sizing",()=>{
  for(const tickValue of [2,2.5]){
    const spec={tickSize:0.5,tickValue};
    const ref=calculatePositionSize({...spec,balance:10000,riskMode:"PERCENT",riskValue:1,direction:"SELL",entryPrice:100,stopLoss:105,riskReward:2});
    assert.equal(ref.lotSize,10/tickValue);
    assert.equal(ref.actualRiskAmount,100);
    const s=setupSchema.parse({symbol:"abc",direction:"SELL",entry:100,stop:105,target:90,size:ref.lotSize,balance:10000,risk:0.5});
    const m=estimate(s,spec);
    assert.equal(m.riskReward,2);assert.equal(m.potentialProfit,200);assert.equal(m.riskPercentage,1);
    assert.deepEqual(m.warnings,["Size exceeds planned risk"]);
    assert.equal(estimate({...s,target:100},spec).potentialProfit,0);
    assert.equal(estimate({...s,stop:98},spec).riskReward,null);
    assert.equal(estimate(s).potentialLoss,null);
  }
});
test("Rule mismatch, missing evidence and drawdown boundary",()=>{
  const s=setupSchema.parse({symbol:"abc",direction:"BUY",entry:100,stop:95,target:110,size:2});
  const book={name:"Lab",direction:"SELL_ONLY",symbols:"ABC",timeframes:"M5",minRiskReward:3,riskPerTrade:1,maxOpenPositions:null,maxTradesPerDay:null,maxDailyRisk:null};
  const r=estimate(s,{book,tickSize:1,tickValue:10,balance:10000,opening:10000,equity:9600,peak:10000,open:1,lots:1,
    guardian:{maxDailyDrawdown:5,maxTotalDrawdown:10,maxOpenPositions:1,maxTotalLots:2}});
  assert.equal(r.remainingDailyRisk,100);
  assert.deepEqual(r.riskGuardianViolations,["Open positions","Total lots","Daily drawdown"]);
  assert.deepEqual(r.uncheckedRules,["Timeframe"]);
  assert.equal(r.playbookCompliance,"Mismatch: Direction, Minimum RR");
  assert.equal(estimate(s).riskGuardianViolations,null);
});

import {evaluateOvertradeGuard} from "./overtrade-guard";
test("Overtrading locks at and above the limit without affecting the next account",()=>{
  const sample={enabled:true,now:new Date(),challengeStatus:"Active" as const,propRiskLevel:"SAFE" as const,syncStatus:"LIVE" as const,
    maxDailyEntries:3,maxConsecutiveLosses:2,lossCooldownMinutes:30,manualPauseUntil:null,consecutiveLosses:0,lastLossAt:null};
  const accounts=[{...sample,dailyEntries:3},{...sample,dailyEntries:2}];
  for(const n of [3,4]){
    assert.equal(evaluateOvertradeGuard({...accounts[0],dailyEntries:n}).status,"LOCKED");
    assert.equal(evaluateOvertradeGuard(accounts[1]).entryAllowed,true);
  }
});
