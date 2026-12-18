import { z } from "zod";
import { authorize } from "@/server/payments/nowpayments/http";
import { authErrorResponse } from "@/lib/server-auth";
import {
  requireFeatureAccess,
  subscriptionAccessResponse,
} from "@/lib/subscription";
import { flags } from "@/server/ai/router";
import { visionPreview } from "@/server/ai/chart-vision";

const body = z.strictObject({
  ids: z.array(z.string().uuid()).min(1).max(3),
  action: z.enum(["quote", "confirm-mock"]),
});
export function HEAD() {
  return new Response(null, {
    status: flags().vision ? 204 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(req: Request) {
  if (!flags().vision) return new Response(null, { status: 404 });
  try {
    const userId = await authorize(req, "chartVision", 20);
    await requireFeatureAccess(userId, "screenshots");
    const length = Number(req.headers.get("content-length"));
    if (!length || length > 1000) return new Response(null, { status: 413 });
    const input = body.safeParse(await req.json().catch(() => null));
    if (!input.success) return new Response(null, { status: 400 });
    return Response.json(
      await visionPreview(
        userId,
        input.data.ids,
        input.data.action === "confirm-mock",
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return (
      authErrorResponse(e) ??
      subscriptionAccessResponse(e) ??
      new Response(null, { status: 404 })
    );
  }
}
