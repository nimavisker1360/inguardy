// Run with node docs/ai-credit-scenarios-20261217.mjs. Offline, no provider or database access.
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
// Action, input, output, share of successful requests (%), illustrative credits, endpoint or job.
// Only compose token counts are historical. Other sizes and all shares are assumptions.
const ops = [
  ["AI Assistant",1800,450,30,1,"dashboard/ai-chat"],
  ["Trade Review",3100,730,10,2,"trades/[id]/ai-review"],
  ["Market Zones",6200,780,8,3,"market-radar/zones"],
  ["Create with AI",3727,1049,8,3,"compose"],
  ["AI Backtest",4200,900,6,3,"extract"],
  ["Backtest Report",5600,720,3,3,"explain"],
  ["Trade Chat",2200,410,12,1,"trades/[id]/ai-chat"],
  ["AI Coach",2500,560,7,2,"trades/[id]/coach"],
  ["Market Radar",3800,570,6,2,"market-radar/analyze"],
  ["Discipline Coach",3000,620,7,2,"journal/analytics/discipline"],
  ["Weekly Report",8500,1150,3,3,"journal/analytics/weekly-report"]
]
const proposal = {"COACH_30D":3,"COACH_90D":5,"COACH_180D":7,"COACH_365D":10,"FULL_PATH_30D":10,"FULL_PATH_90D":15,"FULL_PATH_180D":20,"FULL_PATH_365D":30}
const prices = [49,129,239,419,149,399,749,1299]
assert.equal(ops.reduce((n,a)=>n+a[3],0),100)
const unit = (i,o) => (i*2+o*10)/1e6
assert.equal(unit(3727,1049),0.017944)
const cost = ops.reduce((s,[,i,o,p])=>s+p*unit(i,o)/100,0)
const weight = ops.reduce((s,[,,,p,w])=>s+p*w/100,0)
const failure = .05
const header="scenario,sku,users,utilization_pct,credits_user_day,credits_day,successes_day,attempts_day,input_tokens_day,output_tokens_day,cost_usd_day,cost_usd_30d,subscription_usd_30d,after_ai_usd_30d,after_ai_pct"
const rows=[header]
const avg = arr=>arr.reduce((a,b)=>a+b,0)/arr.length
const mix = []
for (const scenario of ['current','proposed_flat','proposed_weighted','proposed_stress']) {
  const plans=Object.entries(proposal).map(([sku,n],i)=>{
    const days=[30,90,180,365][i%4]
    return [sku,scenario==='current'?(days===365?10:3):n,prices[i]/days]
  })
  plans.push(['MIX',avg(plans.map(x=>x[1])),avg(plans.map(x=>x[2]))])
  const weighted=scenario==='proposed_weighted'
  const stress=scenario==='proposed_stress'
  // Stress tests a different action mix and longer context, using all 30-minute cache writes.
  const input=stress?15000:ops.reduce((s,[,i,,p])=>s+p*i/100,0)
  const output=stress?3000:ops.reduce((s,[,,o,p])=>s+p*o/100,0)
  for (const [plan,q,r] of plans) for(const users of [100,500,1000,5000,10000]) for (const pct of [25,50,75,100]) {
    const credits=q*users*pct/100
    const success=credits/(weighted?weight:1), attempts=success/(1-failure)
    const usd=attempts*(stress?(2.5*input+10*output)/1e6:cost)
    const revenue=users*r*30, margin=(1-usd*30/revenue)*100
    assert.ok(isFinite(margin))
    rows.push([scenario,plan,users,pct,...[q,credits,success,attempts,input*attempts,output*attempts,usd,usd*30,revenue,revenue-usd*30,margin].map(n=>n.toFixed(6))].join(','))
    if(plan==='MIX'||(users===100&&pct===100))mix.push({scenario,plan,users,pct,usd:usd*30,margin})
  }
}
assert.equal(rows.length,721)
writeFileSync(new URL('./ai-credit-scenarios-20261217.csv',import.meta.url),rows.join('\n')+'\n')
console.log({cost,weight,rows:rows.length-1})
