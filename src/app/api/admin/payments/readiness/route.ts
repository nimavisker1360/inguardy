import { authorize, respond } from "@/server/payments/nowpayments/http";
import { readiness } from "@/server/payments/whop/readiness";
export function POST(req: Request) {
  return respond(async () => {
    await authorize(req, "whopReadiness", 3, true);
    return readiness();
  });
}
