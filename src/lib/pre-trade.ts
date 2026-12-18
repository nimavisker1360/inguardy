import {z} from "zod";
import {csv} from "./playbooks/rules";

const price=z.number().positive().max(1e12);
export const confirmations=["Setup confirmed","Invalidation defined","Risk checked","News checked","Emotion checked"];
export const setupSchema=z.strictObject({
  symbol:z.string().trim().min(1).max(50).toUpperCase(),
  direction:z.enum(["BUY","SELL"]),
  accountId:z.string().min(1).max(150).optional(),
  playbookId:z.string().min(1).max(150).optional(),
  entry:price.optional(), stop:price.optional(), target:price.optional(),
  size:price.optional(), balance:price.optional(), risk:z.number().positive().max(100).optional(),
  strategy:z.string().max(500).optional(), timeframe:z.string().max(50).optional(),
  session:z.string().max(100).optional(), emotion:z.string().max(100).optional(),
  reason:z.string().max(1500).optional(),
  checklist:z.array(z.enum(confirmations)).max(confirmations.length).default([]),
});
export type Setup=z.infer<typeof setupSchema>;
export type Context={
  currency?:string; balance?:number; tickSize?:number; tickValue?:number;
  equity?:number; opening?:number; peak?:number; open?:number; lots?:number; today?:number;
  guardian?:{maxDailyDrawdown:number;maxTotalDrawdown:number;maxTotalLots:number;maxOpenPositions:number};
  warnings?:string[];
  book?:{name:string;direction:string;symbols:string|null;timeframes:string|null;
    minRiskReward:number|null;riskPerTrade:number|null;maxOpenPositions:number|null;
    maxTradesPerDay:number|null;maxDailyRisk:number|null};
};
const round=(n:number|null)=>n==null || !Number.isFinite(n)?null:Number(n.toFixed(6));
export function estimate(s:Setup,c:Context={}) {
  const sign=s.direction==="BUY"?1:-1;
  const stop=s.entry && s.stop ? (s.entry-s.stop)*sign:null;
  const reward=s.entry && s.target ? (s.target-s.entry)*sign:null;
  const riskReward=stop!=null && stop>0 && reward!=null && reward>=0 ? reward/stop:null;
  const value=c.tickSize && c.tickSize>0 && c.tickValue && c.tickValue>0 && s.size
    ? s.size*c.tickValue/c.tickSize:null;
  const loss=value && stop!=null && stop>0 ? stop*value:null;
  const profit=value && reward!=null && reward>=0 ? reward*value:null;
  const balance=s.balance ?? c.balance;
  const pct=balance && balance>0 && loss!=null ? loss/balance*100:null;
  const budget=balance && balance>0 && s.risk ? balance*s.risk/100:null;
  const equity=c.equity, peak=c.peak, open=c.opening, g=c.guardian;
  const remaining=g && open && open>0 && equity!=null
    ? Math.max(0,open*g.maxDailyDrawdown/100-Math.max(0,open-equity)):null;
  const impact=peak && peak>0 && loss!=null ? loss/peak*100:null;
  const violations=[...(c.warnings??[])];
  const warnings:string[]=[];
  if(stop!=null && stop<=0) warnings.push("Stop on wrong side or at entry");
  if(reward!=null && reward<0) warnings.push("Target on wrong side");
  if(loss!=null && budget!=null && round(loss)!>round(budget)!) warnings.push("Size exceeds planned risk");
  if(g){
    if(c.open!=null && c.open+1>g.maxOpenPositions) violations.push("Open positions");
    if(c.lots!=null && s.size && c.lots+s.size>g.maxTotalLots) violations.push("Total lots");
    if(loss!=null && remaining!=null && round(loss)!>=round(remaining)!) violations.push("Daily drawdown");
    if(loss!=null && peak && equity!=null && (peak-equity+loss)*100/peak>=g.maxTotalDrawdown) violations.push("Total drawdown");
  }
  const b=c.book, failed:string[]=[], missing:string[]=[];
  function check(label:string, result:boolean|null){
    if(result===null) missing.push(label);
    else if(!result) failed.push(label);
  }
  if(b){
    if(b.direction!=="BOTH") check("Direction",b.direction===s.direction+"_ONLY");
    if(b.symbols) check("Symbol",csv(b.symbols).some(x=>x.toUpperCase()===s.symbol));
    if(b.timeframes) check("Timeframe",s.timeframe?csv(b.timeframes).some(x=>x.toLowerCase()===s.timeframe?.toLowerCase()):null);
    if(b.minRiskReward!=null) check("Minimum RR",riskReward==null?null:round(riskReward)!>=b.minRiskReward);
    if(b.riskPerTrade!=null) check("Risk per trade",pct==null?null:round(pct)!<=b.riskPerTrade);
    if(b.maxTradesPerDay!=null) check("Daily trades",c.today==null?null:c.today+1<=b.maxTradesPerDay);
    if(b.maxOpenPositions!=null) check("Open positions",c.open==null?null:c.open+1<=b.maxOpenPositions);
    if(b.maxDailyRisk!=null) check("Daily risk",!open || equity==null || loss==null?null:(Math.max(0,open-equity)+loss)*100/open<=b.maxDailyRisk);
  }
  return {
    currency:c.currency??null, balance:balance??null, plannedRiskAmount:round(budget),
    riskAmount:round(loss),riskPercentage:round(pct),riskReward:round(riskReward),
    potentialLoss:round(loss),potentialProfit:round(profit),remainingDailyRisk:round(remaining),
    drawdownImpact:round(impact), playbook:b?.name??null,
    playbookCompliance:!b?null:failed.length?"Mismatch: "+failed.join(", "):missing.length?null:"No mismatch in checked rules",
    uncheckedRules:missing,
    riskGuardianViolations:violations.length?Array.from(new Set(violations)):g && remaining!=null && loss!=null && impact!=null && c.lots!=null && c.open!=null?[]:null,
    warnings,missingConfirmations:confirmations.filter(x=>!s.checklist.includes(x))
  };
}
