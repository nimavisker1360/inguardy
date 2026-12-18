import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server-auth";
import { mentor } from "@/server/mentor";
import Chat from "./Chat";
export const dynamic = "force-dynamic";
export default async function Mentor() {
  const u = await requireUser();
  const data = await mentor(u.id);
  if (!data) notFound();
  const card =
    "rounded-2xl border border-slate-300 p-5 space-y-3 dark:border-slate-700";
  if (data.preview)
    return (
      <main className={card}>
        <strong>Coach preview</strong>
        <h1>AI Trading Mentor</h1>
        <p>
          Full Path reviews risk discipline, checklist habits and entries after
          losses. No personal analysis or credits are used in this preview.
        </p>
      </main>
    );
  const { windows, history, m, lesson, focus } = data;
  const available = windows
    .filter((w) => w.n >= 5 && w.signals.some((s) => s.n >= 3 && s.hits))
    .map((w) => w.days);
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-5">
      <h1 className="text-3xl font-bold">AI Trading Mentor</h1>
      <section className={card}>
        <h2 className="text-xl font-semibold">
          Today’s focus · {focus?.focus}
        </h2>
        <p>{focus?.text}</p>
        <p>
          Last 30 days · {m.trades} trades · {m.risk} Guardian alerts ·{" "}
          {m.checks} checklists · {m.lessons} lessons · {m.quizzes} quizzes
        </p>
        {m.dna.length > 0 && <p>Assessment areas · {m.dna.join(", ")}</p>}
        {lesson && (
          <Link className="block underline" href={lesson.href}>
            Continue learning · {lesson.title}
          </Link>
        )}
        <Link className="block underline" href="/dashboard/growth-plan">
          Review daily exercises
        </Link>
      </section>
      {windows.map((w) => (
        <section key={w.days} className={card}>
          <h2 className="text-xl font-semibold">
            {w.days} days · {w.n} trades
          </h2>
          {w.sources.map((s) => (
            <span key={s.source}>
              {s.source} · {s.count}{" "}
            </span>
          ))}
          {w.n < 5 ? (
            <p>
              Insufficient Data. Record at least five trades for this period.
              Import MT5 history or add manual journal entries.
            </p>
          ) : (
            w.signals.map((s) => (
              <details key={s.title}>
                <summary className="cursor-pointer">
                  {s.title} · {s.hits} / {s.n}
                </summary>
                <p>
                  {s.n < 3
                    ? "Insufficient Data"
                    : s.hits
                      ? s.exercise
                      : "Strength · No flags in this sample."}
                </p>
                <small>{s.examples.join(" / ")}</small>
              </details>
            ))
          )}
        </section>
      ))}
      <section className={card}>
        <h2 className="font-semibold">Progress history · last four weeks</h2>
        {history.map((w, i) => (
          <p key={i}>
            Week {i + 1} · {w.n} trades ·{" "}
            {w.signals.find((s) => s.title.startsWith("Missing psychology"))
              ?.hits ?? 0}{" "}
            missing reviews
          </p>
        ))}
      </section>
      {available.length > 0 && (
        <section className={card}>
          <Chat cost={data.cost} days={available} />
        </section>
      )}
    </main>
  );
}
