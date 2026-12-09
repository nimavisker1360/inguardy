"use client";

import { useEffect } from "react";

export function SubscriptionExpiryRefresh({ remainingMs }: { remainingMs: number }) {
  useEffect(() => {
    const expiry = Date.now() + remainingMs;
    let timer: number;

    function checkExpiry() {
      window.clearTimeout(timer);
      const remaining = expiry - Date.now();
      if (remaining <= 0) {
        window.location.reload();
        return;
      }
      timer = window.setTimeout(checkExpiry, Math.min(remaining, 86_400_000));
    }

    checkExpiry();
    document.addEventListener("visibilitychange", checkExpiry);
    window.addEventListener("pageshow", checkExpiry);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkExpiry);
      window.removeEventListener("pageshow", checkExpiry);
    };
  }, [remainingMs]);

  return null;
}
