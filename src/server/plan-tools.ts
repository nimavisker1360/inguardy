import { getActiveSubscription } from "@/lib/active-subscription";
import { getCurrentUser, isAdminPanelOnlyUser } from "@/lib/server-auth";
import { redirect } from "next/navigation";

export async function paidTier(id: string) {
  const s = await getActiveSubscription(id);
  const tier = s?.plan.tier;
  return s &&
    !s.plan.isTrial &&
    !s.plan.isFree &&
    (tier === "COACH" || tier === "FULL_PATH")
    ? tier
    : null;
}

export async function toolOwner(fullOnly = false) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (isAdminPanelOnlyUser(user)) redirect("/admin/dashboard");
  const tier = await paidTier(user.id);
  if (!tier || (fullOnly && tier !== "FULL_PATH"))
    redirect("/premium?reason=subscription-required");
  return { id: user.id, name: user.name };
}
