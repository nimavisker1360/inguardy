import { after } from "next/server";
import { readBody } from "@/server/payments/nowpayments/webhook";
import { decode, dispatch } from "@/server/payments/whop/events";
import prisma from "@/lib/prisma";
export const runtime = "nodejs";
export async function POST(req: Request) {
  if (!process.env.WHOP_WEBHOOK_SECRET)
    return new Response(null, { status: 503 });
  let event;
  try {
    event = decode(
      await readBody(req, 512 * 1024),
      Object.fromEntries(req.headers),
    );
  } catch {
    return new Response(null, { status: 401 });
  }
  if (!event) return new Response(null, { status: 204 });
  try {
    const [saved] = await prisma.checkoutEvent.createManyAndReturn({
      data: [event],
      skipDuplicates: true,
      select: { id: true },
    });
    if (saved) after(() => dispatch(saved.id));
    return Response.json({ received: true });
  } catch {
    return new Response(null, { status: 503 });
  }
}
