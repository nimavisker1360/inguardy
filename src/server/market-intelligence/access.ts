import {getUserEntitlements} from "@/server/entitlements"
import { getActiveSubscription } from "@/lib/active-subscription";
import { isAdminUser } from "@/lib/server-auth";

import { getMarketSettings, marketLicense } from "./settings";

type UserIdentity = { id: string; email?: string | null; role?: string | null };
export async function marketAccess(user: UserIdentity) {
  const settings = await getMarketSettings();
  const admin = isAdminUser(user);
  const paid = !admin && settings.enabled && (settings.access === "paid" || settings.radarAccess === "paid")
    ? !!(await getActiveSubscription(user.id).then(s=>s && !s.plan.isTrial && !s.plan.isFree)) : false;
  const allowed = (rule: typeof settings.access) => admin || rule === "authenticated" || (rule === "paid" && paid);
  const market = settings.enabled && allowed(settings.access);
  const level=admin?'advanced':(await getUserEntitlements(user.id)).rights.radar.mode
  const radar = level!=='disabled' && market && settings.radar && allowed(settings.radarAccess);
  return {
    settings, admin, market, radar, ownedFeed:radar && (level==='basic'||level==='advanced'),
    simulation: radar && settings.simulation,
    demo: level==='advanced' && radar && settings.lmax && (admin || (settings.lmaxPublic && marketLicense().lmaxPublic)),
  };
}
