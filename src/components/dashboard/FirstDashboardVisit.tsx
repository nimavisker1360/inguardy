"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { claimAccountSetupPrompt } from "@/app/dashboard/account-setup";

export function FirstDashboardVisit({ children, from }: {
  children: ReactNode;
  from: "dashboard" | "home";
}) {
  const router = useRouter();
  const request = useRef<Promise<boolean> | null>(null);
  const [showDashboard, setShowDashboard] = useState(false);

  useEffect(() => {
    let active = true;
    request.current ??= claimAccountSetupPrompt();

    void request.current.then((showPrompt) => {
      if (!active) return;

      if (showPrompt) {
        router.replace(`/dashboard/accounts/new?from=${from}`);
      } else {
        setShowDashboard(true);
      }
    }).catch(() => {
      if (active) setShowDashboard(true);
    });

    return () => { active = false; };
  }, [from, router]);

  return showDashboard ? children : null;
}
