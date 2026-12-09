import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { apiError, handleApiError, parsePageLimit } from "@/lib/payments-api";
import { prisma } from "@/lib/prisma";
import { confirmedTronBalance, formatTronUnits, mainnetTron } from "@/server/payments/tron-chain";
import { deriveTronDepositAddress, getTronDepositWallet } from "@/server/payments/tron-wallet";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
let mainBalance: { address: string; balance: string | null; checkedAt: number } | undefined;

async function readMainBalance(address: string | null) {
  if (!address) return null;
  if (mainBalance?.address === address && Date.now() - mainBalance.checkedAt < 60_000) return mainBalance;
  try {
    mainBalance = { address, balance: formatTronUnits(await confirmedTronBalance(address)), checkedAt: Date.now() };
    return mainBalance;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const wallet = getTronDepositWallet();
    const destination = wallet ? deriveTronDepositAddress(wallet, 0).base58 : null;
    const eligible = {
      destination: destination ?? "", balanceUnits: { gt: BigInt(0) }, checkFailed: false,
      checkedAt: { gte: new Date(Date.now() - 15 * 60_000) },
    };

    if (params.get("export") === "1") {
      if (!destination || !wallet) return apiError("The treasury wallet is unavailable", 409);
      const funded = await prisma.tronTreasuryAddress.findMany({
        where: eligible, orderBy: { derivationIndex: "asc" },
        select: { address: true, derivationIndex: true, balanceUnits: true },
      });
      const sources = funded.filter(row => deriveTronDepositAddress(wallet, row.derivationIndex).base58 === row.address)
        .map(row => ({ index: row.derivationIndex, address: row.address, amountUnits: row.balanceUnits!.toString() }));
      return NextResponse.json({ version: 1, network: "mainnet", token: mainnetTron.token, destination, sources }, {
        headers: { ...headers, "Content-Disposition": 'attachment; filename="inguardy-tron-sweep-plan.json"' },
      });
    }

    const { page, limit, skip } = parsePageLimit(params);
    const [rows, totals, revenue, ready, unresolved, main] = await Promise.all([
      prisma.tronTreasuryAddress.findMany({ orderBy: { derivationIndex: "desc" }, skip, take: limit }),
      prisma.tronTreasuryAddress.aggregate({
        _count: { _all: true, checkedAt: true },
        _sum: { balanceUnits: true, receivedUnits: true, sweptUnits: true, paidFeeSun: true },
      }),
      prisma.payment.aggregate({ where: { status: "CONFIRMED", currency: "USDT" }, _sum: { amount: true } }),
      prisma.tronTreasuryAddress.count({ where: eligible }),
      prisma.tronTreasuryAddress.count({ where: { OR: [{ checkedAt: null }, { checkFailed: true }] } }),
      readMainBalance(destination),
    ]);
    return NextResponse.json({
      destination, main, ready, unresolved,
      revenue: revenue._sum.amount?.toString() ?? "0",
      totals: {
        addresses: totals._count._all, checked: totals._count.checkedAt,
        balance: formatTronUnits(totals._sum.balanceUnits), received: formatTronUnits(totals._sum.receivedUnits),
        swept: formatTronUnits(totals._sum.sweptUnits), paidFees: formatTronUnits(totals._sum.paidFeeSun),
      },
      rows: rows.map(row => ({
        address: row.address, index: row.derivationIndex, destination: row.destination, checkedAt: row.checkedAt,
        checkFailed: row.checkFailed, latestSweepTxid: row.latestSweepTxid,
        balance: formatTronUnits(row.balanceUnits), received: formatTronUnits(row.receivedUnits), swept: formatTronUnits(row.sweptUnits),
        paidFees: formatTronUnits(row.paidFeeSun), estimatedFee: formatTronUnits(row.estimatedFeeSun),
        sentElsewhere: (row.outgoingUnits ?? BigInt(0)) > (row.sweptUnits ?? BigInt(0)),
      })),
      pagination: { page, totalPages: Math.max(1, Math.ceil(totals._count._all / limit)) },
    }, { headers });
  } catch (error) {
    return handleApiError(error, "Failed to load the TRON treasury");
  }
}
