import { z } from "zod";
import { authorize, input, respond } from "@/server/payments/nowpayments/http";
import { PaymentError } from "@/server/payments/nowpayments/config";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { quotes } from "@/server/payments/whop-sandbox/quotes";
import {
  configuration,
  checkConnection,
  createSession,
  message,
  SandboxPlanMismatch,
} from "@/server/payments/whop-sandbox/api";
import { database } from "@/server/payments/whop-sandbox/store";

export const runtime = "nodejs";
async function tester(req: Request) {
  const reading = req.method === "GET";
  const id = await authorize(
    req,
    reading ? "personalSandboxRead" : "personalSandboxWrite",
    reading ? 60 : 10,
  );
  const owner = personalSandbox(id);
  if (!owner) throw new PaymentError("Test access is inactive", 403);
  if (!configuration()) throw new PaymentError("Sandbox unavailable", 503);
  return owner;
}
export function GET(req: Request) {
  return respond(async () => {
    const owner = await tester(req);
    if (new URL(req.url).searchParams.has("version"))return {version:database().version(owner)};
    return {
      plans: (await quotes()).map(({ tier, slug, days, price }) => ({
        tier,
        slug,
        days,
        price,
      })),
      receipts: database().timeline(owner),
    };
  });
}
const command = z.union([
  z.strictObject({ action: z.literal("test") }),
  z.strictObject({ action: z.literal("cancel"), launch: z.uuid() }),
  z.strictObject({ action: z.literal("checkout"), slug: z.string().max(40) }),
]);
export function POST(req: Request) {
  return respond(async () => {
    const owner = await tester(req);
    const cmd = command.safeParse(await input(req));
    if (!cmd.success) throw new PaymentError("Invalid request");
    const plans = await quotes(),
      data = cmd.data;
    try {
      if (data.action === "test") {
        await checkConnection(plans);
        return { ok: true };
      }
      const db = database();
      if (data.action === "cancel") {
        if (!db.state(owner, data.launch, "cancelled"))
          throw new PaymentError("closed", 409);
        db.record(owner, "tester", "cancel " + data.launch);
        return { ok: true };
      }
      const q = plans.find((plan) => plan.slug === data.slug);
      if (!q) throw new PaymentError("Invalid plan");
      let booking;
      try {
        booking = db.reserve(owner, q);
      } catch (e) {
        throw new PaymentError(
          e instanceof Error && e.message === "credit_exceeds_price"
            ? "credit_exceeds_price"
            : "checkout_busy",
          409,
        );
      }
      if (booking.session)
        return {
          url: "https://sandbox.whop.com/checkout/" + booking.session + "/",
        };
      try {
        const c = await createSession(q, "personal", booking);
        db.complete(owner, q, c, booking.credit);
        return { url: c.url };
      } catch (e) {
        db.state(owner, booking.id, "failed");
        db.record(owner, "tester", message(e));
        throw e;
      }
    } catch (error) {
      if (error instanceof SandboxPlanMismatch)
        return Response.json(
          { error: "plan_mismatch", slug: error.slug },
          { status: 409, headers: { "Cache-Control": "private, no-store" } },
        );
      if (error instanceof PaymentError) throw error;
      throw new PaymentError(message(error), 503);
    }
  });
}
