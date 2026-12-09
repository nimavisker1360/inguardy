import { Mt5DirectConnectionStatus, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { accountSelect, serializeAccount } from "@/lib/dashboard-data";
import { prisma } from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { encryptMt5Credential } from "@/server/mt5-direct/credential-vault";
import { Mt5BridgeError } from "@/server/mt5-direct/python-bridge";
import { testMt5Credentials } from "@/server/mt5-direct/sync-service";
import { canLinkMt5Account } from "@/server/mt5-direct/account-link";
import {
  assertUserCanUseJournal,
  JournalSubscriptionError,
} from "@/server/mt5/subscription-service";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const EARLIEST_HISTORY_DATE = new Date("2000-01-01T00:00:00.000Z");

function textValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function historyStart(body: Record<string, unknown>, platform: "MT4" | "MT5") {
  if (platform === "MT4" && body.historyMode === "new") {
    return new Date();
  }

  if (body.historyMode === "from") {
    const parsed = new Date(textValue(body.historyFrom));
    if (!Number.isNaN(parsed.getTime()) && parsed >= EARLIEST_HISTORY_DATE && parsed <= new Date()) {
      return parsed;
    }
  }

  return EARLIEST_HISTORY_DATE;
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    await assertUserCanUseJournal(user.id);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        (body.platform !== undefined && body.platform !== "MT4" && body.platform !== "MT5")) {
      return NextResponse.json({ success: false, message: "Choose MetaTrader 4 or MetaTrader 5" }, { status: 400 });
    }
    const platform = body.platform === "MT4" ? "MT4" : "MT5";
    const server = textValue(body.server);
    const login = textValue(body.login).replace(/^0+(?=\d)/, "");
    const password = typeof body.password === "string" ? body.password : "";
    const requestedAccountId = textValue(body.accountId) || null;

    if (!server || server.length > 160 || /[\r\n\x00]/.test(server)) {
      return NextResponse.json(
        { success: false, message: `A valid ${platform} broker server is required` },
        { status: 400 }
      );
    }
    if (!/^\d{3,20}$/.test(login) || (platform === "MT4" && Number(login) > 2_147_483_647)) {
      return NextResponse.json(
        { success: false, message: `A valid numeric ${platform} login is required` },
        { status: 400 }
      );
    }
    if (!password || password.length > 512 || /[\r\n\x00]/.test(password)) {
      return NextResponse.json(
        { success: false, message: `The ${platform} account password is required` },
        { status: 400 }
      );
    }

    const [existingConnection, requestedAccount] = await Promise.all([
      prisma.mt5DirectConnection.findFirst({
        where: { userId: user.id, platform, server: { equals: server, mode: "insensitive" }, login },
        select: { id: true, accountId: true },
      }),
      requestedAccountId
        ? prisma.tradingAccount.findFirst({
            where: { id: requestedAccountId, userId: user.id },
            select: {
              id: true, platform: true, mt5AccountNumber: true,
              ctraderAccountId: true, tradeLockerAccountId: true,
              directConnection: { select: { id: true } },
              _count: { select: { trades: true } },
            },
          })
        : Promise.resolve(null),
    ]);

    if (requestedAccountId && !requestedAccount) {
      return NextResponse.json(
        { success: false, message: "Trading account not found" },
        { status: 404 }
      );
    }
    if (
      requestedAccountId &&
      existingConnection &&
      existingConnection.accountId !== requestedAccountId
    ) {
      return NextResponse.json(
        { success: false, message: `This ${platform} login is already connected` },
        { status: 409 }
      );
    }
    if (requestedAccount && !canLinkMt5Account(requestedAccount, existingConnection?.accountId === requestedAccount.id, platform)) {
      return NextResponse.json(
        { success: false, message: "This journal account already contains another trading account. Add a new account to preserve its history." },
        { status: 409 }
      );
    }
    const snapshot = await testMt5Credentials({ platform, server, login, password });
    const brokerServer = snapshot.account.server;
    if (
      String(snapshot.account.login) !== login ||
      !brokerServer || brokerServer.toLowerCase() !== server.toLowerCase()
    ) {
      return NextResponse.json(
        { success: false, message: `${platform} returned a different broker account` },
        { status: 422 }
      );
    }

    const credentialEncrypted = encryptMt5Credential(password);
    const ingestionMode = platform === "MT4" ? "DIRECT_MT4" : "DIRECT_MT5";
    const startAt = historyStart(body, platform);
    const connectedAt = new Date();
    const account = await prisma.$transaction(async (tx) => {
      let accountId = existingConnection?.accountId || requestedAccount?.id;

      if (!accountId) {
        const created = await tx.tradingAccount.create({
          data: {
            userId: user.id,
            name: snapshot.account.name || `${platform} ${login}`,
            broker: snapshot.account.company || brokerServer,
            platform,
            currency: snapshot.account.currency || "USD",
            balance:
              snapshot.account.balance === undefined
                ? null
                : new Prisma.Decimal(snapshot.account.balance),
            mt5AccountNumber: login,
            ingestionMode,
            journalEnabled: false,
            lastConnectedAt: connectedAt,
          },
          select: { id: true },
        });
        accountId = created.id;
      } else {
        await tx.tradingAccount.update({
          where: { id: accountId },
          data: {
            name: snapshot.account.name || undefined,
            broker: snapshot.account.company || brokerServer,
            platform,
            currency: snapshot.account.currency || undefined,
            balance:
              snapshot.account.balance === undefined
                ? undefined
                : new Prisma.Decimal(snapshot.account.balance),
            mt5AccountNumber: login,
            ingestionMode,
            journalEnabled: false,
            lastConnectedAt: connectedAt,
          },
        });
      }

      if (existingConnection) {
        const connectionData = {
          credentialEncrypted,
          enabled: true,
          status: Mt5DirectConnectionStatus.INITIAL_SYNC,
          historyStartAt: startAt,
          lastError: null,
          leaseOwner: null,
          leaseUntil: null,
          lastConnectedAt: connectedAt,
        };
        // Resume only when the saved history already starts at the requested date.
        const resumed = platform === "MT5" && body.historyMode === "new" && (
          await tx.mt5DirectConnection.updateMany({
            where: { id: existingConnection.id, historyStartAt: startAt },
            data: connectionData,
          })
        ).count === 1;
        if (!resumed) {
          await tx.mt5DirectConnection.update({
            where: { id: existingConnection.id },
            data: { ...connectionData, cursorAt: null },
          });
        }
      } else {
        await tx.mt5DirectConnection.create({
          data: {
            userId: user.id,
            accountId,
            platform,
            server: brokerServer,
            login,
            credentialEncrypted,
            status: Mt5DirectConnectionStatus.INITIAL_SYNC,
            historyStartAt: startAt,
            lastConnectedAt: connectedAt,
          },
        });
      }

      return tx.tradingAccount.findUniqueOrThrow({
        where: { id: accountId },
        select: accountSelect,
      });
    });

    return NextResponse.json(
      { success: true, data: serializeAccount(account) },
      { status: existingConnection ? 200 : 201 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    if (error instanceof JournalSubscriptionError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: error.status }
      );
    }
    if (error instanceof Mt5BridgeError) {
      return NextResponse.json(
        { success: false, message: error.message, code: error.code },
        { status: 422 }
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { success: false, message: "This MetaTrader account is already connected" },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { success: false, message: "Failed to save the MetaTrader connection" },
      { status: 500 }
    );
  }
}
