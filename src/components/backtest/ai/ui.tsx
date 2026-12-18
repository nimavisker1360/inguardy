import type { ReactNode } from "react";

export type Translate = (persian: string, english: string) => string;
export const field = "mt-1.5 block w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
export const button = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";
export const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50";
export const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950 sm:p-5";
export const muted = "text-sm leading-relaxed text-slate-500 dark:text-slate-400";
export const errorStyle = "whitespace-pre-line rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200";

export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`block min-w-0 text-sm font-medium ${wide ? "sm:col-span-2" : ""}`}>{label}{children}</label>;
}

export function Numeric({ label, value, onChange, min = 0, max }: {
  label: string; value: number | null; onChange: (value: number | null) => void; min?: number; max?: number;
}) {
  return <Field label={label}><input className={field} type="number" step="any" min={min} max={max} dir="ltr" value={value ?? ""}
    onChange={event => onChange(event.currentTarget.value === "" ? null : event.currentTarget.valueAsNumber)} /></Field>;
}
