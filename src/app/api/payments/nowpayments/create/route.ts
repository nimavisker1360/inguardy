import {
  authorize,
  input,
  owned,
  respond,
} from "@/server/payments/nowpayments/http";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { checkout } from "@/server/payments/nowpayments/checkout";
export function POST(req: Request) {
  return respond(async () => {
    const user = await authorize(req, "checkout", 8);
    if(personalSandbox(user))return new Response(null,{status:403});
    return owned(user, { id: await checkout(user, await input(req)) });
  });
}
