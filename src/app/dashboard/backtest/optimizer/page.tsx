import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/server-auth";
import {
  branchRun,
  changeJob,
  listJobs,
  readJob,
  optimizerAccess,
  type RunOutput,
} from "@/server/ai-backtest/jobs";
import { overview } from "@/server/ai-backtest/allowance";
import Progress from "./Progress";
export const dynamic = "force-dynamic";
const base = "/dashboard/backtest/optimizer";
async function owner() {
  const user = await requireUser();
  if (!(await optimizerAccess(user.id))) notFound();
  return user.id;
}
async function submit(form: FormData) {
  "use server";
  const id = await owner(),
    job = String(form.get("job")),
    action = form.get("action");
  if (action === "cancel") {
    await changeJob(id, job, "cancel");
    redirect(base);
  }
  if (action !== "grid" && action !== "confirm") notFound();
  let next;
  try {
    next = await branchRun(id, job, action);
  } catch {
    redirect(base + "?failed=1");
  }
  redirect(
    action === "grid"
      ? base + "?job=" + next.id
      : "/dashboard/backtest/ai?job=" + next.id,
  );
}
export default async function Optimizer({
  searchParams,
}: {
  searchParams: Promise<{ job?: string; failed?: string }>;
}) {
  const id = await owner(),
    q = await searchParams;
  const [jobs, balance] = await Promise.all([listJobs(id), overview(id)]);
  const selected = jobs.find((j) => j.id === q.job && j.grid);
  const active = selected && ["queued", "running"].includes(selected.status);
  const read =
    selected?.status === "completed"
      ? await readJob(id, selected.id, {
          page: 0,
          evaluation: false,
          trade: null,
        })
      : null;
  const results =
    read && typeof read === "object" && "result" in read
      ? (read.result as Pick<RunOutput,"optimization"> | undefined)?.optimization
      : null;
  const card =
    "rounded-2xl border border-slate-300 p-5 space-y-3 dark:border-slate-700";
  const btn =
    "rounded-lg bg-emerald-800 px-4 py-3 text-white disabled:opacity-50";
  const baselines = jobs.filter(
    (j) => j.kind === "run" && !j.grid && j.status === "completed",
  );
  return (
    <main className="mx-auto max-w-5xl p-4 space-y-6">
      <h1 className="font-bold text-3xl">AI Strategy Optimizer</h1>
      <section className={card}>
        <h2 className="text-xl font-semibold">Choose a completed backtest</h2>
        <p>
          Up to 10 grid simulations plus stress and walk-forward checks. Each
          optimization uses one run and zero AI credits.{" "}
          {balance.remaining ?? "Unlimited"} runs available. Optional AI
          explanation costs {balance.explain} credits.
        </p>
        <p>
          Use 12 or more days, up to 12,000 bars, including warm-up. Spread,
          commission and slippage come from the selected test. Paper simulation
          only.
        </p>
        {q.failed && (
          <p role="alert">
            Unable to start. Check the sample size, access and remaining runs.
          </p>
        )}
        {baselines.length ? (
          <form action={submit} className="flex flex-wrap gap-3">
            <select
              aria-label="Baseline"
              className="max-w-full border rounded-lg bg-transparent p-2"
              name="job"
            >
              {baselines.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.symbol} · {j.timeframe} · {j.days} days ·{" "}
                  {j.createdAt.toISOString().slice(0, 16)}
                </option>
              ))}
            </select>
            <button
              disabled={balance.remaining === 0}
              name="action"
              value="grid"
              className={btn}
            >
              Run optimization
            </button>
          </form>
        ) : (
          <Link className="block underline" href="/dashboard/backtest/ai">
            Run your first baseline
          </Link>
        )}
        <p>Use the original report to compare sessions and timeframes.</p>
      </section>
      {active && (
        <form action={submit} className={card}>
          <Progress />
          <p>{selected.stage || selected.status}</p>
          <input type="hidden" name="job" value={selected.id} />
          <button className={btn} name="action" value="cancel">
            Cancel job
          </button>
        </form>
      )}
      {selected?.status === "failed" && <p role="alert">{selected.error}</p>}
      {results && selected && (
        <section className={card}>
          <h2 className="text-xl font-semibold">
            Stop distance × reward · training sample
          </h2>
          <p>
            First 70% of bars. Ranking uses net profit less maximum drawdown
            with at least 20 trades. {results.positive} of {results.qualified}{" "}
            eligible combinations were profitable. Green indicates positive net
            results.
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {results.grid.map((v) => {
              const min = Math.min(...v.curve),
                span = Math.max(...v.curve) - min;
              return (
                <div
                  className={
                    "rounded-lg p-3 " +
                    (v.net > 0
                      ? "bg-emerald-100 text-emerald-950"
                      : "bg-rose-100 text-rose-950")
                  }
                  key={v.factor + "/" + v.reward}
                >
                  <strong>
                    SL ×{v.factor} · TP {v.reward}R
                  </strong>
                  <p>
                    {v.count} trades · Net {v.net.toFixed(2)} · Drawdown{" "}
                    {v.maxDrawdown.toFixed(2)}
                  </p>
                  <svg
                    viewBox="0 0 160 44"
                    role="img"
                    aria-label="Equity, individually scaled"
                  >
                    <polyline
                      stroke="currentColor"
                      fill="none"
                      points={v.curve
                        .map((x, i) =>
                          [
                            (i * 160) / (v.curve.length - 1),
                            42 - (40 * (x - min)) / (span || 1),
                          ].join(","),
                        )
                        .join(" ")}
                    />
                  </svg>
                </div>
              );
            })}
          </div>
          {results.test ? (
            <>
              <p>
                Held out from {results.split.slice(0, 10)} · SL ×
                {results.test.factor} · TP {results.test.reward}R ·{" "}
                {results.test.count} trades · Net {results.test.net.toFixed(2)}{" "}
                · Drawdown {results.test.maxDrawdown.toFixed(2)}
              </p>
              {results.test.count > 0 && (
                <form action={submit}>
                  <input type="hidden" name="job" value={selected.id} />
                  <button
                    className={btn}
                    name="action"
                    value="confirm"
                    disabled={balance.remaining === 0}
                  >
                    Retest selected rules · 1 run, 0 AI credits
                  </button>
                  <p>
                    Save to Playbook or request an AI explanation from the
                    resulting report.
                  </p>
                </form>
              )}
            </>
          ) : (
            <p>Insufficient Data for selection.</p>
          )}
          <Link
            className="block underline"
            href={"/dashboard/backtest/ai?job=" + selected.id}
          >
            Baseline walk-forward and stress results
          </Link>
        </section>
      )}
      <section className={card}>
        <h2 className="text-xl font-semibold">Optimization history</h2>
        {jobs
          .filter((j) => j.grid)
          .map((j) => (
            <Link
              className="block underline"
              key={j.id}
              href={base + "?job=" + j.id}
            >
              {j.symbol} · {j.timeframe} ·{" "}
              {j.createdAt.toISOString().slice(0, 16)} · {j.status}
            </Link>
          ))}
      </section>
    </main>
  );
}
