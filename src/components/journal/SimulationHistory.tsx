"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
type Edition = {
  bookId: string;
  name: string;
  version: number;
  description: string;
  summary: string;
  rules: string[];
  ready: boolean | null;
  runs: { id: string; label: string; kind: string }[];
};
export function SimulationHistory({ bookId, runId }: { bookId?: string; runId?: string }) {
  const [editions, set] = useState<Edition[]>([]),
    [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/journal/playbooks/ai?" + new URLSearchParams(bookId ? { book: bookId } : { run: runId! }), {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        set((await r.json()).editions);
        fail(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [bookId, runId]);
  if (failed) return <p>Could not load simulation history.</p>;
  if (!editions.length) return null;
  return (
    <section id="simulations" className="panel scroll-mt-24 space-y-3 rounded-xl border border-slate-300/30 p-4">
      <h2>Simulated results</h2>
      <p className="muted">These tests are excluded from live trade statistics.</p>
      {editions.map((e) => (
        <div className="inset space-y-2" key={e.bookId + e.version}>
          <Link className="font-semibold" href={"/journal/playbooks/" + e.bookId}>
            <bdi>{e.name}</bdi> · v{e.version}
          </Link>
          {runId && (
            <Link
              className="block text-blue-500 underline"
              href={"/journal/playbooks/" + e.bookId + "#simulations"}
            >
              Compare Strategy Versions
            </Link>
          )}
          {e.ready === false && <p>Descriptive only · Edit with AI to resolve requirements.</p>}
          {!e.runs.length && <p className="muted">No completed simulation for this version.</p>}
          {e.runs.map((r) => (
            <Link className="block text-blue-500 underline" key={r.id} href={"/dashboard/backtest/ai?job=" + r.id}>
              {r.label} · {r.kind === "manual" ? "Manual link" : "View report"}
            </Link>
          ))}
        </div>
      ))}
      {bookId && (
        <details>
          <summary className="font-semibold">Compare Strategy Versions</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {editions.map((e, index) => {
              const older = editions[index + 1];
              return (
                <div key={e.version} className="inset space-y-2">
                  <h3>
                    v{e.version} · {e.name}
                  </h3>
                  <p dir="auto">{e.description}</p>
                  <p>{e.summary}</p>
                  {e.rules.map((r, i) => (
                    <p dir="auto" key={i}>
                      {older && !older.rules.includes(r) ? "＋ " : ""}
                      {r}
                    </p>
                  ))}
                  {older?.rules
                    .filter((r) => !e.rules.includes(r))
                    .map((r, i) => (
                      <del className="muted block" key={i}>
                        {r}
                      </del>
                    ))}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}
