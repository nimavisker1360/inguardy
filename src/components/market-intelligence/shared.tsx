"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Maximize2, Minimize2, Radio, Unplug } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import type { Source } from "@/lib/market-intelligence/types";
import "./market.css";

export const control = "inline-flex min-h-9 max-w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--mi-border)] bg-[var(--mi-card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--mi-text)] transition hover:border-[var(--mi-accent)] disabled:cursor-not-allowed disabled:opacity-50";
export const activeControl = "border-[var(--mi-accent)] bg-[var(--mi-cyan)] text-[var(--mi-accent)]";
export const muted = "text-[var(--mi-muted)]";
export const numeric = "font-mono tabular-nums [unicode-bidi:isolate]";
export function useMarketLanguage() {
  const { language } = useLanguage();
  return { language, tr: (en: string, fa: string) => language === "fa" ? fa : en };
}
export function number(value: number | null | undefined, digits = 5) {
  return value == null || !Number.isFinite(value) ? "—" : new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(value);
}
export function signed(value: number | null | undefined) {
  return value == null ? "—" : (value > 0 ? "+" : "") + number(value, 2) + "%";
}

export function Panel({ children, title, aside, className = "" }: { children: ReactNode; title?: string; aside?: ReactNode; className?: string }) {
  return <section className={`min-w-0 overflow-hidden rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)] ${className}`}>
    {title && <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-[var(--mi-border)] px-4 py-2"><h2 className="text-sm font-semibold">{title}</h2>{aside}</header>}
    {children}
  </section>;
}
export function Metric({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return <div className="min-w-0 rounded-xl border border-[var(--mi-border)] bg-[var(--mi-card)] p-3 sm:p-4">
    <div className={`text-xs font-medium ${muted}`}>{label}</div>
    <div className={`mt-1.5 break-words text-lg font-semibold sm:text-xl ${numeric}`}>{value}</div>
    {detail && <div className={`mt-1 text-[11px] ${muted}`}>{detail}</div>}
  </div>;
}
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "amber" }) {
  const color = tone === "green" ? "text-[var(--mi-positive)]" : tone === "amber" ? "text-[var(--mi-warning)]" : "text-[var(--mi-accent)]";
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-current px-2 py-0.5 text-[10px] font-bold tracking-wide ${color}`}>{children}</span>;
}
export function SourceBadge({ source }: { source?: Source | null }) {
  if (!source || source.classification === "UNAVAILABLE") return <Badge tone="amber">UNAVAILABLE</Badge>;
  const label = source.freshness === "stale" ? "STALE" : source.classification === "VERIFIED_LIVE" ? "LIVE" : source.classification === "VERIFIED_DELAYED" ? "DELAYED" : source.classification;
  return <Badge tone={label === "LIVE" ? "green" : "amber"}><Radio size={10} aria-hidden="true" />{label}</Badge>;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="grid min-h-40 place-items-center px-5 py-8 text-center">
    <div className="max-w-sm"><div className="mx-auto mb-3 grid size-10 place-items-center rounded-lg bg-[var(--mi-cyan)] text-[var(--mi-accent)]"><Unplug size={18} aria-hidden="true" /></div>
      <p className="text-sm font-semibold">{title}</p><div className={`mt-1 text-xs leading-5 ${muted}`}>{children}</div></div>
  </div>;
}
export function Loading() {
  return <div className="animate-pulse space-y-3 p-5" role="status" aria-label="Loading market data">
    {[0, 1, 2].map(row => <div key={row} className="h-9 rounded bg-[var(--mi-soft)]" />)}
  </div>;
}
export function Fullscreen({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const [active, setActive] = useState(false);
  const [fallback, setFallback] = useState(false);
  const { tr } = useMarketLanguage();
  useEffect(() => {
    const change = () => setActive(document.fullscreenElement === target.current);
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setFallback(false); };
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("fullscreenchange", change); document.removeEventListener("keydown", escape); };
  }, [target]);
  useEffect(() => {
    const element = target.current;
    if (!fallback || !element) return;
    const classes = ["fixed", "inset-0", "z-[100]", "overflow-auto", "bg-[var(--mi-bg)]", "p-4"];
    element.classList.add(...classes);
    return () => { element.classList.remove(...classes); };
  }, [fallback, target]);
  const Icon = active || fallback ? Minimize2 : Maximize2;
  const label = active || fallback ? tr("Exit fullscreen", "خروج از تمام صفحه") : tr("Fullscreen", "تمام صفحه");
  return <button type="button" className={control} aria-label={label} title={label} onClick={async () => {
    if (fallback) return setFallback(false);
    if (active) return void document.exitFullscreen().catch(() => undefined);
    try { await target.current?.requestFullscreen(); } catch { setFallback(true); }
  }}><Icon size={15} aria-hidden="true" /><span className="hidden sm:inline">{label}</span></button>;
}
