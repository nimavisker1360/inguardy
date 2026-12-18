import { authorize, input, respond } from "@/server/payments/nowpayments/http";
import { PaymentError } from "@/server/payments/nowpayments/config";
import { preflight } from "@/server/payments/whop/preflight";
import { z } from "zod";

export async function POST(req: Request) {
  return respond(async () => {
    const userId = await authorize(req, "whopPreflight", 5);
    if (
      !z
        .strictObject({ action: z.literal("preview") })
        .safeParse(await input(req)).success
    )
      throw new PaymentError("invalid_request", 400);
    return preflight(userId);
  });
}
