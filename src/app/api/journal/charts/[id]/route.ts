import prisma from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";

export async function GET(_:Request, context:{ params:Promise<{id:string}> }) {
  const userId=await getCurrentUserId();
  if (!userId) return unauthorizedResponse();
  const {id}=await context.params;
  const chart=await prisma.privateChart.findFirst({where:{id,userId},select:{bytes:true}});
  if(!chart) return new Response(null,{status:404});
  return new Response(chart.bytes,{headers:{
    "Content-Type":"image/webp","Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin",
    "Content-Security-Policy":"default-src 'none'; sandbox"
  }});
}
