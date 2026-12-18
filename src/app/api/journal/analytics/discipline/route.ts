import {billedRequest} from "@/server/ai/meter"
import {canAccessFeature} from "@/server/entitlements"
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser, authErrorResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { aiQuotaResponse } from "@/server/ai/daily-quota";
import { BacktestRequestError } from "@/server/ai-backtest/jobs";
import { currentPolicy, settings } from "@/server/discipline/data";
import { filters, report, generate, simulation, card } from "@/server/discipline/service";

export const dynamic = "force-dynamic";
function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function handle(run: (userId: string) => Promise<Response>) {
  try {
    const { id } = await requireUser();
    await requireFeatureAccess(id, "advancedAnalytics");
    return await run(id);
  } catch (e) {
    return (
      authErrorResponse(e) ??
      subscriptionAccessResponse(e) ??
      aiQuotaResponse(e) ??
      (e instanceof BacktestRequestError
        ? reply({ message: e.message }, e.status)
        : e instanceof z.ZodError || e instanceof SyntaxError
          ? reply({ message: "Check the date range, filters and weights." }, 400)
          : e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
            ? reply({ message: "Policy changed. Refresh before saving." }, 409)
            : reply({ message: "Discipline analysis unavailable. Please retry." }, 500))
    );
  }
}
export async function GET(req: Request) {
  return handle(async (userId) => {
    const p = new URL(req.url).searchParams;
    if ((p.has('archive')||p.has('simulation'))&&!await canAccessFeature(userId,'behavior','advanced'))return reply({message:'Advanced analysis required'},403)
    if (p.has("card")) return reply(await card(userId, p.get("accountId") || undefined));
    if (p.has("archive")) {
      const skip = z.coerce.number().int().min(0).max(1000000).parse(p.get("archive"));
      const items = await prisma.disciplineReport.findMany({
        where: { userId },
        select: { snapshot: true, id: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 11,
        skip,
      });
      return reply({ items: items.slice(0, 10), more: items.length > 10 });
    }
    if (p.has("simulation")) {
      await requireFeatureAccess(userId, "aiAnalysis");
      const result = await simulation(
        userId,
        z.string().min(1).parse(p.get("book")),
        z.uuid().parse(p.get("simulation")),
      );
      return result ? reply(result) : reply({ message: "Simulation unavailable." }, 404);
    }
    const advanced=await canAccessFeature(userId,"behavior","advanced");
    const view=await report(userId, filters.parse(Object.fromEntries(p)));
    return reply({...view,advanced,runs:advanced?view.runs:[]});
  });
}
const body = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("policy"), version: z.number().int().positive(), settings }),
  z.strictObject({ action: z.literal("coach"), filters }),
  z.strictObject({ action: z.literal("week"), filters, date: z.iso.date(), ai: z.boolean() }),
]);
export async function POST(req: Request){
 return billedRequest(req,()=>runPost(req))
}
async function runPost(req: Request) {
  return handle(async (userId) => {
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return reply({ message: "JSON required." }, 415);
    const input = body.parse(await req.json());
    if(input.action!=='coach'&&!await canAccessFeature(userId,'behavior','advanced'))return reply({message:'Advanced analysis required'},403)
    if (input.action === "policy") {
      const previous = await currentPolicy(userId);
      if (input.version !== previous.version)
        return reply({ message: "Policy changed. Refresh before saving." }, 409);
      await prisma.disciplinePolicy.create({
        data: { userId, version: previous.version + 1, settings: input.settings },
      });
      return reply({ success: true });
    }
    const ai = input.action === "coach" || input.ai;
    if (ai) await requireFeatureAccess(userId, "aiAnalysis");
    return reply(await generate(userId, input.filters, ai, input.action === "week" ? input.date : undefined));
  });
}
