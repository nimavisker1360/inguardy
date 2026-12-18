import type { Prisma } from "@prisma/client";

export function getAdminEmails() {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function activeSubscriptionWhere(now = new Date()): Prisma.SubscriptionWhereInput {
  return {
    startedAt: { lte: now },
    expiresAt: { gt: now },
    OR: [
      { status: "TRIAL", plan: { isTrial: true } },
      { status: { in: ["ACTIVE", "MANUAL"] }, plan: { isFree: false, isTrial: false } },
    ],
  };
}

export function subscribedUserWhere(now = new Date()): Prisma.UserWhereInput {
  return {
    OR: [
      { role: "ADMIN" },
      ...getAdminEmails().map((email): Prisma.UserWhereInput => ({
        email: { equals: email, mode: "insensitive" },
      })),
      { subscriptions: { some: activeSubscriptionWhere(now) } },
    ],
  };
}
