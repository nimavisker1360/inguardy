import { z } from "zod";
import { authorize } from "@/server/payments/nowpayments/http";
import { authErrorResponse } from "@/lib/server-auth";
import { columns } from "@/lib/entitlements";
import { modelRegistry } from "@/lib/ai-models";
import { matrix, type Task } from "@/server/ai/classifier";
import { simulate } from "@/server/ai/routing-access";
import { flags } from "@/server/ai/router";

const count = z.number().int().nonnegative();
const schema = z.strictObject({
  sku: z.enum(columns as [string, ...string[]]),
  prompt: z.string().trim().min(1).max(4000),
  task: z.enum(Object.keys(matrix) as [Task, ...Task[]]).optional(),
  images: count.max(10).optional(),
  trades: count.max(100000).optional(),
  timeframes: count.max(24).optional(),
  credits: count.max(100000).optional(),
  budget: z.number().min(0).max(1000000).optional(),
});
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(req: Request) {
  try {
    await authorize(req, "aiRoutingSimulation", 60, true);
    const length = Number(req.headers.get("content-length"));
    if (!length || length > 20000)
      return reply({ error: "Request too large" }, 413);
    const input = schema.safeParse(await req.json().catch(() => null));
    if (!input.success)
      return reply({ error: "Check the simulation inputs" }, 400);
    const { sku, credits, budget, ...signals } = input.data;
    const decision = await simulate(
      { ...signals, maxOutput: 1200 },
      sku,
      credits,
      budget,
    );
    return reply({ decision, models: modelRegistry, flags: flags() });
  } catch (e) {
    return (
      authErrorResponse(e) ??
      reply(
        { error: "Simulator unavailable" },
        (e as { status?: number }).status ?? 503,
      )
    );
  }
}
