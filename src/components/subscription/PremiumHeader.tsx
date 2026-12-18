"use client";

import Link from "next/link";
import { LoaderCircle, LogOut } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { InguardyBrand } from "@/components/layout/InguardyBrand";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth-client";
import { useLanguage } from "@/lib/language-context";

export function PremiumHeader() {
  const { t, language } = useLanguage();
  const [busy, setBusy] = useState(false);
  async function leave() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await signOut();
      if (result.error || !result.data?.success) throw new Error();
      window.location.replace("/");
    } catch {
      setBusy(false);
      toast.error(
        language === "fa"
          ? "خروج انجام نشد. دوباره تلاش کنید."
          : "Could not sign out. Please try again.",
      );
    }
  }

  return (
    <header className="border-b border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex max-w-[1072px] items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <Link
          href="/"
          aria-label={
            language === "fa" ? "صفحه اصلی اینگاردی" : "Inguardy home"
          }
          className="inline-flex dark:brightness-0 dark:invert"
        >
          <InguardyBrand />
        </Link>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-busy={busy}
          onClick={leave}
          className="h-10 gap-2 rounded-xl border-slate-200 bg-transparent px-3 text-sm text-slate-700 shadow-none hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:px-4"
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4 rtl:rotate-180" />
          )}
          {busy ? t("dashboard.auth.signingOut") : t("dashboard.auth.signOut")}
        </Button>
      </div>
    </header>
  );
}
