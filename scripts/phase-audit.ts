import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import db from "../src/lib/prisma";
import {billedRequest,settings,settle} from "../src/server/ai/meter";
import {claimAiRequest,readAiAllowance} from "../src/server/ai/daily-quota";
import {sol,budgetThreshold,type CostConfig} from "../src/lib/ai-cost";
import {answerJournalQuestion} from "../src/server/ai/journal-chat-service";
import {answerTradeChat} from "../src/server/ai/trade-chat-service";
import {generateTradeAIReview,saveTradeAIReview,tradeAIReviewInclude} from "../src/server/ai/trade-review-service";
import {analyzeMarketZones} from "../src/server/ai/market-zones-service";
import {analyzeMarket} from "../src/server/ai/market-radar-service";
import {compose,savePlaybook} from "../src/server/ai-backtest/playbooks";
import {processNextBacktestJob} from "../src/server/ai-backtest/jobs";
import {fromSimulation} from "../src/lib/playbooks/blueprint";
import {explainResult,validateExtraction} from "../src/server/ai-backtest/interpret";
import {runBacktest} from "../src/lib/ai-backtest/engine";
import type {Instrument,Rules} from "../src/lib/ai-backtest/rules";
import {estimate} from "../src/lib/pre-trade";
import {coachSetup,reviewSetup} from "../src/server/ai/pre-trade";
import {readRisk,evaluateStoredAccount,dispatchPendingRiskEmails} from "../src/server/risk-guardian/service";
import {getPropFirmComputedStatus} from "../src/lib/prop-firms";
import {createServer} from "node:net";
import {once} from "node:events";

async function user(slug="FULL_PATH_365D") {
  const plan=await db.plan.findUniqueOrThrow({where:{slug}});
  const u=await db.user.create({data:{email:randomUUID()+"@example.invalid",emailVerified:true,name:"Lab",
    subscriptions:{create:{planId:plan.id,status:"ACTIVE",startedAt:new Date(Date.now()-5000),expiresAt:new Date(Date.now()+86400000)}}}});
  return u.id;
}
let output:unknown="educational sample", calls=0, prompt="";
async function paid<T>(run:()=>Promise<T>,key:string=randomUUID()){
  return billedRequest(new Request("http://localhost/test",{method:"POST",headers:{"Idempotency-Key":key}}),async()=>{
    try{return Response.json(await run());}
    catch(e){return Response.json({error:String(e)},{status:422});}
  });
}
async function ok<T>(run:()=>Promise<T>){
  const res=await paid(run);const value=await res.json();assert.ok(res.ok,JSON.stringify(value));return value as T;
}

async function main(){
  assert.equal(process.env.DATABASE_URL,"postgresql://lab@127.0.0.1:55438/inguardy_credits_history_r1");
  assert.equal(process.env.DIRECT_URL,process.env.DATABASE_URL);
  process.env.OPENAI_API_KEY="mock";
  process.env.OPENAI_MODEL=sol;
  globalThis.fetch=async (url,init)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");calls++;
    prompt=String(init?.body);
    if(output===null)throw Error("Local simulated interruption");
    return Response.json({status:"completed",model:sol,usage:{input_tokens:300,output_tokens:60},
      output:[{type:"message",content:[{type:"output_text",text:typeof output==="string"?output:JSON.stringify(output)}]}]});
  };
  const u=await user(),v=await user();
  const account=await db.tradingAccount.create({data:{userId:u,name:"Lab",balance:10000,ingestionMode:"DIRECT_MT5",
    symbolSpecifications:{create:{symbol:"LAB",tickValue:10,tickSize:1}}}});
  const accountId=account.id;
  await db.mt5DirectConnection.create({data:{userId:u,accountId,login:randomUUID(),server:"lab",status:"ACTIVE",historyStartAt:new Date()}});
  await db.riskSettings.create({data:{userId:u,accountId,maxDailyDrawdown:5,maxTotalDrawdown:10}});
  const snap=(equity:number,timestamp:Date)=>db.accountEquitySnapshot.create({data:{accountId,equity,balance:10000,timestamp,floatingPnl:equity-10000}});
  const now=Date.now(),today=new Date();today.setUTCHours(0,0,0,0);
  await snap(10000,new Date(+today-86400000));await snap(8400,new Date(+today-1000));
  const previous=await readRisk(accountId);
  assert.equal(previous?.evaluation?.metrics.dailyDrawdown,16);
  await snap(10000,today);assert.equal((await readRisk(accountId))?.evaluation?.metrics.dailyDrawdown,0);await snap(9700,new Date(now-10000));
  const setup={symbol:"LAB",direction:"BUY" as const,entry:100,stop:95,target:110,size:2,risk:1,accountId,checklist:[]};
  const metrics=await reviewSetup(u,setup);
  assert.ok(metrics);assert.equal(metrics.riskReward,2);assert.equal(metrics.riskAmount,100);
  assert.equal(metrics.potentialProfit,200);assert.equal(metrics.riskPercentage,1);
  assert.equal(metrics.remainingDailyRisk,200);assert.equal(metrics.drawdownImpact,1);
  assert.equal(await reviewSetup(v,setup),null);
  assert.equal(estimate(setup).potentialLoss,null);
  output={setupSummary:0,riskWarnings:1,missingConfirmations:2,emotionalRisk:1,strategyCompliance:0,suggestedReview:1,questionsBeforeEntry:0};
  assert.equal(Object.keys(await ok(()=>coachSetup(u,setup,metrics))).length,7);
  output={setupSummary:"buy now"};assert.equal((await paid(()=>coachSetup(u,setup,metrics))).status,422);
  console.log("24 standalone, scoped account, invalid advice rejected");
  await snap(8300,new Date(now-5000));await Promise.all([evaluateStoredAccount(accountId),evaluateStoredAccount(accountId)]);
  const notices=()=>db.riskNotification.findMany({where:{accountId,channel:"EMAIL"}});
  assert.equal((await notices()).length,1);
  const event=await db.riskEvent.findFirstOrThrow({where:{accountId}});
  assert.equal(event.dailyDrawdown,17);assert.equal(event.totalDrawdown,17);
  let deliveries=0;
  const smtp=createServer(socket=>{
    socket.setEncoding("utf8");socket.write("220 local ESMTP\r\n");
    let data=false,buffer="";
    socket.on("data",chunk=>{
      buffer+=chunk;
      while(buffer.includes("\r\n")){
        const idx=buffer.indexOf("\r\n"),line=buffer.slice(0,idx);buffer=buffer.slice(idx+2);
        if(data){if(line!==".")continue;data=false;deliveries++;socket.write("250 accepted\r\n");continue;}
        if(line.startsWith("EHLO"))socket.write("250-lab\r\n250 AUTH PLAIN\r\n");
        else if(line.startsWith("AUTH"))socket.write("235 OK\r\n");
        else if(line==="DATA"){data=true;socket.write("354 ready\r\n");}
        else if(line==="QUIT")socket.end("221 bye\r\n");
        else socket.write("250 OK\r\n");
      }
    });
  });
  Object.assign(process.env,{CONTACT_SMTP_HOST:"127.0.0.1",CONTACT_SMTP_PORT:"1",CONTACT_SMTP_USER:"local",CONTACT_SMTP_PASSWORD:"mock"});
  await db.riskNotification.updateMany({where:{accountId:{not:accountId},channel:"EMAIL"},data:{status:"FAILED"}});
  await dispatchPendingRiskEmails();assert.equal((await notices())[0].attempts,1);
  smtp.listen(0,"127.0.0.1");await once(smtp,"listening");
  try{
    process.env.CONTACT_SMTP_PORT=String((smtp.address() as {port:number}).port);
    await db.riskNotification.updateMany({where:{accountId},data:{nextAttemptAt:null}});
    await dispatchPendingRiskEmails();await dispatchPendingRiskEmails();assert.equal(deliveries,1);
  }finally{smtp.close();}
  await snap(10000,new Date());await evaluateStoredAccount(accountId);
  assert.ok((await db.riskEvent.findUniqueOrThrow({where:{id:event.id}})).resolvedAt);
  console.log("32 34 35 37 drawdown, retry and local SMTP, recovery");
  const prop={profit:100,profitTarget:100,todayPnl:-20,maxDailyLoss:20,currentBalance:900,startingBalance:1000,maxTotalLoss:150};
  assert.equal(getPropFirmComputedStatus(prop),"Failed - Daily Loss");
  assert.equal(getPropFirmComputedStatus({...prop,maxDailyLoss:25}),"Passed");
  assert.equal(getPropFirmComputedStatus({...prop,maxDailyLoss:25,maxTotalLoss:100}),"Failed - Max Loss");
  console.log("59 three terminal conditions");
  const messages=[{role:"user" as const,content:"Review my plan"}];
  output="educational sample";
  const ask=(userId:string,accountId?:string)=>answerJournalQuestion({userId,accountId,messages,language:"en"});
  const cost=async(id:string)=>(await readAiAllowance(id)).remaining;
  const start=await cost(v);
  assert.equal((await ok(()=>ask(v))).meta.totalTrades,0);assert.equal(await cost(v),start-1);
  assert.equal((await paid(()=>ask(v,accountId))).status,422);
  const make=(notes:string)=>db.trade.create({data:{userId:u,accountId,symbol:"LAB",direction:"BUY",notes,status:"CLOSED",profitLoss:25,openedAt:new Date(),closedAt:new Date()},include:tradeAIReviewInclude});
  const one=await make("alphaEvidence"),two=await make("betaEvidence");
  assert.equal((await ok(()=>ask(u,accountId))).meta.closedTrades,2);
  const chat=(userId:string,tradeId:string)=>answerTradeChat({userId,tradeId,messages,language:"en"});
  await ok(()=>chat(u,one.id));assert.ok(prompt.includes("alphaEvidence")&&!prompt.includes("betaEvidence"));
  await ok(()=>chat(u,two.id));assert.ok(prompt.includes("betaEvidence")&&!prompt.includes("alphaEvidence"));
  assert.equal((await paid(()=>chat(v,two.id))).status,422);
  const before=await cost(u);output=null;assert.equal((await paid(()=>chat(u,two.id))).status,422);assert.equal(await cost(u),before);
  output={summary:"mock",score:61,confidence:0.5,riskReview:"risk",psychologyReview:"mood",playbookReview:"plan",improvementPlan:["one","two","three"]};
  const review=async()=>saveTradeAIReview({userId:u,tradeId:one.id,review:await generateTradeAIReview(one,"en")});
  assert.equal((await paid(review,"review")).status,200);assert.equal((await paid(review,"review")).status,409);
  output="invalid";assert.equal((await paid(review)).status,422);
  assert.equal(await db.tradeAIReview.count({where:{tradeId:one.id}}),1);
  console.log("23 25 30 journal, trade isolation, review persistence and interruption");
  const candles=Array.from({length:70},(_,i)=>({time:new Date(Date.now()-(70-i)*300000).toISOString(),open:100,high:102,low:97,close:100+Math.sin(i)}));
  const zones=(n:number)=>analyzeMarketZones({userId:v,symbol:"EURUSD",timeframe:"M5",language:"en",historicalCandles:candles.slice(-n)});
  const oldCalls=calls;assert.equal((await paid(()=>zones(10))).status,422);assert.equal(calls,oldCalls);
  output={aiSummary:"This is an educational chart review. Check risk and context."};
  const a=await ok(()=>zones(70));assert.equal(a.marketDataProviderConfigured,false);
  const old=await cost(v);output=null;const b=await ok(()=>zones(70));assert.deepEqual(a.zones,b.zones);assert.equal(await cost(v),old);
  console.log("26 historical candles, fallback and no charge");
  output={overallBias:"NEUTRAL",confidence:0.5,summary:"mock",marketStructure:"test",trendAnalysis:"test",momentumAnalysis:"test",volatilityAnalysis:"test",bullishScenario:"test",bearishScenario:"test",neutralScenario:"test"};
  const scan=(rows:typeof candles,timeframe="M5")=>analyzeMarket({userId:v,symbol:"EURUSD",timeframe},async()=>rows);
  assert.equal((await ok(()=>scan(candles))).analysis.overallBias,"NEUTRAL");
  assert.equal((await paid(()=>scan(candles,"bad"))).status,422);
  assert.equal((await paid(()=>scan(candles.map(x=>({...x,time:"2001-01-01T00:00:00Z"}))))).status,422);
  console.log("40 synthetic scanner feed, stale rejection");
  await jobs();await budgets();
}

const hour = 3_600_000;
const base = Date.parse("2024-06-01T00:00:00Z");
const instrument: Instrument = {
  contractSize: 10,
  tickSize: 1,
  pointSize: 0.1,
  pipSize: 0.01,
  volumeMin: 1,
  volumeMax: 10,
  volumeStep: 1,
  quoteCurrency: "USD",
};
const rules: Rules = {
  schemaVersion: 1,
  market: "crypto",
  symbol: "BTC-USD",
  timeframe: "H1",
  startDate: "2024-06-01",
  endDate: "2024-06-01",
  outOfSample: null,
  dataSource: { kind: "csv", filename: "fixture.csv", offsetMinutes: 0 },
  instrument,
  initialCapital: 1000,
  accountCurrency: "USD",
  priceBasis: "mid",
  quoteToAccountRate: null,
  commission: 1,
  spread: 2,
  slippage: 1,
  originalText: "Cross above 101",
  detectedLanguage: "English",
  timezone: "UTC",
  session: null,
  customMarketHours: null,
  marketClosures: [],
  indicators: [],
  longEntry: [[{ left: { type: "close" }, operator: "crossesAbove", right: { type: "value", value: 101 } }]],
  shortEntry: [],
  exitRules: { long: [], short: [] },
  stopLoss: { unit: "tick", value: 4 },
  takeProfit: { unit: "R", value: 2 },
  positionSizing: { type: "fixedLots", value: 2 },
  entryTiming: "nextOpenAfterClose",
  orderType: "market",
  maxTradesPerDay: 10,
  maxConcurrentPositions: 1,
  allowSameOpenReentry: true,
  assumptions: [],
  unresolvedQuestions: [],
  unsupportedConcepts: [],
};

function bar(
  index: number,
  open: number,
  close = open,
  high = Math.max(open, close),
  low = Math.min(open, close),
  interval = hour,
) {
  const openTime = base + index * interval;
  return { time: new Date(openTime).toISOString(), open, high, low, close };
}

const sample = [bar(0, 100), bar(1, 100, 102), bar(2, 102, 104, 105, 102), bar(3, 104, 108, 108, 103)];


async function jobs(){
  const model=fromSimulation(rules);
  for(const slug of ["COACH_365D","FULL_PATH_365D"]){
    const id=await user(slug);
    await db.aiBacktestJob.updateMany({where:{status:"queued"},data:{status:"cancelled"}});
    output=model;
    const job=await compose(id,{text:"Cross above 101 on BTC hourly, four tick stop"});
    await processNextBacktestJob();
    const done=await db.aiBacktestJob.findUniqueOrThrow({where:{id:job.id}});
    assert.equal(done.status,"completed",String(done.error));
    const book=await savePlaybook(id,{jobId:job.id,mode:"new",name:"Cross",templateIds:[],createChecklist:false,checklistTitle:"",items:[],confirmed:true});
    const revise=()=>compose(id,{text:"Adjust exit to three R",bookId:book.id,version:book.version});
    if(slug.startsWith("COACH"))await assert.rejects(revise,/advanced/);
    else await revise();
  }
  console.log("15 28 mock worker, playbook commit and revision gate");
  const id=await user();
  const add=(i:number)=>compose(id,{text:"Rule above "+i});
  const first=await add(1);assert.equal((await add(1)).id,first.id);
  await add(2);await add(3);await assert.rejects(add(4),/existing/);
  const finish=()=>db.aiBacktestJob.updateMany({where:{userId:id},data:{status:"completed"}});
  await finish();await add(4);await add(5);await assert.rejects(add(6),/minute/);
  await db.aiBacktestJob.update({where:{id:first.id},data:{createdAt:new Date(Date.now()-61000)}});
  await add(6);await finish();console.log("46 47 three concurrent, five per minute, duplicate and reset");
  const x=validateExtraction(JSON.stringify(model.extraction));
  const result=runBacktest(sample,{...rules,...x,stopLoss:rules.stopLoss,positionSizing:rules.positionSizing},instrument,1,base,base+4*hour);
  assert.equal(result.trades.length,1);
  const report=()=>explainResult({language:"en",currency:"USD",main:result,evaluation:null,assumptions:[],coverage:{source:"csv",testBars:4,warmupBars:0,fixedConversion:false}},{userId:id,feature:"Backtest Report"});
  output={observation:"Fake 3333",risk:"Small sample",evidence:["count","net"],experiment:"none"};
  const res=await ok(report);assert.match(res.text,/count = 1/);assert.ok(!res.text.includes("3333"));
  output={};assert.equal((await paid(report)).status,422);console.log("31 43 simulation, verified evidence and bad report");
}
async function budgets(){
  const original=await settings(),config=original.config;
  const save=(c:CostConfig)=>db.$executeRaw`INSERT INTO "AiCostPolicy"(config,actor,reason,proposal) VALUES (${JSON.stringify(c)}::jsonb,'lab','offline controls',${JSON.stringify(original.proposal)}::jsonb)`;
  const uid=await user(),v=await user();
  const send=(userId:string,model=sol)=>claimAiRequest({userId,feature:"AI Coach",meter:{key:randomUUID(),model,temporary:false,hold:0.01,input:5000,output:800,images:1}});
  try{
    await assert.rejects(send(uid,"unpriced"));
    for(const change of [{paused:true},{maxInput:4999},{maxOutput:799},{maxImages:0},{featureBudgets:{"AI Coach":{dayUsd:0,monthUsd:null}}},{featureBudgets:{"AI Coach":{dayUsd:null,monthUsd:0}}}]){
      await save({...config,...change});await assert.rejects(send(uid));
    }
    assert.equal((await readAiAllowance(uid)).used,0);
    await db.aiUsageEvent.updateMany({where:{status:"PENDING"},data:{status:"FAILED"}});
    await save({...config,dayUsd:5,monthUsd:100,concurrent:1,perUserConcurrent:1});
    const race=await Promise.allSettled([send(uid),send(v),send(uid),send(v)]);
    const winners=race.filter(r=>r.status==="fulfilled");assert.equal(winners.length,1);
    await settle(db,winners[0].value,true);await settle(db,await send(v),true);
    for(const p of [50,75,90,100])assert.equal(budgetThreshold(100,p),p);
    assert.equal(budgetThreshold(100,89,[50,90]),50);
    console.log("Budget safeguards: paused, unknown model, input/output/image ceilings, per feature caps, 4-way race and thresholds");
  }finally{await save(config);}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
