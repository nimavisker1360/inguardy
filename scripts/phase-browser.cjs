// Run from an isolated Next production build, with only the disposable DB and a local session secret.
const assert=require("node:assert/strict"),{randomUUID,createHmac}=require("node:crypto");
const {chromium}=require("playwright-core"),sharp=require("sharp");
const db=new (require("@prisma/client").PrismaClient)();
const base="http://127.0.0.1:3198";
assert.equal(process.env.DATABASE_URL,"postgresql://lab@127.0.0.1:55438/inguardy_credits_history_r1");
assert.equal(process.env.BETTER_AUTH_URL,base);
assert.equal(process.env.DIRECT_URL,process.env.DATABASE_URL);
assert.ok(!require("node:fs").existsSync(".env"));
const realFetch=global.fetch;
global.fetch=async (input,init)=>{
  const u=new URL(typeof input==="string"?input:input.url||input.href);
  if(u.origin===base)return realFetch(input,init);
  if(u.hostname!=="api.openai.com") throw Error("Offline test");
  const body=JSON.parse(init.body);
  const text=body.text?.format ? JSON.stringify(String(init.body).includes("weekly")?{verdict:{status:"profitable",summary:"Check the sample."},strategyRead:"Mock weekly review",score:71,questions:["Review?"]}:{setupSummary:0,riskWarnings:0,missingConfirmations:1,emotionalRisk:0,strategyCompliance:0,suggestedReview:0,questionsBeforeEntry:1}) : "Review the journal before making a decision.";
  return Response.json({status:"completed",model:body.model,usage:{input_tokens:100,output_tokens:100,total_tokens:200},output:[{type:"message",content:[{type:"output_text",text}]}]});
};
process.env.OPENAI_API_KEY="mock";
async function fixture(browser,width,slug="FULL_PATH_365D",role="USER"){
  const token=randomUUID(),expiresAt=new Date(Date.now()+3600000);
  const plan=await db.plan.findUniqueOrThrow({where:{slug}});
  const user=await db.user.create({data:{name:"Test Learner",email:token+"@example.invalid",role,emailVerified:true,accountSetupPromptHandledAt:new Date(),
    sessions:{create:{token,expiresAt}},subscriptions:{create:{planId:plan.id,status:"ACTIVE",startedAt:new Date(Date.now()-60000),expiresAt}}}});
  const signature=createHmac("sha256",process.env.BETTER_AUTH_SECRET).update(token).digest("base64");
  const ctx=await browser.newContext({baseURL:base,viewport:{width,height:920}});
  await ctx.addCookies([{url:base,name:"better-auth.session_token",value:encodeURIComponent(token+"."+signature)}]);
  await ctx.route("**/*",route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  page.on("response",async r=>{if(r.url().includes("pre-trade")&&r.status()>=400)console.log("request",r.status(),(await r.text()).slice(0,180));});
  page.on("pageerror",e=>console.log("browser error",e.message.slice(0,180)));
  return {page,api:ctx.request,userId:user.id};
}
const image=async format=>({name:"lab."+format,mimeType:"image/"+format,buffer:await sharp({create:{width:320,height:190,channels:3,background:"#166088"}})[format]().toBuffer()});
const expectStatus=async(res,status)=>{if(res.status()!==status)throw Error(res.url()+" "+res.status()+" expected "+status+" "+(await res.text()).slice(0,140));};
async function flow(browser,width){
  const {userId,page:p,api}=await fixture(browser,width),other=await fixture(browser,width,"COACH_365D");
  const account=await db.tradingAccount.create({data:{userId,name:"Lab account",balance:10000,symbolSpecifications:{create:{symbol:"LAB",tickSize:1,tickValue:10}}}});
  const start="/api/journal/pre-trade";
  await expectStatus(await api.get(start),200);
  await p.goto("/journal?accountId="+account.id,{waitUntil:"domcontentloaded",timeout:40000});
  console.log("opened",width,p.url(),(await p.title()).slice(0,40));
  await p.getByText("AI Pre-Trade Analysis",{exact:true}).first().click();
  const form=p.locator("form").filter({hasText:"Calculate risk"});
  await form.locator("[name=accountId]").selectOption(account.id);
  for(const [name,value] of Object.entries({symbol:"LAB",entry:100,stop:95,target:110,size:2,risk:1}))
    await form.locator("[name="+name+"]").fill(String(value));
  await form.getByText("Calculate risk").click();
  await p.getByText("Potential Profit",{exact:true}).first().waitFor();
  await form.locator("[type=file]").setInputFiles(await image("png"));
  await form.getByText("Save draft").click();await p.getByText("Draft saved",{exact:true}).waitFor();
  const draft=await db.preTradeDraft.findFirstOrThrow({where:{userId}});
  assert.equal(draft.metrics.riskReward,2);assert.ok(draft.chartId);
  assert.equal(await db.aiUsageEvent.count({where:{userId}}),0);
  assert.equal(await db.trade.count({where:{userId}}),0);
  await form.getByText("Analyze with AI and save").click();
  await p.getByText("Questions Before Entry",{exact:true}).first().waitFor();
  assert.equal(await db.aiUsageEvent.count({where:{userId,status:"SUCCESS"}}),1);
  console.log("standalone risk, private draft and mock coach",width);
  const add=p.locator("#new-trade");await add.locator("summary").first().click();
  await add.locator("button").first().click();
  for(const [name,v] of Object.entries({symbol:"LAB",entryPrice:"100",lotSize:"2",entryTime:"2026-12-17T12:30"}))await add.locator("[name="+name+"]").first().fill(v);
  await add.locator("input[accept*='image/png']").first().setInputFiles(await image("jpeg"));
  await add.getByLabel("Trade stage").selectOption("DURING");await add.getByLabel("Image Notes").fill("private notes");
  await add.locator("form").filter({hasText:"Upload Screenshot"}).locator("[type=submit]").click();
  await p.waitForURL(/\/journal\/[^/?]+/,{timeout:30000});
  const trade=await db.trade.findFirstOrThrow({where:{userId}});
  const shot=await db.tradeScreenshot.findFirstOrThrow({where:{userId,tradeId:trade.id}});
  assert.equal(shot.notes,"private notes");
  const url="/api/journal/trades/"+trade.id+"/screenshots",del="/api/trade-screenshots/"+shot.id;
  const own=await api.get(shot.url);await expectStatus(own,200);
  assert.match(own.headers()["cache-control"],/no-store/);
  await expectStatus(await other.api.get(shot.url),404);
  await expectStatus(await other.api.delete(del),404);
  const file=await image("webp");
  await expectStatus(await other.api.post(url,{multipart:{type:"AFTER",file}}),404);
  await expectStatus(await api.post(url,{multipart:{type:"AFTER",file:{...file,buffer:Buffer.from("not an image")}}}),400);
  await expectStatus(await api.post(url,{multipart:{type:"AFTER",file:{...file,mimeType:"image/png"}}}),400);
  await expectStatus(await api.post(url,{multipart:{type:"AFTER",file:{...file,buffer:Buffer.alloc(8500000)}}}),400);
  await p.getByRole("button",{name:"Fullscreen preview DURING"}).click();
  await p.getByText("Close preview",{exact:true}).filter({visible:true}).first().click();
  const picker=p.locator("div[tabindex='0']").filter({hasText:"Drop or paste here"}).last();
  for(const kind of ["drop","paste"]){
    await picker.evaluate((el,{kind,bytes})=>{
      const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],"lab.webp",{type:"image/webp"}));
      el.dispatchEvent(kind==="drop"?new DragEvent("drop",{dataTransfer:dt,bubbles:true}):new ClipboardEvent("paste",{clipboardData:dt,bubbles:true}));
    },{kind,bytes:Array.from(file.buffer)});
    await p.getByLabel("Trade stage").selectOption(kind==="drop"?"BEFORE":"AFTER");
    await p.getByText("Save screenshot",{exact:true}).click();
    await p.getByText("Save screenshot",{exact:true}).waitFor({state:"detached"});
  }
  assert.equal(await db.tradeScreenshot.count({where:{userId}}),3);
  p.once("dialog",d=>d.accept());await p.getByText("Delete screenshot",{exact:true}).first().click();
  await p.getByText("private notes",{exact:true}).waitFor({state:"detached"});
  await expectStatus(await api.get(shot.url),404);
  assert.equal(await db.aiUsageEvent.count({where:{userId}}),1);
  const coachDraft=await db.preTradeDraft.findFirstOrThrow({where:{userId,id:{not:draft.id}}});
  const remove=start+"?id="+coachDraft.id;
  await expectStatus(await other.api.delete(remove),404);
  await expectStatus(await api.delete(remove),200);
  await expectStatus(await api.get("/api/journal/charts/"+coachDraft.chartId),404);
  const data={draftId:draft.id,tradeId:trade.id};
  await expectStatus(await other.api.patch(start,{data}),404);
  await expectStatus(await api.patch(start,{data}),200);
  await p.reload({waitUntil:"domcontentloaded"});await p.getByText("Pre-trade reviews",{exact:true}).waitFor();
  assert.equal(await db.tradeScreenshot.count({where:{userId}}),3);
  console.log("9 24 upload, isolation, drop, paste, delete and draft link",width);
  return {userId,page:p,api,other};
}
async function extended(browser,width) {
  const {userId,page:p,api}=await fixture(browser,width);
  const goto=path=>p.goto(path,{waitUntil:"domcontentloaded",timeout:40000});
  const certificate="/dashboard/academy/certificate";
  await goto(certificate);
  await p.getByText("Full Path certificate",{exact:true}).waitFor();
  const slugs=["foundations-of-trading","inguardy-technical-analysis"];
  for(const [i,slug] of slugs.entries()){
    const names={titleEn:slug,titleFa:slug};
    const course=await db.academyCourse.upsert({where:{slug},create:{...names,id:slug,slug,placementPolicy:"OPTIONAL"},update:{}});
    const lesson=await db.academyLesson.upsert({where:{id:"test"+i},create:{id:"test"+i,...names,courseId:course.id,published:true,position:9000+i},update:{}});
    await db.academyProgress.create({data:{lessonId:lesson.id,userId,...(i?{completedAt:new Date(),access:"OPEN"}:{access:"EXEMPT"})}});
    if(i)await db.academyEnrollment.create({data:{userId,courseId:course.id,startLessonId:lesson.id,finishedAt:new Date(),placementScore:90,rulesRevision:1}});
  }
  await goto(certificate);
  const card=p.locator("#path-certificate");await card.waitFor();
  assert.match(await card.innerText(),/Test Learner/i);
  const course=await db.academyCourse.findUniqueOrThrow({where:{slug:slugs[1]}});
  await p.emulateMedia({media:"print"});await card.waitFor();
  assert.ok((await p.pdf({landscape:true})).length>1000);
  await p.emulateMedia({media:"screen"});
  const question={prompt:{en:"Check",fa:""},options:["A","B","C","D"].map(en=>({en,fa:""})),correctIndex:0,explanation:{en:"Example",fa:""}};
  await db.academyCourse.update({where:{id:course.id},data:{finalExam:{questions:[question],passPercent:80,retry:true}}});
  try{
    const record=(passed)=>db.academyFinalAttempt.create({data:{userId,courseId:course.id,requestId:randomUUID(),revision:1,passed,score:passed?100:0}});
    await record(false);await goto(certificate);await p.getByText("Full Path certificate",{exact:true}).waitFor();
    await record(true);await goto(certificate);await card.waitFor();
  }finally{
    await db.academyCourse.update({where:{id:course.id},data:{finalExam:require("@prisma/client").Prisma.DbNull}});
  }
  const extra=await db.academyLesson.upsert({where:{position:10000+width},create:{titleEn:"Extension",titleFa:"Extension",courseId:course.id,published:true,position:10000+width},update:{published:true}});
  await goto(certificate);await p.getByText("Full Path certificate",{exact:true}).waitFor();
  await db.academyLesson.update({where:{id:extra.id},data:{published:false}});
  await goto(certificate);await card.waitFor();
  console.log("71 72 pending, exemption, completion and new content",width);
  const weekly="/api/journal/analytics/weekly-report?dateFrom=2026-03-23&dateTo=";
  const sample=async end=>{const res=await api.post(weekly+end);await expectStatus(res,200);return res.json();};
  const account=await db.tradingAccount.create({data:{userId,name:"Journal"}});
  const day=new Date("2026-03-25T14:00:00Z"),trade={userId,accountId:account.id,symbol:"TEST",direction:"SELL",status:"CLOSED",openedAt:day,closedAt:day,profitLoss:20,commission:0,entryPrice:100,lotSize:1};
  await db.trade.createMany({data:Array.from({length:19},(_,i)=>({...trade,openedAt:new Date(+day-(i+1)*60000)}))});
  await expectStatus(await api.post(weekly+"2026-03-29"),422);
  assert.equal((await (await api.get(weekly+"2026-03-29")).json()).ready,false);
  await db.trade.create({data:trade});
  assert.equal((await sample("2026-03-28")).ready,false);
  assert.equal((await sample("2099-03-29")).ready,false);
  assert.equal(await db.aiUsageEvent.count({where:{userId}}),0);
  const complete=await sample("2026-03-29");assert.equal(complete.ready,true);assert.equal(complete.source,"ai");
  const across=new Date("2026-03-29T23:59:59Z");
  await db.trade.create({data:{...trade,openedAt:across,closedAt:new Date(+across+2000),profitLoss:-9}});
  const calendar=await api.get("/api/journal/calendar?month=3&year=2026");
  await expectStatus(calendar,200);
  const days=(await calendar.json()).days;
  assert.equal(days.find(d=>d.totalPnL===-9).date,"2026-03-29");
  const result=days.find(x=>x.totalTrades===20);
  assert.equal(result.profitFactor,null);assert.equal(result.totalPnL,400);
  console.log("29 54 weekly and calendar",width);
  const js="**/embed-widget-advanced-chart.js";
  await p.route(js,route=>route.fulfill({contentType:"text/javascript",body:"document.body.dataset.symbol=JSON.parse(document.currentScript.textContent).symbol"}));
  await goto("/dashboard/market-radar");
  await p.waitForFunction(()=>document.body.dataset.symbol==="OANDA:XAUUSD",null,{timeout:12000});
  const menu=p.locator("select").filter({has:p.locator('option[value="OANDA:XAUUSD"]')}).first();
  const [selected]=await menu.selectOption({index:1});
  await p.waitForFunction(s=>document.body.dataset.symbol===s,selected);
  await p.unroute(js);
  await menu.selectOption({index:0});
  await p.getByText(/Chart unavailable/).first().waitFor();
  console.log("42 mock chart symbol and outage",width);
}
async function behavior(browser,width,slug){
  const {userId,page,api}=await fixture(browser,width,slug);
  const advanced=slug.startsWith("FULL");
  const account=await db.tradingAccount.create({data:{userId,name:"Review"}});
  const trade=await db.trade.create({data:{userId,accountId:account.id,symbol:"EURUSD",direction:"BUY",profitLoss:30,openedAt:new Date(),closedAt:new Date(),status:"CLOSED"}});
  for(const emotionAfter of ["anxious","focused"]){
    const payload={emotionBefore:"calm",emotionAfter,mistakeTag:"late",lessonLearned:"Confirm",personalNote:"journal",entryReason:"plan",confidenceScore:4,followedPlan:"partially"};
    const res=await api.patch("/api/journal/trades/"+trade.id+"/psychology",{data:payload});
    await expectStatus(res,200);assert.ok((await res.text()).includes(emotionAfter));
  }
  const url="/api/journal/analytics/discipline";
  const before=await api.get(url);await expectStatus(before,200);
  const current=await before.json();
  assert.equal(current.policy.version,1);
  const settings={weights:{strategy:10,risk:40,preTrade:25,psychology:25},criticalCap:70,minimum:45};
  const data={action:"policy",settings,version:1};
  await expectStatus(await api.post(url,{data}),advanced?200:403);
  const after=await (await api.get(url)).json();
  assert.deepEqual(after.policy.weights,advanced?settings.weights:current.policy.weights);
  await expectStatus(await api.get(url+"?archive=0"),advanced?200:403);
  await expectStatus(await api.get(url+"?simulation="+randomUUID()+"&book=missing"),advanced?404:403);
  if(advanced)await expectStatus(await api.post(url,{data}),409);
  await page.goto("/journal/analytics/discipline",{waitUntil:"domcontentloaded"});
  await page.getByText("Trading Discipline",{exact:true}).first().waitFor();
  await page.getByRole("button",{name:"Discipline",exact:true}).first().click();
  await page.getByText(/Scoring policy v|Basic scoring/).first().waitFor();
  assert.equal(await page.getByRole("button",{name:"Weekly Report",exact:true}).count(),advanced?1:0);
  if(!advanced){
    const day=new Date("2026-03-24T12:00:00Z");
    let seq=0;
    const add=()=>db.trade.create({data:{userId,accountId:account.id,symbol:"TEST",direction:"SELL",status:"CLOSED",openedAt:new Date(+day-(++seq)*60000),closedAt:day,profitLoss:10,commission:0,entryPrice:100,lotSize:1}});
    await Promise.all(Array.from({length:19},add));
    const week=async()=>{const res=await api.post("/api/journal/analytics/weekly-report?dateFrom=2026-03-23&dateTo=2026-03-29");await expectStatus(res,200);return res.json()};
    await expectStatus(await api.post("/api/journal/analytics/weekly-report?dateFrom=2026-03-23&dateTo=2026-03-29"),422);
    assert.equal((await (await api.get("/api/journal/analytics/weekly-report?dateFrom=2026-03-23&dateTo=2026-03-29")).json()).ready,false);await add();
    const done=await week();assert.equal(done.source,"ai");assert.deepEqual(done.questions,[]);
  }
  console.log("12 27 60 psychology edits, weights, simulation, history",slug,width,"weekly controls",await page.getByRole("button",{name:"Weekly Report",exact:true}).count());
}
async function controls(browser){
  const {api,page}=await fixture(browser,1440,"FULL_PATH_365D","ADMIN");
  const ordinary=await fixture(browser,390),url="/api/admin/ai-usage/costs";
  const current=async()=>{const res=await api.get(url);await expectStatus(res,200);return res.json()};
  const initial=await current();
  await expectStatus(await ordinary.api.get(url),403);
  await page.goto("/admin/ai-usage",{waitUntil:"domcontentloaded"});
  await page.getByText(/Max input tokens/).first().waitFor();
  const simulation="/api/admin/ai-usage/simulate";
  const sample={prompt:"Summarize today's journal",sku:"COACH_30D"};
  await expectStatus(await ordinary.api.post(simulation,{headers:{origin:base},data:sample}),403);
  await expectStatus(await api.post(simulation,{headers:{origin:base},data:{...sample,model:"gpt-6.3-astra"}}),400);
  const simulator=page.locator("section").filter({has:page.getByRole("heading",{name:"AI Routing Simulator"})}).last();
  const usage=await db.aiUsageEvent.count();
  for(const [prompt,model,width] of [
    ["تعداد معاملات امروز من چقدر است؟","LOCAL",390],
    [sample.prompt,"gpt-6-luna",1440],
    ["Bu hafta neden kaybettim?","gpt-6.2-sol",390],
    // Volume alone no longer forces escalation in v4. Causal attribution still does.
    ["Compare 100 trades by behavior","gpt-6.2-sol",1440],
    ["Analyze deeply how fear caused my losses","gpt-6.3-astra",1440],
  ]){
    await page.setViewportSize({width,height:920});
    await page.getByText("Shadow decisions",{exact:true}).waitFor();
    await page.getByLabel("Minimum score · advanced").waitFor();
    await page.getByLabel("AI Assistant GPT-6 Luna simple",{exact:true}).waitFor();
    await simulator.getByLabel("Sample request").fill(prompt);
    await simulator.getByRole("button",{name:"Simulate route"}).click();
    await simulator.getByText(model,{exact:true}).first().waitFor();
    assert.equal(await simulator.evaluate(s=>s.scrollWidth<=s.clientWidth+1),true);
  }
  assert.equal(await db.aiUsageEvent.count(),usage);
  console.log("PASS routing simulator, admin gate, tamper, four tiers, two widths and no ledger writes");
  const send=(baseId,config)=>api.post(url,{headers:{origin:base},data:{base:baseId,config,reason:"Disposable lab switch exercise",confirm:true}});
  const config={...initial.book.config,paused:true,dayUsd:5,monthUsd:100,thresholds:[50,75,90,100],perUserConcurrent:1,concurrent:3,maxImages:0,maxInput:24000,maxOutput:1500,userDayUsd:1,userMonthUsd:4,featureBudgets:{"AI Coach":{dayUsd:2,monthUsd:20}}};
  await expectStatus(await send(initial.book.revision,{...config,thresholds:[20]}),400);
  for (const invalid of [
    {complexity:{standard:85,advanced:60}},
    {matrix:{"AI Assistant":{"gpt-6-luna":{simple:0}}}},
    {allowedModels:{"AI Assistant":["unknown"]}},
    {allowedModels:{"AI Assistant":[]}}
  ]) await expectStatus(await send(initial.book.revision,{...config,...invalid}),400);
  await expectStatus(await send(initial.book.revision,config),200);
  try{
    await expectStatus(await send(initial.book.revision,config),409);
    const state=await current();assert.ok(state.alerts.includes("Paid AI paused"));
    assert.deepEqual(state.audit.find(v=>v.revision===initial.book.revision).config,initial.book.config);
    await page.reload({waitUntil:"domcontentloaded"});
    await page.getByText("Change history",{exact:true}).first().click();
    await page.getByRole("button",{name:"Restore as draft"}).first().click();
    await page.getByText("Review the restored draft and confirm before saving.").first().waitFor();
    assert.equal((await current()).book.revision,state.book.revision);
    const account=await db.tradingAccount.create({data:{userId:ordinary.userId,name:"Pause fixture",currency:"USD",balance:10000}});
    const review=action=>ordinary.api.post("/api/journal/pre-trade",{multipart:{action,setup:JSON.stringify({symbol:"EURUSD",direction:"BUY",accountId:account.id,entry:1.1,stop:1.09,target:1.12})}});
    const blocked=await review("coach");await expectStatus(blocked,429);assert.equal((await blocked.json()).code,"paused");
    await expectStatus(await review("calculate"),200);await expectStatus(await review("draft"),201);
    assert.equal(await db.aiUsageEvent.count({where:{userId:ordinary.userId}}),0);
    console.log("Admin budget validation, revision conflict, paid pause, journal continuity, no debit");
  }finally{
    await expectStatus(await send((await current()).book.revision,initial.book.config),200);
  }
}
// Exercise the real HTTP boundary with a mock transport and a disposable user.
async function journalQuote(browser){
  const {api,userId}=await fixture(browser,390);
  const key=randomUUID(), url="/api/dashboard/ai-chat";
  const ask=(content,approvedCredits)=>api.post(url,{headers:{origin:base,"Idempotency-Key":key},data:{
    language:"en",timeZone:"America/New_York",messages:[{role:"user",content}],approvedCredits
  }});
  const count=()=>db.aiUsageEvent.count({where:{userId}});
  const enabled=process.env.AI_ROUTER_ENABLED;
  process.env.AI_ROUTER_ENABLED="true";
  try {
    const local=await ask("نرخ برد ۲۰ معامله آخر طلا در سشن لندن طی ماه گذشته");
    await expectStatus(local,200);
    assert.equal((await local.json()).meta.model,"LOCAL");
    const clarify=await ask("win rate last mysterious period");
    await expectStatus(clarify,200);
    assert.equal((await clarify.json()).meta.clarification,true);
    await expectStatus(await ask("Design a 30-day process plan with milestones."),403);
    const conflict=await ask("Statement Profit = $80, Ledger Profit = $40");
    await expectStatus(conflict,200);
    assert.equal((await conflict.json()).meta.integrity.status,"CONFLICTING_DATA");
    const q="Explain slippage in plain language.";
    await expectStatus(await ask(q,-1),400);
    const quote=await ask(q);
    await expectStatus(quote,428);
    const {credits}=await quote.json();
    assert.ok(Number.isInteger(credits)&&credits>0);
    await expectStatus(await ask(q,0),428);
    assert.equal(await count(),0);
    await expectStatus(await ask(q,credits),200);
    await expectStatus(await ask(q,credits),409);
    assert.equal(await count(),1);
    const [event]=await db.aiUsageEvent.findMany({where:{userId}});
    assert.equal(event.status,"SUCCESS");
    assert.equal(event.creditCost,credits);
    console.log("PASS local requests, clarification, HTTP quote, approval and replay");
  } finally {
    if(enabled==null)delete process.env.AI_ROUTER_ENABLED;
    else process.env.AI_ROUTER_ENABLED=enabled;
  }
}
async function run(){
  const next=require("next")({dev:false,hostname:"127.0.0.1",port:3198});
  await next.prepare();
  const handle=next.getRequestHandler();
  const server=require("http").createServer((req,res)=>handle(req,res));
  await new Promise(resolve=>server.listen(3198,"127.0.0.1",resolve));
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{await controls(browser);await journalQuote(browser);if(process.env.ADMIN_ONLY)return;for(const width of [1440,390]){for(const sku of ["COACH_365D","FULL_PATH_365D"])await behavior(browser,width,sku);if(!process.env.BEHAVIOR_ONLY){await extended(browser,width);await flow(browser,width);}}}
  catch(e){
    for(const ctx of browser.contexts())for(const p of ctx.pages())if(p.url().includes("journal"))console.log((await p.locator("body").innerText()).slice(850,1880));
    throw e;
  }finally{await browser.close();server.close();await next.close();}
}
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
