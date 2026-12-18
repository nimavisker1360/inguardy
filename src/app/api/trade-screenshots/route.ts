import { attachChart } from "@/server/trade-screenshots";
export async function POST(request:Request) {
  return attachChart(request);
}
