import { enqueue } from "@/server/payments/nowpayments/webhook";
import { respond } from "@/server/payments/nowpayments/http";
export const runtime = "nodejs";
export function POST(req: Request) {
  return respond(async () => {
    await enqueue(req);
    return { received: true };
  });
}
