"use client";
import {assessmentLength} from "@/lib/assessment-format";
import Link from "next/link";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { PERSIAN_LANGUAGE_ENABLED } from "@/lib/language-preferences";
import { Fingerprint } from "lucide-react";
export function Entry({
  fa: lang,
  onLater,
}: {
  fa?: boolean;
  onLater?: () => void;
}) {
  const fa = PERSIAN_LANGUAGE_ENABLED && !!lang;
  const [state, set] = useState("");
  useEffect(() => {
    fetch("/api/assessment")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (v) => v && set(v.rows.length ? (v.ready ? "due" : "history") : "new"),
      )
      .catch(() => {});
  }, []);
  if (!state && !onLater) return null;
  return (
    <div
      dir={fa ? "rtl" : "ltr"}
      className="flex flex-wrap gap-3 items-center rounded-2xl border border-blue-300/40 bg-blue-50 dark:bg-slate-900 p-4 mb-4 text-slate-950 dark:text-white"
    >
      <Fingerprint className="text-blue-500" />
      <div className="grow">
        <b>Trader DNA</b>
        <p className="text-sm">
          {!state || state === "new"
            ? assessmentLength(fa) + (fa ? " · رایگان" : " · Free")
            : state === "due"
              ? fa
                ? "ارزیابی مجدد رایگان آماده است"
                : "Your free reassessment is ready"
              : fa
                ? "ادامه آزمون و مشاهده گزارش‌ها"
                : "Resume or view your reports"}
        </p>
      </div>
      <Button asChild>
        <Link href={fa ? "/assessment?lang=fa" : "/assessment"}>
          {fa ? "مشاهده آزمون" : "Open assessment"}
        </Link>
      </Button>
      <Button variant="outline" onClick={onLater ?? (() => set(""))}>
        {fa ? "بعداً" : "Later"}
      </Button>
      {onLater && (
        <Link href="/dashboard/academy">
          {fa ? "ادامه مسیر" : "Continue learning"}
        </Link>
      )}
    </div>
  );
}
export function DashboardEntry() {
  const { language } = useLanguage();
  return <Entry fa={language === "fa"} />;
}
