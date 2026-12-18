import { NextResponse } from "next/server";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { getCurrentUser, isAdminPanelOnlyUser } from "@/lib/server-auth";
import { change, GrowthError } from "@/server/growth";

export async function POST(req: Request) {
  const reply = (status: number, error?: string) =>
    NextResponse.json(
      { ok: status === 200, error },
      { status, headers: { "Cache-Control": "private, no-store" } },
    );
  if (req.headers.get("origin") !== new URL(getConfiguredSiteUrl()).origin)
    return reply(403);
  const user = await getCurrentUser();
  if (!user || isAdminPanelOnlyUser(user)) return reply(403);
  const reader = req.body?.getReader();
  if (!reader) return reply(400);
  let raw = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    raw += decoder.decode(value, { stream: true });
    if (raw.length > 6000) {
      await reader.cancel();
      return reply(413);
    }
  }
  try {
    await change(user.id, JSON.parse(raw + decoder.decode()));
    return reply(200);
  } catch (e) {
    if (e instanceof GrowthError) return reply(e.status, e.message);
    return reply(
      e instanceof SyntaxError ? 400 : 503,
      "Could not update your plan. Refresh before retrying.",
    );
  }
}
