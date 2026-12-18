import { authorize, owned, respond } from "@/server/payments/nowpayments/http";
export function GET(
  req: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  return respond(async () =>
    owned(await authorize(req, "status", 40), {
      orderId: (await params).orderId,
      id: new URL(req.url).searchParams.get("attempt") || undefined,
    }),
  );
}
