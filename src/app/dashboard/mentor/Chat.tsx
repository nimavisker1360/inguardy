"use client";
import { useState } from "react";
export default function Chat({ cost, days }: { cost: number; days: number[] }) {
  const [pending, set] = useState(false),
    [log, add] = useState<string[]>([]);
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending) return;
        set(true);
        const form = new FormData(e.currentTarget),
          question = String(form.get("question"));
        try {
          const r = await fetch("/api/dashboard/mentor", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ days: Number(form.get("days")), question }),
          });
          const v = await r.json();
          add((old) => [
            ...old,
            question,
            r.ok
              ? v.title + " · " + v.hits + " / " + v.n + " — " + v.exercise
              : v.error,
          ]);
        } catch {
          add((old) => [
            ...old,
            "Review unavailable. Check your AI usage before retrying.",
          ]);
        } finally {
          set(false);
        }
      }}
    >
      <h2 className="text-xl font-semibold">Mentor chat</h2>
      <div aria-live="polite">
        {log.map((x, i) => (
          <p className="break-words" key={i}>
            {x}
          </p>
        ))}
      </div>
      <select
        className="rounded border bg-transparent p-2"
        name="days"
        aria-label="Review period"
      >
        {days.map((d) => (
          <option key={d} value={d}>
            {d === 7 ? "Weekly" : "Monthly"} AI review · {d} days
          </option>
        ))}
      </select>
      <input
        required
        name="question"
        maxLength={400}
        className="rounded border bg-transparent p-3"
        placeholder="Which habit should I practise?"
        aria-label="Ask about a habit"
      />
      <button
        disabled={pending}
        className="rounded-lg bg-emerald-800 p-3 text-white"
      >
        {pending
          ? "Reviewing…"
          : "Match a practice exercise · " + cost + " AI credits"}
      </button>
    </form>
  );
}
