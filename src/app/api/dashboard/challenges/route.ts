import { NextResponse } from "next/server";
import { z } from "zod";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import { getCurrentUser, isAdminPanelOnlyUser } from "@/lib/server-auth";
import prisma from "@/lib/prisma";
import { paidTier } from "@/server/plan-tools";
import { joinWeek, weekStart } from "@/server/weekly-challenge";

const command = z.union([
  z.strictObject({
    action: z.literal("join"),
    accountId: z.string().min(1).max(128),
    week: z.string().length(10),
  }),
  z.strictObject({ action: z.literal("leave") }),
]);

export async function POST(req: Request) {
  const respond = (status: number) =>
    NextResponse.json(
      { ok: status === 200 },
      { status, headers: { "Cache-Control": "private, no-store" } },
    );
  if (req.headers.get("origin") !== new URL(getConfiguredSiteUrl()).origin)
    return respond(403);
  const user = await getCurrentUser();
  if (!user || isAdminPanelOnlyUser(user) || !(await paidTier(user.id)))
    return respond(403);
  const cmd = command.safeParse(await req.json().catch(() => null));
  if (!cmd.success) return respond(400);
  if (cmd.data.action === "leave") {
    await prisma.verifiedChallengeEntry.deleteMany({
      where: { userId: user.id },
    });
    return respond(200);
  }
  const week = weekStart(new Date());
  if (cmd.data.week !== week.toISOString().slice(0, 10)) return respond(409);
  return respond(
    (await joinWeek(user.id, cmd.data.accountId, week)) ? 200 : 403,
  );
}
