import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import db from "../src/lib/prisma";
import {startRun} from "../src/lib/checklists/repository";
import {linkTrade} from "../src/lib/checklists/link-trade";
import {completeTradeReview} from "../src/lib/journal/review-requirements";
import {analyticsTradeInclude,buildTradeAnalytics} from "../src/lib/analytics/tradeAnalytics";
import {buildJournalReport,journalReportToCsv} from "../src/lib/reports/journal-report";
import {normalizeJBlankedEvent,fetchWeeklyEconomicCalendar} from "../src/lib/news/jblanked-calendar";
import {weekStart,joinWeek,standings} from "../src/server/weekly-challenge";

async function person(){
  const plan=await db.plan.findUniqueOrThrow({where:{slug:"FULL_PATH_30D"}});
  const {id:userId}=await db.user.create({data:{name:"Offline",email:randomUUID()+"@example.invalid",emailVerified:true,
    subscriptions:{create:{status:"ACTIVE",startedAt:new Date(Date.now()-30000),expiresAt:new Date(Date.now()+86400000),planId:plan.id}}}});
  const {id:accountId}=await db.tradingAccount.create({data:{userId,name:"first",ingestionMode:"DIRECT_MT5"}});
  const {id:connectionId}=await db.mt5DirectConnection.create({data:{userId,accountId,login:randomUUID(),server:"mock",historyStartAt:new Date(),status:"ACTIVE",lastSyncAt:new Date()}});
  return {userId,accountId,connectionId};
}
async function main(){
  process.env.TZ="UTC";
  assert.equal(process.env.DATABASE_URL,"postgresql://lab@127.0.0.1:55438/inguardy_credits_history_r1");
  assert.equal(process.env.DATABASE_URL,process.env.DIRECT_URL);
  global.fetch=async()=>{throw Error("offline")};
  const a=await person(),b=await person(),{userId,accountId}=a;
  const second=await db.tradingAccount.create({data:{userId,name:"second"}});
  await db.tradingAccount.update({where:{id:second.id,userId},data:{name:"Renamed"}});
  const book=await db.playbookStrategy.create({data:{userId,name:"Sample",entryRules:"Check signal"}});
  for(const stage of ["BEFORE","DURING","AFTER"]){
    const t=await db.checklistTemplate.create({data:{userId,title:stage,items:{create:{title:stage+" v1",isRequired:true}}}});
    await db.playbookChecklistLink.create({data:{strategyId:book.id,checklistTemplateId:t.id,stage}});
  }
  const input={userId,accountId,symbol:"EURUSD",direction:"BUY" as const,timeframe:"M5",session:"London",playbookId:book.id};
  const run=await startRun(userId,input);assert.ok(run);
  const trade=await db.trade.create({data:{...input,openedAt:new Date(),emotion:"anxious"}});
  const tradeId=trade.id,where={id:tradeId};
  assert.equal((await completeTradeReview(db,userId,tradeId)).ok,false);
  await db.checklistRun.update({where:{id:run.id},data:{outcome:"SAVED",completed:true,checkedAt:new Date(Date.now()-1000)}});
  await db.checklistTemplate.updateMany({where:{userId},data:{version:2,title:"Changed"}});
  await db.$transaction(tx=>linkTrade(tx,userId,tradeId,run.id,run.revision,"Sample"));
  const checks=await db.tradeChecklist.findMany({where:{tradeId},include:{answers:true}});
  assert.equal(checks.length,2);
  for(const stage of ["DURING","AFTER"]){
    if(stage==="AFTER")await db.trade.update({where,data:{status:"CLOSED",closedAt:new Date(),profitLoss:0,emotion:"focused",mistake:"late"}});
    const check=checks.find(x=>x.stage===stage)!;
    assert.equal(check.templateVersion,1);assert.equal(check.answers[0].titleSnapshot,stage+" v1");
    await db.tradeChecklistAnswer.update({where:{id:check.answers[0].id},data:{checked:true,answeredAt:new Date()}});
    assert.equal((await completeTradeReview(db,userId,tradeId)).ok,stage==="AFTER");
  }
  assert.equal((await db.trade.findUniqueOrThrow({where})).reviewStatus,"REVIEWED");
  await assert.rejects(completeTradeReview(db,b.userId,tradeId));
  console.log("10 11 12 17 18 20 edit, stages, snapshot and persistent review");
  for(const [i,h] of [6,7,12,13,20,21].entries()){
    const date=new Date(Date.UTC(2026,2,29,h,i%2?0:59));
    await db.trade.create({data:{userId,accountId,symbol:"LAB",setup:"Alpha",direction:"BUY",status:"CLOSED",openedAt:date,closedAt:date,profitLoss:[20,-10,0][i%3],rr:[2,null,1][i%3]}});
  }
  const rows=await db.trade.findMany({where:{userId,symbol:"LAB"},include:analyticsTradeInclude});
  const results=buildTradeAnalytics(rows);
  assert.equal(results.overview.winRate,33.3);assert.equal(results.overview.profitFactor,2);
  assert.deepEqual(results.bySession.map(r=>r.totalTrades),[1,2,2,1]);
  const report=await buildJournalReport(userId,{accountId,symbol:"LAB",direction:"BUY",strategy:"Alpha",dateRange:"custom",dateFrom:"2026-03-29",dateTo:"2026-03-29"});
  assert.equal(report.summary.averageRR,1.5);assert.equal(report.recentTrades.length,6);
  assert.match(journalReportToCsv(report),/Insufficient Data/);
  const empty=await buildJournalReport(userId,{accountId:second.id,dateRange:"all"});
  assert.equal(empty.summary.averageRR,null);assert.equal(empty.summary.profitFactor,null);
  assert.equal(empty.recentTrades.length,0);
  console.log("50 51 52 53 55 56 UTC boundaries, report filters and CSV");
  const current=weekStart(new Date()),date=new Date(+current+60000);
  for(const {userId,accountId,connectionId} of [a,b]){
    assert.ok(await joinWeek(userId,accountId,current));
    await db.dailyJournal.create({data:{userId,date:current,status:"COMPLETED",completedAt:date}});
    await db.mt5BrokerDeal.create({data:{connectionId,accountId,externalDealId:randomUUID(),externalPositionId:"lab",symbol:"TEST",dealType:1,entryType:1,volume:1,price:1,executedAt:date}});
  }
  const board=await standings(userId,current,new Date());
  const me=board.find(x=>x.mine)!;assert.equal(me.score,1);assert.ok(board.filter(x=>x.place===me.place).length>=2);
  assert.ok(!JSON.stringify(board).includes(userId));assert.equal((await standings(userId,current,new Date())).find(x=>x.mine)?.alias,me.alias);
  await db.mt5DirectConnection.update({where:{id:b.connectionId},data:{enabled:false}});
  assert.equal((await standings(userId,current,new Date())).length,board.length-1);
  const event=normalizeJBlankedEvent({Date:"2026.03.29 23:15:00",Currency:"usd",Name:"Fixture"});
  assert.equal(event?.eventTime.toISOString(),"2026-03-29T23:15:00.000Z");
  assert.match(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Istanbul",hour:"2-digit",minute:"2-digit"}).format(event!.eventTime),/02:15/);
  await assert.rejects(fetchWeeklyEconomicCalendar());
  console.log("41 58 calendar offline, time zones, ties, anonymity and invalid account");
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
