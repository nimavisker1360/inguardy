import { CtraderDirectConnectionStatus, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/server-auth";
import { exchangeCtraderAuthorizationCode } from "@/server/ctrader/oauth-client";
import {
  CTRADER_OAUTH_STATE_COOKIE,
  ctraderOAuthCookieOptions,
  verifyCtraderOAuthState,
} from "@/server/ctrader/oauth-state";
import {
  fetchCtraderAccountProfile,
  listCtraderAccounts,
} from "@/server/ctrader/open-api-client";
import { encryptCtraderToken } from "@/server/ctrader/token-vault";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const EARLIEST_HISTORY_DATE = new Date("2000-01-01T00:00:00.000Z");

function destination(
  request: Request,
  parameters: Record<string, string>
) {
  const requestUrl = new URL(request.url);
  // `0.0.0.0` is a bind address for the server, not an address a browser can
  // navigate to. It can appear in a local OAuth callback when Next is started
  // with `-H 0.0.0.0`, so return the user to the browser-safe loopback host.
  if (requestUrl.hostname === "0.0.0.0") {
    requestUrl.protocol = "http:";
    requestUrl.hostname = "localhost";
  }
  // In production, do not trust a proxy-derived internal host. Local callbacks
  // still need to return to the local development server.
  const isLocalRequest = ["localhost", "127.0.0.1"].includes(requestUrl.hostname);
  const baseUrl = process.env.NODE_ENV !== "production" && isLocalRequest
    ? requestUrl
    : getConfiguredSiteUrl();
  const url = new URL("/dashboard/accounts", baseUrl);
  for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
  return url;
}

function safeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "cTrader authorization failed";
  return message.replace(/[\r\n]+/g, " ").slice(0, 240);
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  let response: NextResponse;

  try {
    const user = await requireUser();
    const code = requestUrl.searchParams.get("code")?.trim() || "";
    const state = requestUrl.searchParams.get("state")?.trim() || "";
    const cookieHeader = request.headers.get("cookie") || "";
    const cookieState = cookieHeader
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith(`${CTRADER_OAUTH_STATE_COOKIE}=`))
      ?.slice(CTRADER_OAUTH_STATE_COOKIE.length + 1);
    // cTrader currently documents only `code` on the callback. Use the echoed
    // OAuth state when present, while retaining the signed, short-lived cookie
    // fallback for cTrader clients that omit it.
    const effectiveState = state || cookieState || "";
    const verified = effectiveState && (!state || cookieState === state)
      ? verifyCtraderOAuthState(effectiveState, user.id)
      : null;

    if (!code || !verified) {
      throw new Error("The cTrader authorization request expired or is invalid");
    }

    const tokens = await exchangeCtraderAuthorizationCode(code);
    const authorized = await listCtraderAccounts(tokens.accessToken);
    if (!authorized.accounts.length) {
      throw new Error("No cTrader account was authorized");
    }

    const authorizedIds = authorized.accounts.map((account) => String(account.ctidTraderAccountId));
    const existingAccounts = await prisma.ctraderDirectConnection.findMany({
      where: { userId: user.id, ctidTraderAccountId: { in: authorizedIds } },
      select: { ctidTraderAccountId: true },
    });
    const existingIds = new Set(existingAccounts.map((account) => account.ctidTraderAccountId));
    const newAccounts = authorized.accounts.filter((account) => !existingIds.has(String(account.ctidTraderAccountId)));
    const profiles = new Map<string, Awaited<ReturnType<typeof fetchCtraderAccountProfile>>>();
    // The OAuth account list is authoritative. Profile lookup is best-effort
    // and must not prevent other accounts from being registered.
    const profileDeadline = Date.now() + 15_000;
    for (let start = 0; start < newAccounts.length && Date.now() < profileDeadline; start += 4) {
      await Promise.all(newAccounts.slice(start, start + 4).map(async (descriptor) => {
        const ctidTraderAccountId = String(descriptor.ctidTraderAccountId);
        try {
          const profile = await fetchCtraderAccountProfile({
            environment: descriptor.isLive ? "live" : "demo",
            ctidTraderAccountId,
            accessToken: tokens.accessToken,
          });
          profiles.set(ctidTraderAccountId, profile);
        } catch (error) {
          console.warn("cTrader account profile will be loaded during sync", safeMessage(error));
        }
      }));
    }

    const connectedAt = new Date();
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR NO KEY UPDATE`;
        const ctidUserId = authorized.ctidUserId;
        const knownGrant = ctidUserId
          ? await tx.ctraderOAuthGrant.findUnique({ where: { userId_ctidUserId: { userId: user.id, ctidUserId } } })
          : null;
        // A legacy grant has no cTrader profile ID. A shared authorized account
        // identifies it. When the provider omits a profile ID, use the same match.
        const grantForAccounts = knownGrant ?? await tx.ctraderOAuthGrant.findFirst({
          where: {
            userId: user.id,
            ...(ctidUserId ? { ctidUserId: null } : {}),
            connections: { some: { ctidTraderAccountId: { in: authorizedIds } } },
          },
        });
        const credential = {
          accessTokenEncrypted: encryptCtraderToken(tokens.accessToken),
          refreshTokenEncrypted: encryptCtraderToken(tokens.refreshToken),
          accessTokenExpiresAt: new Date(connectedAt.getTime() + tokens.expiresIn * 1000),
          permissionScope: authorized.permissionScope,
        };
        const grant = grantForAccounts
          ? await tx.ctraderOAuthGrant.update({
              where: { id: grantForAccounts.id },
              data: { ...credential, ctidUserId: ctidUserId ?? grantForAccounts.ctidUserId },
            })
          : await tx.ctraderOAuthGrant.create({ data: { userId: user.id, ctidUserId, ...credential } });

        if (authorized.complete) {
          await tx.ctraderDirectConnection.updateMany({
            where: { userId: user.id, grantId: grant.id, ctidTraderAccountId: { notIn: authorizedIds } },
            data: {
              enabled: false,
              status: CtraderDirectConnectionStatus.DISCONNECTED,
              leaseOwner: null,
              leaseUntil: null,
            },
          });
        }

        const current = await tx.ctraderDirectConnection.findMany({
          where: { userId: user.id, ctidTraderAccountId: { in: authorizedIds } },
          select: { id: true, ctidTraderAccountId: true, enabled: true, status: true, cursorAt: true },
        });
        const currentById = new Map(current.map((connection) => [connection.ctidTraderAccountId, connection]));
        const added: string[] = [];
        let reconnected = 0;
        for (const descriptor of authorized.accounts) {
          const ctidTraderAccountId = String(descriptor.ctidTraderAccountId);
          const environment = descriptor.isLive ? "live" : "demo";
          const existing = currentById.get(ctidTraderAccountId);
          if (existing) {
            const needsSync = !existing.enabled || existing.status === CtraderDirectConnectionStatus.ERROR;
            await tx.ctraderDirectConnection.update({
              where: { id: existing.id },
              data: {
                grantId: grant.id,
                environment,
                enabled: true,
                lastConnectedAt: connectedAt,
                ...(needsSync ? {
                  status: existing.cursorAt ? CtraderDirectConnectionStatus.ACTIVE : CtraderDirectConnectionStatus.INITIAL_SYNC,
                  lastError: null,
                } : {}),
              },
            });
            if (needsSync) reconnected++;
            continue;
          }

          const profile = profiles.get(ctidTraderAccountId);
          const trader = profile?.trader;
          const traderLogin = String(trader?.traderLogin || descriptor.traderLogin || "") || null;
          const brokerName = trader?.brokerName || descriptor.brokerTitleShort || "cTrader";
          const asset = profile?.assets.find((item) => String(item.assetId) === String(trader?.depositAssetId));
          const balance = Number(trader?.balance) / 10 ** (trader?.moneyDigits ?? 2);
          const registeredAt = new Date(Number(trader?.registrationTimestamp));
          const historyStartAt = verified.historyMode === "new"
            ? connectedAt
            : registeredAt > EARLIEST_HISTORY_DATE && registeredAt <= connectedAt
              ? registeredAt
              : EARLIEST_HISTORY_DATE;
          const account = await tx.tradingAccount.create({
            data: {
              userId: user.id,
              name: `cTrader ${traderLogin || ctidTraderAccountId}`,
              broker: brokerName,
              platform: "cTrader",
              currency: asset?.name || "USD",
              balance: Number.isFinite(balance) ? new Prisma.Decimal(balance) : undefined,
              ctraderAccountId: ctidTraderAccountId,
              ingestionMode: "DIRECT_CTRADER",
              journalEnabled: false,
              lastConnectedAt: connectedAt,
              ctraderConnection: {
                create: {
                  userId: user.id,
                  grantId: grant.id,
                  ctidTraderAccountId,
                  traderLogin,
                  environment,
                  brokerName,
                  status: CtraderDirectConnectionStatus.INITIAL_SYNC,
                  historyStartAt,
                  lastConnectedAt: connectedAt,
                },
              },
            },
            select: { id: true },
          });
          added.push(account.id);
        }
        return { added, reconnected };
      },
      { timeout: 60_000 }
    );

    response = NextResponse.redirect(
      destination(
        request,
        {
          ctrader: "connected",
          added: String(result.added.length),
          reconnected: String(result.reconnected),
          ...(result.added[0] ? { accountId: result.added[0] } : {}),
        },
      )
    );
  } catch (error) {
    console.error("cTrader OAuth callback failed", {
      message: safeMessage(error),
      callbackHost: requestUrl.host,
    });
    response = NextResponse.redirect(
      destination(request, { ctrader: "error", message: safeMessage(error) })
    );
  }

  response.cookies.set(CTRADER_OAUTH_STATE_COOKIE, "", {
    ...ctraderOAuthCookieOptions,
    maxAge: 0,
  });
  return response;
}
