import sharp from "sharp";
import prisma from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export const chartRoot = "/api/journal/charts/";
export const MAX_BYTES = 8 * 1024 * 1024;
export class InvalidChart extends Error {
  constructor() { super("Use a valid static PNG, JPEG or WEBP up to 8 MB and 20 megapixels."); }
}
export async function normalizeChart(input: Buffer, declared: string) {
  if (!input.length || input.length > MAX_BYTES) throw new InvalidChart();
  try {
    const image = sharp(input, { limitInputPixels: 20_000_000, failOn: "warning" });
    const { format, pages } = await image.metadata();
    if (!["png","jpeg","webp"].includes(format ?? "") || declared !== "image/" + format || (pages ?? 1) !== 1)
      throw new InvalidChart();
    // Decode pixels, strip metadata and trailing content, preserve chart lettering.
    const output = await image.rotate().webp({ quality: 94 }).toBuffer();
    if (output.length > MAX_BYTES) throw new InvalidChart();
    return new Uint8Array(output);
  } catch { throw new InvalidChart(); }
}
export async function chartFile(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size > MAX_BYTES) throw new InvalidChart();
  return normalizeChart(Buffer.from(await file.arrayBuffer()),file.type);
}
export async function storeChart(userId: string, bytes: Uint8Array<ArrayBuffer>, db: Prisma.TransactionClient = prisma) {
  const {id} = await db.privateChart.create({data:{userId,bytes},select:{id:true}});
  return chartRoot + id;
}
export async function hasChartRoom(tx:Prisma.TransactionClient,userId:string,limit:number|null|undefined) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
  if(limit==null) return true;
  const used=await tx.tradeScreenshot.count({where:{userId}});
  const drafts=await tx.preTradeDraft.count({where:{userId,tradeId:null,chartId:{not:null}}});
  return used+drafts<limit;
}
export async function boundedForm(req: Request) {
  const limit = MAX_BYTES + 65536;
  if (!req.body || Number(req.headers.get("content-length")) > limit) throw new InvalidChart();
  const reader = req.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    if ((total += value.length) > limit) { await reader.cancel(); throw new InvalidChart(); }
    chunks.push(value);
  }
  return new Response(Buffer.concat(chunks), {headers:{"content-type":req.headers.get("content-type") ?? ""}})
    .formData().catch(()=>{throw new InvalidChart()});
}
