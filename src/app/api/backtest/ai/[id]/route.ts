import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { BacktestRequestError, changeJob, readJob } from "@/server/ai-backtest/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
type Context = { params: Promise<{ id: string }> };

async function jobId(context: Context) {
  const result = z
    .string()
    .uuid()
    .safeParse((await context.params).id);
  if (!result.success) throw new BacktestRequestError("This task is unavailable.", 404);
  return result.data;
}

function failure(error: unknown) {
  return (
    authErrorResponse(error) ??
    subscriptionAccessResponse(error) ??
    NextResponse.json(
      {
        message:
          error instanceof BacktestRequestError ? error.message : "The backtest service is temporarily unavailable.",
      },
      { status: error instanceof BacktestRequestError ? error.status : 500, headers },
    )
  );
}

export async function GET(request: Request, context: Context) {
  try {
    const user = await requireUser();
    const id = await jobId(context);
    const params = new URL(request.url).searchParams;
    const segment = params.get("segment");
    const page = Number(params.get("page") ?? 0),
      trade = params.has("trade") ? Number(params.get("trade")) : null;
    if (
      (segment !== null && segment !== "evaluation") ||
      !Number.isInteger(page) ||
      page < 0 ||
      page > 1280 ||
      (trade !== null && (!Number.isInteger(trade) || trade < 0 || trade >= 32000))
    ) {
      throw new BacktestRequestError("Invalid backtest report range.", 400);
    }
    const csv = params.get("format") === "csv";
    if (csv) await requireFeatureAccess(user.id, "export");
    const data = await readJob(user.id, id, {
      page,
      trade,
      csv,
      evaluation: segment === "evaluation",
      sort: params.get("sort") ?? "",
      filter: params.get("filter") ?? "",
    });
    if (typeof data === "string")
      return new NextResponse(data, {
        headers: {
          ...headers,
          "Content-Type": "text/csv;charset=utf-8",
          "Content-Disposition": 'attachment; filename="backtest.csv"',
        },
      });
    return NextResponse.json(data, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const user = await requireUser();
    const id = await jobId(context);
    const action = new URL(request.url).searchParams.get("action");
    if (action !== "cancel" && action !== "retry") throw new BacktestRequestError("Invalid task action.", 400);
    if (action === "retry") await requireFeatureAccess(user.id, "aiAnalysis");
    await changeJob(user.id, id, action);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    return failure(error);
  }
}
