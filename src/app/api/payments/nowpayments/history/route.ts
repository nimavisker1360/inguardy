import {
  authorize,
  history,
  respond,
} from "@/server/payments/nowpayments/http";
export function GET(req: Request) {
  return respond(async () =>
    history(
      await authorize(req, "history", 30),
      Math.max(
        0,
        Math.min(
          10000,
          parseInt(new URL(req.url).searchParams.get("page") || "0") || 0,
        ),
      ),
    ),
  );
}
