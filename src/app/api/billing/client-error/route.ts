import { z } from "zod";
import { authorize, input, respond } from "@/server/payments/nowpayments/http";

const diagnostic = z.strictObject({
  area: z.enum(["page", "history", "credits", "checkout", "account", "offers"]),
  kind: z.enum(["chunk", "range", "type", "render"]),
});
export function POST(req: Request) {
  return respond(async () => {
    await authorize(req, "premiumDiagnostic", 6);
    const event = diagnostic.safeParse(await input(req));
    if (!event.success) return new Response(null, { status: 400 });
    console.warn("Premium UI", event.data.area, event.data.kind);
    return new Response(null, { status: 204 });
  });
}
