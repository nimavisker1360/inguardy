import {z} from "zod";
import prisma from "@/lib/prisma";
import {getCurrentUserId,unauthorizedResponse} from "@/lib/server-auth";
import {requireFeatureAccess,subscriptionAccessResponse} from "@/lib/subscription";
import {setupSchema} from "@/lib/pre-trade";
import {reviewSetup,coachSetup} from "@/server/ai/pre-trade";
import {integrityReply} from "@/server/ai/integrity-language";
import {aiQuotaResponse} from "@/server/ai/daily-quota";
import {billedRequest} from "@/server/ai/meter";
import {hasChartRoom,boundedForm,chartFile,chartRoot,InvalidChart} from "@/server/private-chart";

const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(req:Request){
  const userId=await getCurrentUserId();
  if(!userId) return unauthorizedResponse();
  const tradeId=new URL(req.url).searchParams.get("tradeId");
  const drafts=await prisma.preTradeDraft.findMany({where:{userId,...(tradeId?{tradeId}:{})},orderBy:{createdAt:"desc"},take:100});
  if(tradeId) return reply({drafts});
  const [accounts,books,trades]=await Promise.all([
    prisma.tradingAccount.findMany({where:{userId},select:{id:true,name:true,currency:true}}),
    prisma.playbookStrategy.findMany({where:{userId,archivedAt:null,isDraft:false},select:{id:true,name:true}}),
    prisma.trade.findMany({where:{userId,status:{not:"CANCELLED"}},orderBy:{createdAt:"desc"},take:100,
      select:{id:true,accountId:true,symbol:true,direction:true,createdAt:true}})
  ]);
  return reply({accounts,books,trades,drafts});
}

export async function POST(req:Request){
  const userId=await getCurrentUserId();
  if(!userId) return unauthorizedResponse();
  try{
    const form=await boundedForm(req);
    const action=z.enum(["calculate","draft","coach"]).parse(form.get("action"));
    const setup=setupSchema.parse(JSON.parse(String(form.get("setup"))));
    const metrics=await reviewSetup(userId,setup);
    if(!metrics) return reply({error:"Account or playbook unavailable"},404);
    if(action==="calculate") return reply({metrics});
    if(action==="coach" && metrics.integrity.status!=="VERIFIED")
      return reply({error:integrityReply(metrics.integrity,"en"),integrity:metrics.integrity},422);
    const file=form.get("file");
    const limit=file?(await requireFeatureAccess(userId,"screenshots")).limits.maxScreenshots:null;
    const bytes=file?await chartFile(file):null;
    const save=async (coaching?:Record<string,string>)=>{
      return prisma.$transaction(async tx=>{
      if(bytes && !await hasChartRoom(tx,userId,limit)) return reply({error:"Screenshot limit reached"},403);
      const draft=await tx.preTradeDraft.create({data:{
        user:{connect:{id:userId}},setup,metrics,coaching,
        chart:bytes?{create:{userId,bytes}}:undefined
      }});
      return reply({draft,metrics},201);
      });
    };
    if(action==="draft") return await save();
    await requireFeatureAccess(userId,"aiAnalysis");
    // Use a stable fingerprint without multipart boundaries or image bytes.
    const billing=new Request(req.url,{method:"POST",headers:req.headers.has("Idempotency-Key")?
      {"Idempotency-Key":req.headers.get("Idempotency-Key")!}:{},body:JSON.stringify(setup)});
    return await billedRequest(billing,async()=>{
      try {return await save(await coachSetup(userId,setup,metrics));}
      catch(e){return aiQuotaResponse(e)??reply({error:"Coaching unavailable. You can still calculate and save a draft."},502);}
    });
  }catch(e){
    return subscriptionAccessResponse(e) ?? (e instanceof InvalidChart?reply({error:e.message},400):
      e instanceof z.ZodError || e instanceof SyntaxError?reply({error:"Check your setup values"},400):reply({error:"Unable to save review"},500));
  }
}
export async function PATCH(req:Request){
  const userId=await getCurrentUserId();
  if(!userId) return unauthorizedResponse();
  const input=z.strictObject({draftId:z.string(),tradeId:z.string()}).safeParse(await req.json().catch(()=>null));
  if(!input.success) return reply({},400);
  const {draftId:id,tradeId}=input.data;
  const draft=await prisma.preTradeDraft.findFirst({where:{id,userId,tradeId:null}});
  if(!draft) return reply({},404);
  const s=setupSchema.parse(draft.setup);
  const trade=await prisma.trade.findFirst({where:{userId,id:tradeId,accountId:s.accountId,direction:s.direction,
    symbol:{equals:s.symbol,mode:"insensitive"},status:{not:"CANCELLED"},createdAt:{gte:draft.createdAt}}});
  if(!trade) return reply({error:"Select a later matching trade"},404);
  try{
    if(draft.chartId) await requireFeatureAccess(userId,"screenshots");
    return await prisma.$transaction(async tx=>{
      const linked=await tx.preTradeDraft.updateMany({where:{id,userId,tradeId:null},data:{tradeId}});
      if(!linked.count) return reply({},409);
      if(draft.chartId) await tx.tradeScreenshot.create({data:{userId,tradeId,type:"BEFORE",url:chartRoot+draft.chartId}});
      return reply({linked:true});
    });
  }catch(e){return subscriptionAccessResponse(e)??reply({},409);}
}

export async function DELETE(req:Request) {
  const userId=await getCurrentUserId();
  if(!userId) return unauthorizedResponse();
  const id=new URL(req.url).searchParams.get("id");
  if(!id) return reply({},400);
  return prisma.$transaction(async tx=>{
    const draft=await tx.preTradeDraft.findFirst({where:{userId,id,tradeId:null}});
    if(!draft || !(await tx.preTradeDraft.deleteMany({where:{userId,id,tradeId:null}})).count) return reply({},404);
    if(draft.chartId) await tx.privateChart.deleteMany({where:{userId,id:draft.chartId}});
    return reply({deleted:true});
  });
}
