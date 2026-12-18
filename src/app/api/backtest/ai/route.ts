import {overview} from "@/server/ai-backtest/allowance"
import {planLimits} from "@/server/market/policy"
import {intraday,historyFloor,dateOf,day} from "@/lib/market-history"
import {canAccessFeature} from "@/server/entitlements"
import { savePlaybook, studioData } from "@/server/ai-backtest/playbooks";
import { MarketDataService } from "@/server/market/history-service";
import { settingsSchema } from "@/lib/ai-backtest/rules";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { inspectBroker, brokerProblem } from "@/server/ai-backtest/broker";
import { marketSchema, responseLanguageSchema } from "@/lib/ai-backtest/rules";
import {
  BacktestRequestError,
  branchRun,compareFrame,
  listJobs,
  queueExplanation,
  queueExtraction,
  queueRun,
} from "@/server/ai-backtest/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const probes = new Map<string, number[]>();
const requestSchema = z.discriminatedUnion("action", [
  z.strictObject({action:z.literal("compare"),runId:z.string().uuid(),frame:z.enum(intraday)}),
  z.strictObject({ action: z.literal("market"), data: settingsSchema }),
  z.strictObject({
    action: z.literal("branch"),
    runId: z.string().uuid(),
    variant: z.enum(["target", "london", "repeat", "save","optimize"]),
  }),
  z.strictObject({
    action: z.literal("probe"),
    data: marketSchema.extend({ accountId: z.string().min(1).max(128), start: z.iso.date() }),
  }),
  z.strictObject({ action: z.literal("extract"), data: z.unknown() }),
  z.strictObject({ action: z.literal("run"), data: z.unknown() }),
  z.strictObject({ action: z.literal("explain"), runId: z.string().uuid(), language: responseLanguageSchema }),
]);

async function boundedBody(request: Request) {
  const maxBytes = 3_600_000;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let total = 0,
    body = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new BacktestRequestError("The uploaded request is too large.", 413);
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  }
}

function failure(error: unknown) {
  return (
    authErrorResponse(error) ??
    subscriptionAccessResponse(error) ??
    NextResponse.json(
      {
        message:
          error instanceof BacktestRequestError
            ? error.message
            : "The backtest service is temporarily unavailable.",
      },
      { status: error instanceof BacktestRequestError ? error.status : 500, headers },
    )
  );
}

export async function GET() {
  try {
    const user = await requireUser();
    if(!await canAccessFeature(user.id,"backtest"))throw new BacktestRequestError("Unavailable.",403)
    return NextResponse.json({ jobs: await listJobs(user.id),balance:await overview(user.id) }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    await requireFeatureAccess(user.id, "aiAnalysis");
    const parsed = requestSchema.safeParse(await boundedBody(request));
    if (!parsed.success) throw new BacktestRequestError("Invalid AI Backtest request.", 400);
    const input = parsed.data;
    if (input.action === "probe" || input.action === "market") {
      if(!await canAccessFeature(user.id,"history"))throw new BacktestRequestError("History unavailable.",403);
      const since = Date.now() - 60000;
      for (const [key, times] of probes) if (times.at(-1)! < since) probes.delete(key);
      const attempts = (probes.get(user.id) ?? []).filter((at) => at > since);
      if (attempts.length >= 20)
        throw new BacktestRequestError("Too many history checks. Retry in a minute.", 429);
      probes.set(user.id, [...attempts, Date.now()]);
      if (input.action === "market") {
        try {
          return NextResponse.json(await MarketDataService.preview(user.id, input.data), { headers });
        } catch (error) {
          throw new BacktestRequestError(
            error instanceof Error && !error.name.startsWith("Prisma") ? error.message : "History unavailable.",
          );
        }
      }
      const { accountId, symbol, timeframe, start } = input.data;
      const limits=await planLimits(user.id)
      if(start<historyFloor(dateOf(Date.now()-day),limits.years) || (limits.symbols&&!limits.symbols.includes(symbol)) || (limits.frames&&!limits.frames.includes(timeframe))) throw new BacktestRequestError("Outside your plan.",403)
      const broker = await inspectBroker(user.id, accountId, symbol, timeframe, start).catch((error) => {
        throw new BacktestRequestError(brokerProblem(error), 503);
      });
      return NextResponse.json(broker.preview, { headers });
    }
    if(input.action==="compare")return NextResponse.json({job:await compareFrame(user.id,input.runId,input.frame)},{status:202,headers})
    if (input.action === "branch") {
      if (input.variant === "save") {
        const source = await studioData(user.id, input.runId);
        if (source.kind !== "run" || !source.blueprint)
          throw new BacktestRequestError("Complete the simulation first.");
        const job = await savePlaybook(user.id, {
          jobId: input.runId,
          mode: "new",
          name: source.blueprint.name,
          createChecklist: false,
          checklistTitle: "",
          items: [],
          templateIds: [],
          confirmed: true,
        });
        return NextResponse.json({ job }, { status: 202, headers });
      }
      const job = await branchRun(user.id, input.runId, input.variant);
      return NextResponse.json({ job }, { status: 202, headers });
    }
    let job;
    if (input.action === "extract") job = await queueExtraction(user.id, input.data);
    else if (input.action === "run") job = await queueRun(user.id, input.data);
    else job = await queueExplanation(user.id, input.runId, input.language);
    return NextResponse.json({ job }, { status: 202, headers });
  } catch (error) {
    return failure(error);
  }
}
