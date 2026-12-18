import { requireUser, authErrorResponse } from "@/lib/server-auth";
import { defaults, validZone } from "@/lib/display-time";
import prisma from "@/lib/prisma";
import { z } from "zod";
const schema = z
  .object({
    mode: z.enum(["auto", "manual"]),
    zone: z.string().refine(validZone).nullable(),
    hourCycle: z.enum(["12", "24"]),
    seconds: z.boolean(),
    dateFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]),
  })
  .strict()
  .refine((v) => (v.mode === "auto" ? !v.zone : !!v.zone));
const select = { mode: true, zone: true, hourCycle: true, seconds: true, dateFormat: true };
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  try {
    const { id: userId } = await requireUser();
    return Response.json(
      (await prisma.timePreference.findUnique({ where: { userId }, select })) ?? defaults,
      { headers },
    );
  } catch (e) {
    return authErrorResponse(e) ?? new Response(null, { status: 503 });
  }
}
export async function PUT(req: Request) {
  try {
    const { id: userId } = await requireUser();
    if (
      !req.headers.get("content-type")?.includes("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      return new Response(null, { status: 403 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return new Response(null, { status: 400 });
    const update = parsed.data;
    return Response.json(
      await prisma.timePreference.upsert({
        where: { userId },
        update,
        create: { userId, ...update },
        select,
      }),
      { headers },
    );
  } catch (e) {
    return authErrorResponse(e) ?? new Response(null, { status: 503 });
  }
}
