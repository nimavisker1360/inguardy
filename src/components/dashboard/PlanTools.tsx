"use client";
import Link from "next/link";
import { Award, BrainCircuit, Trophy, ArrowUpRight } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

export function PlanTools({ tier }: { tier: string | null }) {
  const fa = useLanguage().language === "fa";
  if (tier !== "COACH" && tier !== "FULL_PATH") return null;
  const tools = [
    {
      label: fa ? "بررسی هیجان" : "Tilt Check",
      Icon: BrainCircuit,
      path: "/dashboard/tilt-check",
    },
    {
      label: fa ? "چالش و رتبه‌بندی" : "Challenge & leaderboard",
      Icon: Trophy,
      path: "/dashboard/challenges",
    },
    ...(tier === "FULL_PATH"
      ? [
          {
            label: fa ? "گواهی پایان دوره" : "Completion certificate",
            Icon: Award,
            path: "/dashboard/academy/certificate",
          },
        ]
      : []),
  ];
  return (
    <nav
      dir={fa ? "rtl" : "ltr"}
      aria-label={fa ? "امکانات پلن" : "Plan tools"}
      className="mb-5 grid gap-2 sm:grid-flow-col sm:auto-cols-fr"
    >
      {tools.map(({ label, Icon, path }) => (
        <Link
          prefetch={false}
          key={path}
          href={path}
          className="flex min-h-14 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 shadow-sm transition hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <Icon
            className="shrink-0 text-blue-600 dark:text-blue-400"
            size={20}
          />
          <span className="grow">{label}</span>
          <ArrowUpRight className="shrink-0 text-slate-400" size={15} />
        </Link>
      ))}
    </nav>
  );
}
