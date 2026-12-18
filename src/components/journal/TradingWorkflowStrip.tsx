"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenCheck, ClipboardCheck, ListChecks, PlaySquare } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { cn } from "@/lib/utils";
import { TradingWorkflowGuide } from "./TradingWorkflowGuide";

const steps = [
  {
    label: "Playbooks",
    labelFa: "پلی‌بوک‌ها",
    href: "/journal/playbooks",
    icon: PlaySquare,
  },
  {
    label: "Checklists",
    labelFa: "چک‌لیست‌ها",
    href: "/journal/checklists",
    icon: ClipboardCheck,
  },
  {
    label: "Trades",
    labelFa: "معاملات",
    href: "/journal",
    aliases: ["/dashboard/trades"],
    icon: ListChecks,
  },
  {
    label: "Daily Journal",
    labelFa: "ژورنال روزانه",
    href: "/dashboard/daily-journal",
    icon: BookOpenCheck,
  },
];

function isActiveStep(pathname: string, href: string, aliases: string[] = []) {
  if (href === "/journal" && pathname.startsWith("/journal/"))
    return /^\/journal\/(?!playbooks(?:\/|$)|checklists(?:\/|$)|calendar(?:\/|$)|analytics(?:\/|$))[^/]+\/?$/.test(
      pathname,
    );
  return [href, ...aliases].some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function TradingWorkflowStrip() {
  const pathname = usePathname();
  const { language } = useLanguage();
  const current = steps.findIndex((step) => isActiveStep(pathname, step.href, step.aliases));

  return (
    <div
      data-dashboard-tour="workflow"
      className="@container mb-5 flex flex-wrap items-center gap-2 overflow-hidden rounded-lg border border-slate-800 bg-[#0F172A] p-3 shadow-sm"
    >
      <div className="grid w-full grid-cols-2 items-center gap-2 @min-[33rem]:flex @min-[33rem]:w-auto">
        {steps.map((step, index) => {
          const Icon = step.icon;
          const active = index === current;

          return (
            <div key={step.href} className="flex shrink-0 items-center gap-2">
              <Link
                href={step.href}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border px-2 text-xs font-semibold transition @min-[33rem]:px-3",
                  active
                    ? "border-blue-500/40 bg-blue-600/15 text-blue-100"
                    : "border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-700 hover:bg-slate-800",
                )}
              >
                <Icon className={cn("h-4 w-4", active ? "text-blue-300" : "text-slate-500")} />
                {language === "fa" ? step.labelFa : step.label}
              </Link>
              {index < steps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="hidden text-xs font-semibold text-slate-600 @min-[33rem]:inline"
                >
                  /
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <TradingWorkflowGuide key={pathname} initialStep={Math.max(current, 0)} />
    </div>
  );
}
