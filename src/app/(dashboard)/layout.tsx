import { entitlement } from "@/server/payments/whop-sandbox/personal";
import { SandboxBadge } from "@/components/subscription/SandboxBadge";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { SubscriptionExpiryRefresh } from "@/components/subscription/SubscriptionExpiryRefresh";
import { SubscriptionStatusBanner } from "@/components/subscription/SubscriptionStatusBanner";
import { DASHBOARD_THEME_COOKIE_KEY, parseDashboardTheme } from "@/lib/dashboard-theme";
import { getCurrentUser, getSession, isAdminPanelOnlyUser, isAdminUser } from "@/lib/server-auth";
import { marketAccess } from "@/server/market-intelligence/access";
import {
  getSubscriptionShellState,
  requireActiveSubscription,
  SubscriptionAccessError,
} from "@/lib/subscription";

export default async function DashboardRouteGroupLayout({ children }: { children: ReactNode }) {
  const session = await getSession();

  if (!session) {
    redirect("/login?redirect=/dashboard");
  }

  const user = await getCurrentUser();

  if (isAdminPanelOnlyUser(user)) {
    redirect("/admin/dashboard");
  }

  let activeSubscription: Awaited<ReturnType<typeof requireActiveSubscription>> = null;

  try {
    activeSubscription = await requireActiveSubscription();
  } catch (error) {
    if (error instanceof SubscriptionAccessError) {
      redirect("/premium?reason=subscription-required");
    }

    throw error;
  }
  const { banner, subscription } = await getSubscriptionShellState(session.user.id, activeSubscription);
  const [cookieStore, market] = await Promise.all([cookies(), user ? marketAccess(user).catch(() => null) : null]);
  const initialTheme = parseDashboardTheme(cookieStore.get(DASHBOARD_THEME_COOKIE_KEY)?.value);
  const subscriptionBanner = banner ? (
    <SubscriptionStatusBanner
      title={banner.title}
      titleFa={banner.titleFa}
      tone={banner.tone as "info" | "warning" | "neutral" | "trial"}
      subscription={subscription}
      href={banner.href}
      buttonText={banner.buttonText}
      buttonTextFa={banner.buttonTextFa}
      dismissible={false}
    />
  ) : null;

  return (
    <DashboardShell
      showAdmin={isAdminUser(user)}
      showMarket={market?.market}
      showRadar={Boolean(market?.simulation || market?.demo)}
      initialTheme={initialTheme}
      userId={session.user.id}
      userName={user?.name}
      userEmail={user?.email}
      userImage={user?.image}
      topContent={<><SandboxBadge />{subscriptionBanner}</>}
    >
      {activeSubscription && <SubscriptionExpiryRefresh remainingMs={activeSubscription.expiresAt.getTime() - (entitlement(session.user.id)?.now??Date.now())} />}
      {children}
    </DashboardShell>
  );
}
