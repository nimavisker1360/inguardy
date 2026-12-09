"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isJournalWorkflowPath } from "@/components/dashboard/DashboardSidebarNavigation";
import { TradingWorkflowStrip } from "@/components/journal/TradingWorkflowStrip";
import type { DashboardTheme } from "@/lib/dashboard-theme";

export function JournalShell({
  children,
  topContent,
  initialTheme = "light",
  showAdmin = false,
  showMarket = false,
  showRadar = false,
}: {
  children: ReactNode;
  topContent?: ReactNode;
  initialTheme?: DashboardTheme;
  showAdmin?: boolean;
  showMarket?: boolean;
  showRadar?: boolean;
}) {
  const pathname = usePathname();

  return (
    <DashboardShell topContent={topContent} initialTheme={initialTheme} showAdmin={showAdmin} showMarket={showMarket} showRadar={showRadar}>
      {isJournalWorkflowPath(pathname) ? <TradingWorkflowStrip /> : null}
      {children}
    </DashboardShell>
  );
}
