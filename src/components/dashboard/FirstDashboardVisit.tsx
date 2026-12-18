"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Entry } from "@/components/dna/Entry";
import { useRouter } from "next/navigation";
import { claimAccountSetupPrompt } from "@/app/dashboard/account-setup";

export function FirstDashboardVisit({ children, from, assessment }: {
  assessment?: boolean;
  children: ReactNode;
  from: "dashboard" | "home";
}) {
  const [offer,setOffer]=useState(false);
  const router = useRouter();
  const request = useRef<Promise<boolean> | null>(null);
  const [showDashboard, setShowDashboard] = useState(false);

  useEffect(() => {
    let active = true;
    request.current ??= claimAccountSetupPrompt();

    void request.current.then((showPrompt) => {
      if (!active) return;

      if(showPrompt && assessment){setOffer(true)} else if (showPrompt) {
        router.replace(`/dashboard/accounts/new?from=${from}`);
      } else {
        setShowDashboard(true);
      }
    }).catch(() => {
      if (active) setShowDashboard(true);
    });

    return () => { active = false; };
  }, [from, router, assessment]);

  if(offer)return <Entry onLater={()=>router.replace(`/dashboard/accounts/new?from=${from}`)} />;
  return showDashboard ? children : null;
}
