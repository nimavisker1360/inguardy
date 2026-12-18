"use client";
import { useState, useEffect, useCallback } from "react";
import type { z } from "zod";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { labels, modes, settingsInput, placementPolicies, type Settings } from "@/lib/academy/publication";
import type { Pipeline, batch } from "@/server/academy/pipeline";
import { academyRequest } from "./managed-client";
import type { Catalog } from "./LearningManagement";

const root = "/api/admin/academy/managed/";
type Preferences = z.infer<typeof settingsInput> & { configured: boolean; shared?: boolean; directUntilLaunch?: boolean };
type Props = { course: Catalog; reload: () => Promise<void> };
const message = (e: unknown) => (e instanceof Error ? e.message : "Request failed");
function Rules({ value, change }: { value: Settings; change: (value: Settings) => void }) {
  return (
    <div className="space-y-4">
      <label className="block">
        Publication mode
        <select
          className={inputClass}
          value={value.mode}
          onChange={(e) => {
            const mode = e.target.value as Settings["mode"];
            change({ ...value, mode, manual: mode !== "AUTOMATIC_AFTER_VALIDATION" });
          }}
        >
          {modes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value[k]}
              disabled={k === "manual" && value.mode === "AUTOMATIC_AFTER_MANUAL_REVIEW"}
              onChange={(e) => change({ ...value, [k]: e.target.checked })}
            />
            {labels[k]}
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["choices", "minimumScore"] as const).map((k) => (
          <label key={k}>
            {k === "choices" ? "Choices per question" : "Minimum passing score (%)"}
            <input
              className={inputClass}
              type="number"
              min={k === "choices" ? 2 : 1}
              max={k === "choices" ? 8 : 100}
              value={value[k]}
              onChange={(e) => change({ ...value, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
export function PublishingSettings({ course, reload }: Props) {
  const [form, set] = useState<Preferences>(),
    [note, show] = useState(""),
    [busy, wait] = useState(false);
  const url = root + "publishing/" + course.id;
  useEffect(() => {
    void academyRequest<Preferences>(url)
      .then(set)
      .catch((e) => show(message(e)));
  }, [url]);
  if (!form) return <p>{note || "Loading publication settings…"}</p>;
  const f = form;
  return (
    <AdminCard className="space-y-4 text-sm">
      <h2 className="text-lg font-semibold">Automatic Publishing</h2>
      <p>
        Technical checks always run. They cannot assess educational accuracy, narration quality or chart
        correctness. Quiz-based lessons always need a valid private key. Set question count and passing score
        in Courses & Modules.
      </p>
      <details className="rounded-xl border p-4">
        <summary className="mb-2 cursor-pointer font-semibold">Global defaults · {f.global.mode}</summary>
        <p className="mb-3">Applies to selected courses that inherit these settings.</p>
        <Rules value={f.global} change={(global) => set({ ...f, global })} />
      </details>
      <h3 className="font-semibold">{course.titleEn}</h3>
      <label className="block">
        <input
          type="checkbox"
          checked={f.selected}
          onChange={(e) => set({ ...f, selected: e.target.checked })}
        />{" "}
        Select this course for automatic publishing
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={!!f.override}
          onChange={(e) => set({ ...f, override: e.target.checked ? f.global : null })}
        />{" "}
        Override defaults for this course
      </label>
      {f.override && <Rules value={f.override} change={(override) => set({ ...f, override })} />}
      <label className="block">
        Placement policy
        <select
          className={inputClass}
          value={f.placementPolicy}
          onChange={(e) => set({ ...f, placementPolicy: e.target.value as Preferences["placementPolicy"] })}
        >
          {placementPolicies.map((p, i) => (
            <option value={p} key={p}>
              {["Placement test required", "Placement test optional", "Start from first eligible lesson"][i]}
            </option>
          ))}
        </select>
      </label>
      {f.placementPolicy === "REQUIRED" && !f.configured && (
        <p className="rounded-lg border border-amber-500 p-3" role="alert">
          {f.directUntilLaunch ? "Start from the Beginning is temporarily available to eligible learners. Required placement takes effect when the first shared test is published." :
          f.shared ? "Placement blocks new students. Publish a shared version in Placement Tests." :
          "Placement blocks new students. Add assessment questions, map scores 0–100 without gaps or overlaps, and publish each starting lesson and its module."}
        </p>
      )}
      <label className="block">
        <input
          type="checkbox"
          checked={f.showFuture}
          onChange={(e) => set({ ...f, showFuture: e.target.checked })}
        />{" "}
        Show future lessons as locked
      </label>
      <p>
        Saving can immediately publish validated drafts in selected courses. Existing enrollments are
        preserved.
      </p>
      <Button
        disabled={busy}
        onClick={async () => {
          wait(true);
          try {
            set(await academyRequest<Preferences>(url, "POST", f));
            await reload();
            show("Publishing settings saved.");
          } catch (e) {
            show(message(e));
          } finally {
            wait(false);
          }
        }}
      >
        Save publishing settings
      </Button>
      <p role="status">{note}</p>
    </AdminCard>
  );
}
type Summary = Awaited<ReturnType<typeof batch>>;
function Counts({ values }: { values: Record<string, number> }) {
  return (
    <dl className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
      {Object.entries(values).map(([name, n]) => (
        <div key={name} className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
          <dt className="text-xs">{name}</dt>
          <dd className="text-xl font-semibold tabular-nums">{n}</dd>
        </div>
      ))}
    </dl>
  );
}
export function PipelinePanel({ course, reload, open }: { open: (id: string) => void } & Props) {
  const [data, set] = useState<Pipeline>(),
    [ids, select] = useState<string[]>([]),
    [summary, review] = useState<Summary>(),
    [busy, wait] = useState(false),
    [note, show] = useState(""),
    [remaining, schedule] = useState(false);
  const url = root + "pipeline/" + course.id;
  const refresh = useCallback(async () => set(await academyRequest<Pipeline>(url)), [url]);
  useEffect(() => {
    const run = () => void refresh().catch((e) => show(message(e)));
    run();
    const timer = setInterval(run, 5000);
    return () => clearInterval(timer);
  }, [refresh]);
  function choose(list: string[]) {
    select(list);
    review(undefined);
    schedule(false);
  }
  async function run(action: string, list = ids) {
    wait(true);
    show("");
    try {
      const result = await academyRequest<Summary>(url, "POST", {
        action,
        ids: list,
        remaining,
        confirmation: summary?.confirmation,
      });
      review(action === "validate" ? result : undefined);
      show(
        result.issues.join(" · ") ||
          (action === "validate" ? "Validation complete." : "Updated selection. Check each lesson below."),
      );
      await refresh();
      await reload();
    } catch (e) {
      show(message(e));
      review(undefined);
    } finally {
      wait(false);
    }
  }
  async function resume(v: Pipeline["rows"][number]["versions"][number], file: File) {
    wait(true);
    try {
      if (file.size !== v.uploadBytes)
        throw Error("Select the original video with exactly " + v.uploadBytes + " bytes.");
      await academyRequest(root + "manage/" + v.id, "POST", {
        action: "resume",
        receivedBytes: v.receivedBytes,
      });
      for (let offset = 0; offset < file.size;) {
        const end = Math.min(offset + 4194304, offset < v.receivedBytes ? v.receivedBytes : file.size);
        const response = await fetch(root + "upload/" + v.id, {
          method: "PUT",
          headers: { "Upload-Offset": String(offset) },
          body: file.slice(offset, end),
        });
        if (!response.ok) throw Error((await response.json()).code ?? "Retry failed.");
        offset = end;
      }
      show("Upload resumed and queued.");
      await refresh();
      await reload();
    } catch (e) {
      show(file.name + " · " + message(e));
    } finally {
      wait(false);
    }
  }
  async function manage(v: Pipeline["rows"][number]["versions"][number], action: string) {
    wait(true);
    try {
      await academyRequest(root + "manage/" + v.id, "POST", { action, receivedBytes: v.receivedBytes });
      await refresh();
      review(undefined);
      show("Version updated. Files retained.");
    } catch (e) {
      show(message(e));
    } finally {
      wait(false);
    }
  }
  if (!data) return <p>{note || "Loading pipeline…"}</p>;
  const rows = data.rows,
    all = rows.map((r) => r.id);
  const count = (status: string) => rows.filter((r) => r.current?.status === status).length;
  return (
    <AdminCard className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Publication pipeline</h2>
        <span>
          {data.status} · {data.enabled ? "Automatic publishing on" : "Automatic publishing off"} · Updates
          every 5s
        </span>
      </div>
      <Counts
        values={{
          "Total Lessons": rows.length,
          "Published Lessons": rows.filter((r) => r.published).length,
          Processing: count("Processing"),
          "Waiting in Queue": count("Queued"),
          "Ready to Publish": count("Ready to Publish"),
          "Requires Attention": rows.filter(
            (r) =>
              !r.current ||
              ["Validation Failed", "Processing Failed", "Waiting for Manual Review"].includes(
                r.current.status,
              ) ||
              r.versions.some((v) => v.stale),
          ).length,
        }}
      />
      <fieldset disabled={busy} className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={!all.length}
            onClick={() => {
              choose(all);
              void run("validate", all);
            }}
          >
            Validate & Publish All Ready Lessons
          </Button>
          <label>
            <input
              type="checkbox"
              checked={!!all.length && ids.length === all.length}
              onChange={(e) => choose(e.target.checked ? all : [])}
            />{" "}
            Select all
          </label>
          <select
            aria-label="Select by module"
            className={inputClass + " max-w-52"}
            value=""
            onChange={(e) =>
              choose(rows.filter((r) => r.moduleNumber === Number(e.target.value)).map((r) => r.id))
            }
          >
            <option value="" disabled>
              Select by module
            </option>
            {course.modules.map((m) => (
              <option key={m.number} value={m.number}>
                {m.number} · {m.title}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span>{ids.length} selected</span>
          {[
            "Validate selected",
            "Publish selected",
            "Retry failed processing",
            "Recheck publication eligibility",
            "Stop pending publication",
          ].map((text, i) => (
            <Button
              key={text}
              size="sm"
              variant="outline"
              disabled={!ids.length}
              onClick={() => void run(i === 2 ? "retry" : i === 4 ? "stop" : "validate")}
            >
              {text}
            </Button>
          ))}
        </div>
        {summary && (
          <section className="space-y-3 rounded-xl border p-3">
            <h3 className="font-semibold">Review batch · {course.titleEn}</h3>
            <Counts values={summary.summary} />
            <p>
              Only eligible versions will publish.{" "}
              {data.rules.modules ? "Parent modules will publish." : "Module status stays unchanged."}{" "}
              {data.rules.courses
                ? "The parent course will publish when a module is available."
                : "Course status stays unchanged."}{" "}
              Manual review rules still apply.
            </p>
            <label className="block">
              <input type="checkbox" checked={remaining} onChange={(e) => schedule(e.target.checked)} />{" "}
              Automatically publish remaining selected lessons when processing finishes.
            </label>
            <Button disabled={!!summary.issues.length} onClick={() => void run("publish")}>
              Confirm eligible batch
            </Button>{" "}
            <Button variant="outline" onClick={() => review(undefined)}>
              Cancel
            </Button>
          </section>
        )}
        <p role="status">{busy ? "Checking selection…" : note}</p>
        <div className="max-h-[30rem] divide-y overflow-auto">
          {rows.map((r) => {
            const v = r.current;
            return (
              <div key={r.id} className="space-y-2 py-3 pe-2">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="min-w-48 flex-1 font-medium">
                    <input
                      type="checkbox"
                      checked={ids.includes(r.id)}
                      onChange={(e) =>
                        choose(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))
                      }
                    />{" "}
                    {r.sourceId} · {r.titleEn}
                  </label>
                  <span className="rounded-lg border px-2 py-1">
                    {v?.status ?? "Missing video"}
                    {v?.position ? " · #" + v.position : ""}
                    {v?.publishPending ? " · scheduled" : ""}
                  </span>
                  <button type="button" className="underline" onClick={() => open(r.id)}>
                    Edit lesson
                  </button>
                </div>
                {v?.state === "PROCESSING" && (
                  <div>
                    <progress max="100" value={v.percent} /> {v.percent}% ·{" "}
                    {v.eta ? "~" + v.eta + "s left" : "Estimating…"}
                  </div>
                )}
                {!!(v?.error || v?.validationErrors.length) && (
                  <p className="text-amber-700 dark:text-amber-300">
                    {v.error} {v.validationErrors.join(" ")}{" "}
                    <button
                      className="underline"
                      onClick={() => void run(v.state === "FAILED" ? "retry" : "validate", [r.id])}
                    >
                      Retry
                    </button>
                  </p>
                )}
                {r.versions.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-xs">
                      View processing details · {r.versions.length} versions{" "}
                      {r.versions.some((x) => x.stale) && " · Incomplete upload"}
                    </summary>
                    {r.versions.map((x) => (
                      <div key={x.id} className="mt-2 space-y-1 border-s ps-3 text-xs">
                        <p>
                          {x.language} · {x.status} · {x.receivedBytes} / {x.uploadBytes} bytes · {x.attempts}{" "}
                          attempts · {x.elapsed}s · {x.reviewState}
                        </p>
                        <p>
                          {x.error} {x.validationErrors.join(" ")}
                        </p>
                        {x.processingLog.map((log) => (
                          <p key={log}>{log}</p>
                        ))}
                        {["UPLOADING", "CANCELLED", "ABANDONED"].includes(x.state) && (
                          <div className="flex flex-wrap gap-3">
                            {x.state === "UPLOADING" && (
                              <button className="underline" onClick={() => void manage(x, "cancel")}>
                                Cancel incomplete upload
                              </button>
                            )}
                            <label className="cursor-pointer underline">
                              Retry upload
                              <input
                                className="sr-only"
                                type="file"
                                accept="video/*,.mkv"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) void resume(x, file);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                            {(x.stale || x.state === "CANCELLED") && (
                              <button className="underline" onClick={() => void manage(x, "archive")}>
                                Archive abandoned upload
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </details>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
    </AdminCard>
  );
}
