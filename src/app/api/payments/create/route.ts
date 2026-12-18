import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { whopEnabled } from "@/lib/billing";
import { prisma } from "@/lib/prisma";
import { lockPaymentUser } from "@/server/payments/activate-payment";
import { deriveTronDepositAddress, getTronDepositWallet } from "@/server/payments/tron-wallet";
import { requireUser } from "@/lib/server-auth";
import {
  addDays,
  apiError,
  apiJson,
  handleApiError,
  parsePaymentNetwork,
  serializePayment,
  walletAddressForNetwork,
} from "@/lib/payments-api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    if (personalSandbox(user.id) || whopEnabled()) return apiError("Checkout retired",410);
    const body = (await request.json()) as Record<string, unknown>;
    const planId = typeof body.planId === "string" ? body.planId.trim() : "";
    const network = parsePaymentNetwork(body.network);

    if (!planId) {
      return apiError("planId is required", 400);
    }

    if (!network) {
      return apiError("Invalid payment network", 400);
    }

    const sharedWallet = walletAddressForNetwork(network);
    const depositWallet = network === "TRC20" ? getTronDepositWallet() : null;

    if (!sharedWallet && !depositWallet) {
      return apiError(`${network} wallet address is not configured`, 400);
    }

    const plan = await prisma.plan.findFirst({
      where: {
        id: planId,
        tier: null,
        isActive: true,
      },
    });

    if (!plan) {
      return apiError("Plan not found", 404);
    }

    if (plan.isFree || plan.isTrial) {
      return apiError("Payments cannot be created for Free or Trial plans", 400);
    }

    if (depositWallet) {
      if (plan.priceUSDT.lte(0) || plan.durationDays <= 0) {
        return apiError("Invalid paid plan", 400);
      }

      const payment = await prisma.$transaction(async (tx) => {
        await lockPaymentUser(tx, user.id);
        const now = new Date();
        const previous = await tx.payment.findFirst({
          where: {
            userId: user.id,
            planId,
            network,
            status: "PENDING",
            tronAddressIndex: { not: null },
            expiresAt: { gt: now },
          },
          include: { plan: true },
          orderBy: { createdAt: "desc" },
        });
        if (previous) return previous;

        const [{ index }] = await tx.$queryRaw<{ index: number }[]>`
          SELECT nextval('"TronPaymentAddressIndex"')::integer AS index
        `;
        const { base58: walletAddress } = deriveTronDepositAddress(depositWallet, index);
        if (walletAddress === sharedWallet || await tx.tronTreasuryAddress.findUnique({
          where: { address: walletAddress }, select: { address: true },
        }) || await tx.payment.findFirst({
          where: { walletAddress }, select: { id: true },
        })) {
          throw new Error("TRON deposit address was already used");
        }

        await tx.tronTreasuryAddress.create({ data: {
          address: walletAddress,
          derivationIndex: index,
          destination: deriveTronDepositAddress(depositWallet, 0).base58,
          issuedAt: now,
        } });

        return tx.payment.create({
          data: {
            userId: user.id,
            planId,
            amount: plan.priceUSDT,
            network,
            walletAddress,
            tronAddressIndex: index,
            quotedDurationDays: plan.durationDays,
            status: "PENDING",
            nextVerificationAt: now,
            expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          },
          include: { plan: true },
        });
      });
      return apiJson({ success: true, payment: serializePayment(payment) }, 201);
    }

    const payment = await prisma.payment.create({
      data: {
        userId: user.id,
        planId: plan.id,
        amount: plan.priceUSDT,
        currency: "USDT",
        network,
        walletAddress: sharedWallet,
        status: "WAITING_TXID",
        expiresAt: addDays(new Date(), 1),
      },
      include: {
        plan: true,
      },
    });

    return apiJson({ success: true, payment: serializePayment(payment) }, 201);
  } catch (error) {
    return handleApiError(error, "Failed to create payment");
  }
}
