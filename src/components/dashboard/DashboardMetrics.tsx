import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const metricValueClass = "min-w-0 text-[21px] font-semibold leading-7 tracking-tight tabular-nums [overflow-wrap:anywhere]";

export function ProfitRing({ value, hasResults }: { value: number; hasResults: boolean }) {
  const safe = Math.max(0, Math.min(100, value));
  return (
    <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="16" cy="16" r="12" fill="none" strokeWidth="3" className={hasResults ? "stroke-rose-300 dark:stroke-rose-400/70" : "stroke-slate-300 dark:stroke-slate-700"} />
      <circle cx="16" cy="16" r="12" pathLength="100" fill="none" strokeWidth="3" strokeDasharray={`${safe} 100`} className="stroke-emerald-500 dark:stroke-emerald-400" />
    </svg>
  );
}

export function SemiGauge({ value, hasResults }: { value: number; hasResults: boolean }) {
  const safe = Math.max(0, Math.min(100, value));
  return (
    <svg viewBox="0 0 56 30" className="h-7 w-12 min-w-7 shrink" aria-hidden="true">
      <path d="M 4 27 A 24 24 0 0 1 52 27" fill="none" strokeWidth="3.5" strokeLinecap="round" className={hasResults ? "stroke-rose-300 dark:stroke-rose-400/70" : "stroke-slate-300 dark:stroke-slate-700"} />
      {safe > 0 && <path d="M 4 27 A 24 24 0 0 1 52 27" pathLength="100" fill="none" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${safe} 100`} className="stroke-emerald-500 dark:stroke-emerald-400" />}
    </svg>
  );
}

export function ResultCounts({ counts, labels }: { counts: [number, number, number]; labels: [string, string, string] }) {
  const dotColors = ["bg-emerald-500", "bg-slate-400", "bg-rose-400"];
  return (
    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] font-medium leading-4 tabular-nums text-slate-500 dark:text-slate-400">
      {counts.map((count, index) => (
        <span key={labels[index]} title={labels[index]} className="inline-flex items-center gap-1">
          <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", dotColors[index])} />
          <span className="sr-only">{labels[index]}: </span>
          {count}
        </span>
      ))}
    </div>
  );
}

export function MetricCard({ label, value, badge, indicator, detail, className, valueClassName }: {
  label: string;
  value: string;
  badge?: string;
  indicator?: ReactNode;
  detail?: ReactNode;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <dl className={cn("min-h-[100px] min-w-0 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-[#111827] sm:px-4", className)}>
      <dt className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium leading-4 text-slate-600 dark:text-slate-300">
        {label}
        {badge && <bdi className="rounded bg-slate-100 px-1.5 text-[10px] font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">{badge}</bdi>}
      </dt>
      <dd className="mt-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <bdi className={cn(metricValueClass, "text-slate-950 dark:text-white", valueClassName)}>{value}</bdi>
          {indicator}
        </div>
        {detail && <div className="mt-1">{detail}</div>}
      </dd>
    </dl>
  );
}
