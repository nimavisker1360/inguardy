import { prisma } from "@/lib/prisma";
import { isAdminUser } from "@/lib/server-auth";
import { activeSubscriptionWhere } from "@/lib/subscription-policy";
import { getMarketSettings, marketLicense } from "./settings";

type UserIdentity = { id: string; email?: string | null; role?: string | null };
export async function marketAccess(user: UserIdentity) {
  const settings = await getMarketSettings();
  const admin = isAdminUser(user);
  const paid = !admin && settings.enabled && (settings.access === "paid" || settings.radarAccess === "paid")
    ? Boolean(await prisma.subscription.findFirst({
      where: { userId: user.id, ...activeSubscriptionWhere(), plan: { isFree: false, isTrial: false } },
      select: { id: true },
    })) : false;
  const allowed = (rule: typeof settings.access) => admin || rule === "authenticated" || (rule === "paid" && paid);
  const market = settings.enabled && allowed(settings.access);
  const radar = market && settings.radar && allowed(settings.radarAccess);
  return {
    settings, admin, market, radar,
    simulation: radar && settings.simulation,
    demo: radar && settings.lmax && (admin || (settings.lmaxPublic && marketLicense().lmaxPublic)),
  };
}
