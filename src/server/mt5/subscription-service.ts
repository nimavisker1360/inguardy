import {canAccessFeature} from "@/server/entitlements"
import prisma from "@/lib/prisma";
import { isAdminUser } from "@/lib/server-auth";
import { getActiveSubscription } from "@/lib/subscription";

export class JournalSubscriptionError extends Error {
  status = 403;

  constructor(message = "Subscription expired") {
    super(message);
    this.name = "JournalSubscriptionError";
  }
}

async function getJournalSubscriptionStatus(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true },
  });

  if (!user) return null;
  if (isAdminUser(user)) return "Connected";
  return await canAccessFeature(userId,'sync') ? (await getActiveSubscription(userId))?.status ?? null : null;
}

export async function assertUserCanUseJournal(userId: string) {
  if (!await getJournalSubscriptionStatus(userId)) {
    throw new JournalSubscriptionError();
  }
}

export async function getJournalAccessState(userId: string) {
  const status = await getJournalSubscriptionStatus(userId);

  return {
    canUseJournal: Boolean(status),
    status: status ?? "Subscription Required",
    message: status ? null : "Journal sync disabled. Renew your subscription to resume syncing trades.",
  };
}
