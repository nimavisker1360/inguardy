import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DASHBOARD_THEME_COOKIE_KEY, parseDashboardTheme } from "@/lib/dashboard-theme";
import { getCurrentUser, isAdminUser } from "@/lib/server-auth";
import { marketPath } from "@/lib/market-intelligence/types";
import { marketAccess } from "@/server/market-intelligence/access";

const viewer = cache(async () => {
  const user = await getCurrentUser();
  if (!user) redirect("/login?redirect=" + marketPath);
  return { user, access: await marketAccess(user) };
});

export default async function MarketLayout({ children }: { children: ReactNode }) {
  const [{ user, access }, cookieStore] = await Promise.all([viewer(), cookies()]);
  return <DashboardShell initialTheme={parseDashboardTheme(cookieStore.get(DASHBOARD_THEME_COOKIE_KEY)?.value)}
    userId={user.id} userName={user.name} userEmail={user.email} userImage={user.image}
    showAdmin={isAdminUser(user)} showMarket={access.market} showRadar={access.radar}>{children}</DashboardShell>;
}
