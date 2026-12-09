import { requireAdmin } from "@/lib/server-auth";
import { apiError, apiJson, handleApiError, serializePayment, serializeSubscription } from "@/lib/payments-api";
import { activatePayment } from "@/server/payments/activate-payment";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const result = await activatePayment(id);

    switch (result.kind) {
      case "missing":
        return apiError("Payment not found", 404);
      case "wrongMethod":
        return apiError("This payment is verified automatically", 409);
      case "invalidStatus":
        return apiError("Payment cannot be confirmed from its current status", 400);
      case "invalidDuration":
        return apiError("Paid plan durationDays must be greater than zero", 400);
      default:
        return apiJson({
          success: true,
          payment: serializePayment(result.payment),
          subscription: serializeSubscription(result.subscription),
        });
    }
  } catch (error) {
    return handleApiError(error, "Failed to confirm payment");
  }
}
