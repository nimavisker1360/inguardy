import { readBody } from "@/server/payments/nowpayments/webhook";
import { configuration } from "@/server/payments/whop-sandbox/api";
import { database } from "@/server/payments/whop-sandbox/store";
import { decode, dispatch } from "@/server/payments/whop-sandbox/events";
export const runtime = "nodejs";
export async function POST(req: Request) {
  if (!configuration()) return new Response(null, { status: 503 });
  try {
    const db = database();
    let event;
    try {
      event = decode(
        await readBody(req, 512 * 1024),
        Object.fromEntries(req.headers),
      );
    } catch {
      db.report(
        "Rejected webhook",
        "Invalid signature, timestamp, account or payload",
      );
      return new Response(null, { status: 401 });
    }
    if (!event) return new Response(null, { status: 204 });
    if (await dispatch(db, event)) return Response.json({ received: true });
  } catch {}
  return new Response(null, { status: 503 });
}
