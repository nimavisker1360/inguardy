"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { weekly } from "@/lib/discipline/analytics";
import { request, fmt, pct } from "./shared";
export function DisciplineCard({ accountId }: { accountId: string }) {
  const [week, set] = useState<ReturnType<typeof weekly>>();
  const query = new URLSearchParams(accountId ? { accountId } : {}).toString();
  useEffect(() => {
    const c = new AbortController();
    set(undefined);
    request<ReturnType<typeof weekly>>("?card&" + query, undefined, c.signal)
      .then((w) => {
        if (!c.signal.aborted) set(w);
      })
      .catch(() => set(undefined));
    return () => c.abort();
  }, [query]);
  if (!week) return null;
  return (
    <section className="my-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Trading Discipline</h2>Week of{" "}
        {week.start} UTC
      </div>
      {week.reviewed ? (
        <>
          <span>
            Score <b>{fmt(week.score)}</b>
          </span>
          <span>
            Weekly change <b>{fmt(week.scoreChange, " pts")}</b>
          </span>
          <span>
            Pre-trade completion <b>{pct(week.preTrade)}</b>
          </span>
          <span>
            Critical violations <b>{fmt(week.critical)}</b>
          </span>
        </>
      ) : (
        <Link className="underline" href="/journal/checklists">
          Link a pre-trade check and review a trade to get started.
        </Link>
      )}
      <Link
        className="ms-auto font-semibold text-blue-600 dark:text-blue-300"
        href={"/journal/analytics/discipline?" + query}
      >
        View Full Report →
      </Link>
    </section>
  );
}
