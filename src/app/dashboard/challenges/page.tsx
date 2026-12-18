import {canAccessFeature} from "@/server/entitlements"
import prisma from "@/lib/prisma";
import { toolOwner } from "@/server/plan-tools";
import {
  linkedAccounts,
  standings,
  weekStart,
} from "@/server/weekly-challenge";
import { ChallengeBoard } from "./ChallengeBoard";

export default async function Challenges() {
  const { id } = await toolOwner();
  const now = new Date(),
    week = weekStart(now);
  const [accounts, entry, rows] = await Promise.all([
    linkedAccounts(id),
    prisma.verifiedChallengeEntry.findFirst({
      where: { userId: id, week },
      select: { accountId: true },
    }),
    (await canAccessFeature(id,'leaderboard'))?standings(id, week, now):[],
  ]);
  return (
    <ChallengeBoard
      accounts={accounts}
      joined={entry?.accountId}
      rows={rows}
      week={week.toISOString().slice(0, 10)}
    />
  );
}
