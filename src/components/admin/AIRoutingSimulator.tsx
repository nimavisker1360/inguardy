"use client";
import React, { useState } from "react";
import { columns } from "@/lib/entitlements";
import type { modelRegistry } from "@/lib/ai-models";
import { actionKeys } from "@/lib/ai-cost";
import { browserZone } from "@/lib/display-time";
import type { previewRoutes, flags } from "@/server/ai/router";
import { matrix, languages } from "@/server/ai/classifier";

type Report = {
  decision: ReturnType<typeof previewRoutes>;
  period: { from: string; through: string; hours: number | null } | null;
  timeZone: string;
  legacy: string | null;
  models: typeof modelRegistry;
  flags: ReturnType<typeof flags>;
};
const usd = (n: number | null) =>
  n == null ? "Unverified" : "$" + n.toFixed(7);
const field =
  "w-full rounded-lg border border-slate-400/40 bg-transparent px-3 py-2 text-sm";
const names = [
  "Free",
  ...["Coach", "Full Path"].flatMap((name) =>
    [30, 90, 180, 365].map((days) => name + " " + days + " Days"),
  ),
];
export function AIRoutingSimulator() {
  const [report, set] = useState<Report>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const d = report?.decision;
  const live = d?.executable;
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border border-cyan-500/30 p-5">
      <h2 className="text-lg font-semibold">AI Routing Simulator</h2>
      <p className="text-sm opacity-80">
        Offline preview across all models. No credits used. The estimate covers
        the sample text, context bytes and output limit. Leave limits blank to
        use current policy.
      </p>
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onChange={() => set(undefined)}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(
            [...new FormData(e.currentTarget)]
              .filter(([, v]) => v !== "")
              .map(([k, v]) => [
                k,
                [
                  "sku",
                  "prompt",
                  "task",
                  "timeZone",
                  "language",
                  "feature",
                  "reasoning",
                  "accuracy",
                ].includes(k)
                  ? v
                  : Number(v),
              ]),
          );
          wait(true);
          fail("");
          set(undefined);
          try {
            const r = await fetch("/api/admin/ai-usage/simulate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(data),
            });
            if (!r.ok) throw Error();
            set(await r.json());
          } catch {
            fail("Could not simulate. Check inputs and administrator access.");
          } finally {
            wait(false);
          }
        }}
      >
        <label className="col-span-full grid gap-1 text-sm">
          Sample request
          <textarea
            dir="auto"
            className={field}
            disabled={busy}
            required
            name="prompt"
            rows={2}
            maxLength={4000}
            placeholder="Summarize my journal today"
          />
        </label>
        <label className="text-sm">
          Test plan
          <select
            disabled={busy}
            name="sku"
            defaultValue="COACH_30D"
            className={field}
          >
            {columns.map((sku, i) => (
              <option key={sku} value={sku}>
                {names[i]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Task
          <select disabled={busy} className={field} name="task">
            <option value="">Detect intent</option>
            {Object.keys(matrix).map((k) => (
              <option key={k} value={k}>
                {k.replace(/([A-Z])/g, " $1")}
              </option>
            ))}
          </select>
        </label>
        {(
          [
            ["feature", "Feature", actionKeys],
            ["language", "Language hint", languages],
            ["reasoning", "Reasoning", ["standard", "deep"]],
            ["accuracy", "Accuracy", ["standard", "high"]],
          ] as const
        ).map(([key, label, values]) => (
          <label key={key} className="text-sm">
            {label}
            <select disabled={busy} className={field} name={key}>
              <option value="">Automatic</option>
              {values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <label className="text-sm">
          Time zone
          <input
            name="timeZone"
            className={field}
            disabled={busy}
            placeholder="UTC"
            maxLength={80}
            defaultValue={browserZone()}
          />
        </label>
        {(
          [
            ["historyBytes", "Context bytes", 1000000],
            ["maxOutput", "Output limit (default 1,200)", 128000],
            ["trades", "Trades", 100000],
            ["images", "Images", 10],
            ["timeframes", "Timeframes", 24],
            ["credits", "Remaining credits", 100000],
            ["budget", "Available USD", 1000000],
          ] as const
        ).map(([k, label, max]) => (
          <label key={k} className="text-sm">
            {label}
            <input
              disabled={busy}
              className={field}
              name={k}
              type="number"
              min={k === "maxOutput" ? 1 : 0}
              max={max}
              step={k === "budget" ? "any" : 1}
            />
          </label>
        ))}
        <button
          className="self-end rounded-lg bg-cyan-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          disabled={busy}
        >
          {busy ? "Checking…" : "Simulate route"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {report && d && live && (
        <div role="status" className="space-y-4 text-sm">
          <div className="grid gap-3 rounded-xl bg-slate-400/10 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries({
              "Preferred tier": d.target,
              "Hypothetical model":
                d.decision === "allowed"
                  ? d.selected
                  : "Blocked · " + d.decision,
              "Executable with enabled models":
                live.decision === "allowed"
                  ? live.selected
                  : "Blocked · " + live.decision,
              "Executable credits":
                live.decision === "allowed" ? live.requiredCredits : "—",
              "Executable estimate":
                live.decision === "allowed" ? usd(live.estimatedUsd) : "—",
              "Executable fallback": live.fallback.join(" → ") || "None",
              "Runtime mode": report.flags.shadow
                ? "Shadow · legacy " + (report.legacy ?? "unavailable")
                : report.flags.enabled
                  ? "Smart router"
                  : "Legacy · " + (report.legacy ?? "unavailable"),
              Language: d.language,
              "Journal dates":
                (report.period
                  ? report.period.from + " – " + report.period.through
                  : "All time") +
                " · " +
                report.timeZone,
              "Rolling hours": report.period?.hours ?? "—",
              "Available credits": d.availableCredits ?? "Unlimited",
              "Minimum tier": d.floor,
              Capabilities: d.capabilities.join(", "),
              Complexity: d.score + "/100",
              "Credit band": d.level ? d.band : "LOCAL",
              Reason: d.reason,
              "Estimated input tokens":
                d.estimatedInput +
                (d.images ? " + unverified image tokens" : ""),
              "Max output tokens": d.maxOutput,
              "Estimated cost": usd(d.estimatedUsd),
              "Hypothetical credits": d.requiredCredits,
              "Subscription access": d.access ? "Yes" : "No",
              "Hypothetical fallback": d.fallback.join(" → ") || "None",
              "Hypothetical decision": d.decision,
              "Available USD": d.availableBudget ?? "No cap",
              Feature: d.feature,
            }).map(([k, v]) => (
              <div key={k} className="min-w-0 break-words">
                <div className="text-xs opacity-70">{k}</div>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {d.comparison.map((c, i) => (
              <div
                key={c.model}
                className="rounded-lg border border-slate-400/30 p-3"
              >
                <div>{report.models[i].displayName}</div>
                <div className="text-lg font-semibold tabular-nums">
                  {usd(c.estimatedUsd)}
                </div>
                <div className="text-xs">
                  {c.requiredCredits} credits · Reserve {usd(c.hold)} ·{" "}
                  {live.comparison[i].blocked ??
                    (i + 1 < d.floor ? "Below quality threshold" : "Priced")}
                </div>
              </div>
            ))}
          </div>
          <p>
            {d.policyVersion} · {d.pricingVersion} · Router{" "}
            {report.flags.enabled ? "on" : "off"} · Shadow{" "}
            {report.flags.shadow ? "on" : "off"} · Luna{" "}
            {report.flags.luna ? "on" : "off"} · Astra{" "}
            {report.flags.astra ? "on" : "off"} · Vision preview{" "}
            {report.flags.vision ? "on" : "off"}
          </p>
          <details>
            <summary className="cursor-pointer">OpenAI model registry</summary>
            {report.models.map((m) => (
              <div key={m.id} className="my-3 break-words">
                <a className="underline" href={m.docs}>
                  {m.id}
                </a>{" "}
                · {m.availability} {m.lastVerified} ·{" "}
                {m.executionVerified
                  ? "Text execution verified"
                  : "Execution unverified"}{" "}
                · Text, images and structured output · Context {m.context} ·
                Output {m.maxOutput}
                <p>
                  Standard USD per million tokens · Input {m.rates.input / 1000}{" "}
                  · Cached {m.rates.cached / 1000} · Output{" "}
                  {m.rates.output / 1000}
                </p>
              </div>
            ))}
          </details>
        </div>
      )}
    </section>
  );
}
