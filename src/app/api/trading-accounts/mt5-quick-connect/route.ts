import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { getMt5JournalApiUrl } from "@/server/mt5/config";
import {
  generateJournalSecret,
  hashJournalSecret,
} from "@/server/mt5/hash-journal-secret";
import { encryptJournalSecret } from "@/server/mt5/journal-secret-vault";
import {
  assertUserCanUseJournal,
  JournalSubscriptionError,
} from "@/server/mt5/subscription-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    await assertUserCanUseJournal(user.id);

    const body = await request.json().catch(() => null) as { platform?: unknown } | null;
    const platform = body?.platform === undefined ? "MT5" : body.platform;
    if (platform !== "MT4" && platform !== "MT5") {
      return NextResponse.json({ ok: false, error: "Unsupported MetaTrader platform" }, { status: 400 });
    }
    const pendingAccountName = `${platform} Auto Connect`;

    const secret = generateJournalSecret();
    const secretData = {
      journalEnabled: true,
      journalSecretHash: hashJournalSecret(secret),
      journalSecretEncrypted: encryptJournalSecret(secret),
    };

    // Each newly generated key owns a separate account, including pending keys.
    // Reusing a placeholder here could invalidate a key already being installed.
    const account = await prisma.tradingAccount.create({
      data: {
        userId: user.id,
        name: pendingAccountName,
        broker: null,
        platform,
        currency: "USD",
        ...secretData,
      },
      select: { id: true, name: true },
    });

    return NextResponse.json(
      {
        ok: true,
        account,
        secret,
        apiUrl: getMt5JournalApiUrl(request),
        platform,
      },
      { status: 201 }
    );
  } catch (error) {
    const authResponse = authErrorResponse(error);

    if (authResponse) {
      return authResponse;
    }

    if (error instanceof JournalSubscriptionError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status }
      );
    }


    return NextResponse.json(
      { ok: false, error: "Failed to create MT5 quick connection" },
      { status: 500 }
    );
  }
}
