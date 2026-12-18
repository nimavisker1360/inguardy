"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { refreshCredits } from "../AIUsageIndicator";
export function SandboxSync({ initial }: { initial: string }) {
  const router = useRouter();
  useEffect(() => {
    let active = true,
      pending = false,
      previous = initial;
    async function check() {
      if (!active || document.hidden || pending) return;
      pending = true;
      try {
        const r = await fetch("/api/account/whop-sandbox?version=1", {
          cache: "no-store",
        });
        if (!r.ok && r.status !== 403) return;
        const v = r.ok ? (await r.json()).version : "disabled";
        if (active && v !== previous) {
          previous = v;
          refreshCredits();
          window.dispatchEvent(new Event("sandbox-change"));
          router.refresh();
        }
      } catch {
      } finally {
        pending = false;
      }
    }
    const timer = setInterval(check, 10000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [initial, router]);
  return null;
}
