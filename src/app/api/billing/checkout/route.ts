import { authorize, input, respond } from "@/server/payments/nowpayments/http";
import { checkout } from "@/server/payments/whop/checkout";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { PaymentError } from "@/server/payments/nowpayments/config";
export async function POST(req: Request) {
  return respond(async () => {
    const id = await authorize(req, "whop", 8);
    if (personalSandbox(id)) throw new PaymentError("sandbox_only", 403);
    return checkout(id, await input(req));
  });
}
