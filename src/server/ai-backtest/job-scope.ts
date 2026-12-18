import { Prisma } from "@prisma/client";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";

// Older, real jobs have no sandboxOwner key. A reset gives the mock ledger
// a new owner and therefore a new history and separate run limits.
export function jobScope(userId: string): Prisma.AiBacktestJobWhereInput {
  const owner = personalSandbox(userId);
  return {
    userId,
    input: { path: ["sandboxOwner"], equals: owner ?? Prisma.DbNull },
  };
}
