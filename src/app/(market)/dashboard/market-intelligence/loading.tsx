export default function Loading() {
  return <div role="status" aria-label="Loading Market Intelligence" className="space-y-4 motion-safe:animate-pulse">
    <div className="h-28 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
    <div className="h-72 rounded-xl bg-slate-200/70 dark:bg-slate-800" />
  </div>;
}
