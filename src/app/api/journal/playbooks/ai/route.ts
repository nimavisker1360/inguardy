import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, authErrorResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { compose, loadForBacktest, studioData, savePlaybook, history } from "@/server/ai-backtest/playbooks";
import { BacktestRequestError, changeJob } from "@/server/ai-backtest/jobs";
export const dynamic = "force-dynamic";
function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}
function failure(e: unknown) {
  return (
    authErrorResponse(e) ??
    subscriptionAccessResponse(e) ??
    (e instanceof BacktestRequestError
      ? reply({ message: e.message }, e.status)
      : e instanceof z.ZodError
        ? reply({ message: e.issues[0].message }, 400)
        : reply({ message: "Could not process the Playbook. Reload and retry." }, 500))
  );
}
export async function GET(req: Request) {
  try {
    const { id } = await requireUser();
    const p = new URL(req.url).searchParams;
    if (p.has("job")) return reply(await studioData(id, z.string().uuid().parse(p.get("job"))));
    const book = p.get("book") || undefined,
      run = p.get("run") || undefined;
    if (!book && !run) return reply({ message: "Select a version." }, 400);
    if (run) z.string().uuid().parse(run);
    return reply({ editions: await history(id, book, run) });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  try {
    const { id } = await requireUser();
    await requireFeatureAccess(id, "aiAnalysis");
    const reader = req.body?.getReader();
    if (!reader) return reply({ message: "Enter a strategy." }, 400);
    let text = "",
      bytes = 0;
    const decoder = new TextDecoder();
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 96000) {
        await reader.cancel();
        return reply({ message: "The request is too large." }, 413);
      }
      text += decoder.decode(part.value, { stream: true });
    }
    let body;
    try {
      body = JSON.parse(text + decoder.decode());
    } catch {
      return reply({ message: "Invalid request." }, 400);
    }
    switch (body?.action) {
      case "compose":
        return reply(await compose(id, body.data), 202);
      case "save":
        return reply(await savePlaybook(id, body.data));
      case "load":
        return reply(await loadForBacktest(id, z.string().min(1).max(128).parse(body.id)));
      case "retry":
        await changeJob(id, z.string().uuid().parse(body.id), "retry");
        return reply({ id: body.id }, 202);
      default:
        return reply({ message: "Invalid action." }, 400);
    }
  } catch (e) {
    return failure(e);
  }
}
