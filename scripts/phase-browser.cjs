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
  const text=JSON.stringify(String(init?.body).includes("weekly")?{strategyRead:"Mock weekly review",score:71,questions:["Review?"]}:{setupSummary:0,riskWarnings:0,missingConfirmations:1,emotionalRisk:0,strategyCompliance:0,suggestedReview:0,questionsBeforeEntry:1});
  return Response.json({status:"completed",model:"gpt-6.2-sol",usage:{input_tokens:100,output_tokens:100},output:[{type:"message",content:[{type:"output_text",text}]}]});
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
  const data={draftId:draft.id,tradeId:trade.id};
  await expectStatus(await other.api.patch(start,{data}),404);
  await expectStatus(await api.patch(start,{data}),200);
  await p.reload({waitUntil:"domcontentloaded"});await p.getByText("Pre-trade reviews",{exact:true}).waitFor();
  assert.equal(await db.tradeScreenshot.count({where:{userId}}),3);
  console.log("9 24 upload, isolation, drop, paste, delete and draft link",width);
  return {userId,page:p,api,other};
}
async function run(){
  const next=require("next")({dev:false,hostname:"127.0.0.1",port:3198});
  await next.prepare();
  const handle=next.getRequestHandler();
  const server=require("http").createServer((req,res)=>handle(req,res));
  await new Promise(resolve=>server.listen(3198,"127.0.0.1",resolve));
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try{for(const width of [1440,390])await flow(browser,width);}
  catch(e){
    for(const ctx of browser.contexts())for(const p of ctx.pages())if(p.url().includes("journal"))console.log((await p.locator("body").innerText()).slice(850,1880));
    throw e;
  }finally{await browser.close();server.close();await next.close();}
}
run().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
