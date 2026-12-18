"use client";
import React, { useState } from "react";
import { modelIds, modelRegistry } from "@/lib/ai-models";
import {
  actionKeys,
  actions,
  bands,
  proposalRates,
  routerPolicies,
  smartRouter,
  type RouterPolicy,
  type CostConfig,
  type Action,
} from "@/lib/ai-cost";
const field =
  "rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-600";
export function RouterMatrix({
  draft,
  patch,
}: {
  draft: CostConfig;
  patch: (v: Partial<CostConfig>) => void;
}) {
  const [feature, select] = useState<Action>("AI Assistant");
  const thresholds = draft.complexity ?? { standard: 40, advanced: 75 };
  const allowed = draft.allowedModels?.[feature] ?? [...modelIds];
  return (
    <fieldset className="grid min-w-0 gap-4 rounded-xl border p-4 text-sm">
      <legend className="px-2 font-semibold">
        Smart router · complexity and model access
      </legend>
      <label className="grid gap-1">
        Routing policy
        <select
          className={field}
          value={draft.routerPolicy ?? smartRouter}
          onChange={(e) =>
            patch({ routerPolicy: e.target.value as RouterPolicy })
          }
        >
          {routerPolicies.map((version) => (
            <option key={version} value={version}>
              {version} ·{" "}
              {version === smartRouter
                ? "Lowest cost above quality floor"
                : "Previous policy"}
            </option>
          ))}
        </select>
      </label>
      {(draft.routerPolicy ?? smartRouter) === smartRouter && (
        <p>
          Scores can raise the minimum model tier. Trade count and text length
          do not raise scores. If no eligible model is available, the request is
          blocked.
        </p>
      )}
      <div className="flex flex-wrap gap-4">
        {(["standard", "advanced"] as const).map((k) => (
          <label key={k} className="grid gap-1">
            Minimum score · {k}
            <input
              type="number"
              min={1}
              max={100}
              className={field + " w-28"}
              value={thresholds[k]}
              onChange={(e) =>
                patch({
                  complexity: { ...thresholds, [k]: Number(e.target.value) },
                })
              }
            />
          </label>
        ))}
      </div>
      <label className="grid gap-1">
        Feature
        <select
          className={field + " min-w-0"}
          value={feature}
          onChange={(e) => select(e.target.value as Action)}
        >
          {actionKeys.map((k) => (
            <option key={k} value={k}>
              {actions[k]}
            </option>
          ))}
        </select>
      </label>
      <p>
        LOCAL always costs 0. Blank cells inherit model prices. Suggested
        credits are inactive. Model availability and plan restrictions still
        apply.
      </p>
      <div className="overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              <th>Allowed</th>
              {bands.map((b, i) => (
                <th className="p-2" key={b}>
                  {b}{" "}
                  <span className="block font-normal">
                    Suggested {proposalRates[i]}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modelRegistry.map(({ id, displayName }) => (
              <tr key={id}>
                <td className="whitespace-nowrap">
                  <label>
                    <input
                      type="checkbox"
                      checked={allowed.includes(id)}
                      onChange={(e) =>
                        patch({
                          allowedModels: {
                            ...draft.allowedModels,
                            [feature]: e.target.checked
                              ? [...allowed, id]
                              : allowed.filter((m) => m !== id),
                          },
                        })
                      }
                    />{" "}
                    {displayName}
                  </label>
                </td>
                {bands.map((b) => (
                  <td key={b} className="p-2">
                    <input
                      className={field + " w-20"}
                      aria-label={feature + " " + displayName + " " + b}
                      type="number"
                      min={1}
                      max={1000}
                      placeholder={String(
                        draft.modelWeights?.[feature]?.[id] ??
                          draft.weights[feature],
                      )}
                      value={draft.matrix?.[feature]?.[id]?.[b] ?? ""}
                      onChange={(e) => {
                        const row = { ...draft.matrix?.[feature]?.[id] };
                        if (e.target.value === "") delete row[b];
                        else row[b] = Number(e.target.value);
                        patch({
                          matrix: {
                            ...draft.matrix,
                            [feature]: {
                              ...draft.matrix?.[feature],
                              [id]: row,
                            },
                          },
                        });
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}
