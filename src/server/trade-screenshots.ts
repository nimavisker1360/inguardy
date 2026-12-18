import { z } from "zod";
import prisma from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { upsertTradeScreenshot } from "./mt5/pending-screenshots";
import { hasChartRoom, boundedForm, chartFile, chartRoot, InvalidChart, storeChart } from "./private-chart";
import { journalTradeInclude, serializeJournalTrade } from "@/lib/journal/prisma-trades";

const meta=z.object({
  tradeId:z.string().min(1).max(150),
  type:z.enum(["BEFORE","DURING","AFTER","ENTRY","EXIT"]),
  notes:z.string().trim().max(1000).optional(),
});
export async function attachChart(request:Request, id?:string) {
  try {
    const userId=await getCurrentUserId();
    if(!userId) return unauthorizedResponse();
    const {limits}=await requireFeatureAccess(userId,"screenshots");
    const form=request.headers.get("content-type")?.startsWith("multipart/form-data") ? await boundedForm(request) : null;
    const body=form ? Object.fromEntries(form) : await request.json().catch(()=>null);
    const data=meta.safeParse({...body,tradeId:id ?? body?.tradeId});
    if(!data.success) return Response.json({message:"Invalid image details"},{status:400});
    const {tradeId,type,notes}=data.data;
    const where={id:tradeId,userId};
    if(!await prisma.trade.findFirst({where,select:{id:true}})) return Response.json({}, {status:404});
    const bytes=form ? await chartFile(form.get("file")) : null;
    const existing=body.url ?? body.screenshotUrl;
    return await prisma.$transaction(async tx=>{
      if(!await hasChartRoom(tx,userId,limits.maxScreenshots))
        return Response.json({message:"Screenshot limit reached"},{status:403});
      let url:string;
      if(bytes) url=await storeChart(userId,bytes,tx);
      else {
        if(typeof existing!=="string" || !existing.startsWith(chartRoot) ||
           !await tx.privateChart.findFirst({where:{id:existing.slice(chartRoot.length),userId},select:{id:true}}) ||
           await tx.preTradeDraft.findFirst({where:{userId,chartId:existing.slice(chartRoot.length)}}) ||
           await tx.tradeScreenshot.findFirst({where:{userId,url:existing}}))
          return Response.json({message:"Upload a private image first"},{status:400});
        url=existing;
      }
      const screenshot=type==="ENTRY"||type==="EXIT" ?
        await upsertTradeScreenshot(tx,{tradeId,userId,type,url}) :
        await tx.tradeScreenshot.create({data:{tradeId,userId,type,url,notes}});
      const trade=await tx.trade.findFirstOrThrow({where,include:journalTradeInclude});
      return Response.json({success:true,screenshot,data:screenshot,trade:serializeJournalTrade(trade)},{status:201});
    });
  }catch(e){
    return subscriptionAccessResponse(e) ?? Response.json({message:e instanceof InvalidChart?e.message:"Upload failed"},{status:e instanceof InvalidChart?400:500});
  }
}
