import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { marketAccess } from "@/server/market-intelligence/access";
import { readDemoState } from "@/server/market-intelligence/demo-state";

export const dynamic = "force-dynamic";
const active = new Map<string, number>();

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const initial = await marketAccess(user);
    if (!initial.demo) return NextResponse.json({ error: "Demo feed access is restricted." }, { status: 403 });
    const count = active.get(user.id) ?? 0;
    if (count >= 3) return NextResponse.json({ error: "Too many open demo streams." }, { status: 429 });
    active.set(user.id, count + 1);
    let stop = () => {};
    const stream = new ReadableStream({
      start(controller) {
        let closed = false;
        let timer: ReturnType<typeof setTimeout>;
        const started = Date.now();
        let checked = started;
        let access = initial;
        let previous = "";
        const encoder = new TextEncoder();

        stop = () => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          request.signal.removeEventListener("abort", stop);
          const remaining = (active.get(user.id) ?? 1) - 1;
          if (remaining) active.set(user.id, remaining);
          else active.delete(user.id);
          try { controller.close(); } catch { /* The browser already disconnected. */ }
        };
        async function publish() {
          try {
            const now = Date.now();
            if (closed || request.signal.aborted || now - started >= 30_000) return stop();
            if (now - checked >= 5000) {
              access = await marketAccess(user);
              checked = now;
              if (!access.demo) return stop();
            }
            const payload = JSON.stringify(await readDemoState(access.settings.retentionMinutes, access.settings.demoUpdateSeconds));
            if (closed) return;
            if ((controller.desiredSize ?? 0) > 0) {
              controller.enqueue(encoder.encode(payload === previous ? ": keepalive\n\n" : `data: ${payload}\n\n`));
              previous = payload;
            }
            timer = setTimeout(publish, access.settings.demoUpdateSeconds * 1000);
          } catch {
            stop();
          }
        }
        request.signal.addEventListener("abort", stop, { once: true });
        void publish();
      },
      cancel() { stop(); },
    });
    return new Response(stream, { headers: {
      "Content-Type": "text/event-stream", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no",
    } });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: "Demo feed unavailable." }, { status: 503 });
  }
}
