import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/server-auth";
import {
  apiError,
  apiJson,
  handleApiError,
  normalizeTxid,
  serializePayment,
} from "@/lib/payments-api";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const SUBMITTABLE_STATUSES = ["WAITING_TXID", "PENDING", "REJECTED"];

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const txid = normalizeTxid(body.txid);

    if (!txid) {
      return apiError("txid is required", 400);
    }

    if (txid.length < 20) {
      return apiError("txid must be at least 20 characters", 400);
    }

    const db = prisma;
    const payment = await db.payment.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        status: true,
        tronAddressIndex: true,
      },
    });

    if (!payment) {
      return apiError("Payment not found", 404);
    }

    if (payment.userId !== user.id) {
      return apiError("Forbidden", 403);
    }

    if (payment.tronAddressIndex !== null) {
      return apiError("This payment is verified automatically", 409);
    }

    if (!SUBMITTABLE_STATUSES.includes(payment.status)) {
      return apiError("TXID cannot be submitted for this payment status", 400);
    }

    const duplicate = await db.payment.findFirst({
      where: {
        OR: [{ txid }, { tronVerifiedTxid: txid.toLowerCase() }],
        id: { not: payment.id },
      },
      select: { id: true },
    });

    if (duplicate) {
      return apiError("This TXID has already been submitted", 409);
    }

    const changed = await db.payment.updateMany({
      where: { id: payment.id, status: payment.status },
      data: {
        txid,
        status: "UNDER_REVIEW",
        submittedAt: new Date(),
        rejectionReason: null,
        rejectedAt: null,
      },
    });
    if (!changed.count) return apiError("Payment status has changed", 409);

    const updatedPayment = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: {
        plan: true,
        subscription: {
          include: {
            plan: true,
          },
        },
      },
    });

    return apiJson({ success: true, payment: serializePayment(updatedPayment) });
  } catch (error) {
    return handleApiError(error, "Failed to submit TXID");
  }
}
