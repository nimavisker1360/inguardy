"use client";
import { useEffect, useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import type { overview, students } from "@/server/academy/reports";
import { academyRequest } from "./managed-client";
import type { Catalog } from "./LearningManagement";

const api = "/api/admin/academy/managed/";
const date = (ago = 0) => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
function useReport<T>(url: string) {
  const [data, set] = useState<T>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    fail(false);
    set(undefined);
    const timer = setTimeout(
      () =>
        void academyRequest<T>(api + url)
          .then((d) => {
            if (active) set(d);
          })
          .catch(() => {
            if (active) fail(true);
          }),
      200,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [url]);
  return { data, failed };
}
const loading = (
  <div
    role="status"
    aria-label="Loading"
    className="h-36 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"
  />
);
export function Overview() {
  type Stats = Awaited<ReturnType<typeof overview>>;
  const [days, preset] = useState(30);
  const [from, start] = useState(date(29)),
    [to, end] = useState(date());
  const { data, failed } = useReport<Stats>("overview?from=" + from + "&to=" + to);
  const [metric, chart] = useState<keyof Stats["charts"]>("Daily watch minutes");
  const series = data?.charts[metric] ?? [];
  const max = Math.max(1, ...series.map((x) => x.value));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {[7, 30, 90, 0].map((n) => (
          <Button
            size="sm"
            key={n}
            variant={days === n ? "default" : "outline"}
            onClick={() => {
              preset(n);
              if (n) {
                start(date(n - 1));
                end(date());
              }
            }}
          >
            {n ? n + " Days" : "Custom Range"}
          </Button>
        ))}
        {!days && (
          <>
            <input
              aria-label="From"
              type="date"
              className={inputClass + " max-w-44"}
              value={from}
              max={to}
              onChange={(e) => start(e.target.value)}
            />
            <input
              aria-label="Through"
              type="date"
              className={inputClass + " max-w-44"}
              value={to}
              min={from}
              max={date()}
              onChange={(e) => end(e.target.value)}
            />
          </>
        )}
      </div>
      {failed ? (
        <p role="alert">Choose a valid range of up to one year and retry.</p>
      ) : !data ? (
        loading
      ) : (
        <>
          <AdminCard>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4 xl:grid-cols-5">
              {Object.entries(data.metrics).map(([key, val]) => (
                <div key={key}>
                  <dt className="text-sm text-slate-500 dark:text-slate-400">{key}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums">{val ?? "—"}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 text-xs text-slate-500">
              Catalog and enrollment totals reflect the current state. Activity, scores and completions use
              the selected UTC dates.
            </p>
          </AdminCard>
          <AdminCard className="space-y-5">
            <select
              aria-label="Chart"
              className={inputClass + " max-w-xs"}
              value={metric}
              onChange={(e) => chart(e.target.value as typeof metric)}
            >
              {Object.keys(data.charts).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            {!series.length ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No learning activity for these dates.
              </div>
            ) : (
              <div className="max-h-96 space-y-2 overflow-auto">
                {series.map((p) => (
                  <div
                    key={p.label}
                    tabIndex={0}
                    className="grid grid-cols-[minmax(6rem,35%)_1fr_4rem] items-center gap-3 rounded p-1 text-sm hover:bg-indigo-50 focus:bg-indigo-50 dark:hover:bg-slate-800 dark:focus:bg-slate-800"
                  >
                    <span className="break-words">{p.label}</span>
                    <div className="h-3 rounded bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded bg-indigo-500 transition-all"
                        style={{ width: (p.value * 100) / max + "%" }}
                      />
                    </div>
                    <b className="tabular-nums">{p.value}</b>
                  </div>
                ))}
              </div>
            )}
          </AdminCard>
        </>
      )}
    </div>
  );
}
export function Students({
  courses,
  save,
}: {
  courses: Catalog[];
  save: (data: object) => Promise<boolean>;
}) {
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(0),
    [id, open] = useState(""),
    [revision, bump] = useState(0);
  const [courseId, setCourse] = useState("");
  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  const { data, failed } = useReport<Awaited<ReturnType<typeof students>>>(
    "students?refresh=" +
      revision +
      (id ? "&id=" + encodeURIComponent(id) : "&page=" + page + "&q=" + encodeURIComponent(search)),
  );
  const student = id ? data?.rows[0] : null;
  return (
    <AdminCard className="min-w-0 space-y-4">
      {id ? (
        <Button variant="outline" onClick={() => open("")}>
          All students
        </Button>
      ) : (
        <input
          className={inputClass + " max-w-md"}
          type="search"
          aria-label="Find student"
          placeholder="Search by name or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
      )}
      {failed ? (
        <p role="alert">Unable to load students.</p>
      ) : !data ? (
        loading
      ) : student ? (
        <div className="space-y-5">
          <h2 className="text-xl font-semibold">
            {student.name} · {student.email}
          </h2>
          {course && (
            <form
              className="grid gap-3 md:grid-cols-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget),
                  action = String(form.get("action"));
                if (
                  !window.confirm(
                    "Apply " +
                      action +
                      " to " +
                      student.email +
                      " in " +
                      course.titleEn +
                      "? This changes their learning record.",
                  )
                )
                  return;
                if (
                  await save({
                    kind: "student",
                    courseId: course.id,
                    revision: course.revision,
                    userId: student.id,
                    lessonId: form.get("lesson") || undefined,
                    action,
                    confirm: true,
                  })
                )
                  bump((v) => v + 1);
              }}
            >
              <select
                aria-label="Course"
                className={inputClass}
                value={course.id}
                onChange={(e) => setCourse(e.target.value)}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.titleEn}
                  </option>
                ))}
              </select>
              <select aria-label="Lesson" className={inputClass} name="lesson" key={course.id}>
                {course.lessons.map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.sourceId} · {l.titleEn}
                  </option>
                ))}
              </select>
              <select aria-label="Student action" name="action" className={inputClass}>
                {["reset-placement", "reset-progress", "reset-quiz", "reset-final", "start", "exempt"].map(
                  (a, i) => (
                    <option value={a} key={a}>
                      {
                        [
                          "Reset placement",
                          "Reset lesson progress",
                          "Reset quiz attempts",
                          "Reset final exam",
                          "Assign starting lesson",
                          "Grant exemption",
                        ][i]
                      }
                    </option>
                  ),
                )}
              </select>
              <Button>Apply change</Button>
            </form>
          )}
          {student.courses.map((c) => (
            <details open key={c.id}>
              <summary className="cursor-pointer font-semibold">
                {c.title} · {c.level} · {c.score}%
              </summary>
              {c.list?.map((l) => (
                <div className="border-b py-2 text-sm dark:border-slate-800" key={l.id}>
                  {l.sourceId} · {l.titleEn} ·{" "}
                  {l.progress?.completedAt ? "Completed" : (l.progress?.access ?? "Locked")}
                  {l.videos?.map((v, i) => (
                    <p key={i}>
                      Video {i + 1} · {Math.floor(v.contiguousMs / 1000)}s ·{" "}
                      {v.completedAt ? new Date(v.completedAt).toLocaleString() : "In progress"}
                    </p>
                  ))}
                  {l.progress?.attempts.map((a, i) => (
                    <p key={i}>
                      {new Date(a.createdAt).toLocaleString()} · {a.score}% · {a.passed ? "Passed" : "Failed"}
                    </p>
                  ))}
                </div>
              ))}
              {c.finals?.map((f, i) => (
                <p key={i}>
                  Final · {new Date(f.createdAt).toLocaleString()} · {f.score}%
                </p>
              ))}
            </details>
          ))}
          <h3 className="font-semibold">Activity history</h3>
          {data.timeline.map((a) => (
            <div key={a.id} className="break-words text-sm">
              {new Date(a.createdAt).toLocaleString()} · {a.courseId} · {a.event}{" "}
              {course?.lessons.find((l) => l.id === a.lessonId)?.sourceId} {a.actor && " · Admin " + a.actor}
              {a.details && (
                <span>
                  {" "}
                  ·{" "}
                  {Object.entries(a.details as Record<string, unknown>)
                    .filter(([k]) => !["answers", "versionId", "startLessonId", "previous"].includes(k))
                    .map(([k, v]) => k + " " + (typeof v === "object" ? JSON.stringify(v) : String(v)))
                    .join(" · ")}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="overflow-auto">
            <table className="w-full whitespace-nowrap text-start text-sm">
              <thead>
                <tr>
                  {[
                    "Student",
                    "Subscription",
                    "Level",
                    "Course",
                    "Module & lesson",
                    "Watch",
                    "Completed",
                    "Progress",
                    "Quiz avg.",
                    "Failed",
                    "Last activity",
                    "Status",
                  ].map((h) => (
                    <th className="p-3 text-start" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((s) =>
                  (s.courses.length ? s.courses : [null]).map((c) => (
                    <tr key={s.id + c?.id} className="border-t dark:border-slate-800">
                      <td className="p-3">
                        <button
                          onClick={() => open(s.id)}
                          className="text-start text-indigo-600 dark:text-indigo-300"
                        >
                          {s.name}
                          <small className="block">{s.email}</small>
                        </button>
                      </td>
                      {[
                        s.subscription,
                        c?.level,
                        c?.title,
                        c?.current,
                        s.minutes + " min",
                        c && c.done + "/" + c.total,
                        c?.total ? Math.round((c.done * 100) / c.total) + "%" : null,
                        s.average === null ? null : s.average + "%",
                        s.failed,
                        s.last && new Date(s.last).toLocaleString(),
                        c?.finished ? "Complete" : c?.assigned ? "Learning" : "Awaiting placement",
                      ].map((v, i) => (
                        <td className="p-3" key={i}>
                          {v ?? "—"}
                        </td>
                      ))}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          {!data.rows.length && <p>No matching students.</p>}
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>{" "}
          <Button variant="outline" disabled={data.rows.length < 30} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </>
      )}
    </AdminCard>
  );
}
