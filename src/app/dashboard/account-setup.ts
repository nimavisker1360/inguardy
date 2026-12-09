"use server";

import prisma from "@/lib/prisma";
import { requireActiveSubscription } from "@/lib/subscription";
import { requireUser } from "@/lib/server-auth";

export async function claimAccountSetupPrompt() {
  const user = await requireUser();
  if (user.accountSetupPromptHandledAt) return false;

  await requireActiveSubscription();

  return prisma.$transaction(async (tx) => {
    const result = await tx.user.updateMany({
      where: { id: user.id, accountSetupPromptHandledAt: null },
      data: { accountSetupPromptHandledAt: new Date() },
    });
    if (result.count === 0) return false;

    const account = await tx.tradingAccount.findFirst({
      where: { userId: user.id },
      select: { id: true },
    });
    return account === null;
  });
}
