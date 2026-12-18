import { attachChart } from "@/server/trade-screenshots";
export async function POST(request:Request, context:{params:Promise<{id:string}>}) {
  return attachChart(request, (await context.params).id);
}
