import Link from "next/link";
import {growthNav} from "@/server/growth";
import { entitlement } from "@/server/payments/whop-sandbox/personal";
import { SandboxBadge } from "@/components/subscription/SandboxBadge";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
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

export default async function DashboardLayout({ children }: { children: ReactNode }) {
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
      if((await headers()).get("x-inguardy-academy")!=="1")redirect("/premium?reason=subscription-required");
    }

    else throw error;
  }
  const { banner, subscription } = activeSubscription ? await getSubscriptionShellState(session.user.id, activeSubscription):{banner:null,subscription:null};
  const [cookieStore, market] = await Promise.all([cookies(), user ? marketAccess(user).catch(() => null) : null]);
  const growth=activeSubscription?await growthNav(session.user.id).catch(()=>null):null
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
      showGrowth={!!growth}
      showMarket={market?.market}
      showRadar={Boolean(market?.simulation || market?.demo)}
      initialTheme={initialTheme}
      userId={session.user.id}
      userName={user?.name}
      userEmail={user?.email}
      userImage={user?.image}
      topContent={<><SandboxBadge />{subscriptionBanner}{!!growth?.day && <Link href="/dashboard/growth-plan" className="mb-4 block rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-sm font-semibold text-teal-800 dark:text-teal-200">My Growth Plan · Day {growth.day} is ready. Open today’s practice →</Link>}</>}
    >
      {activeSubscription && <SubscriptionExpiryRefresh remainingMs={activeSubscription.expiresAt.getTime() - (entitlement(session.user.id)?.now??Date.now())} />}
      {children}
    </DashboardShell>
  );
}
