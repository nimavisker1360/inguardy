"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  Film,
  ClipboardCheck,
  ListChecks,
  Users,
  ShieldCheck,
  Settings,
  GripVertical,
} from "lucide-react";
import { toast } from "sonner";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { policies } from "@/lib/academy/production";
import type { adminCourses } from "@/server/academy/managed-admin";
import { AcademyImport } from "./AcademyImport";
import { AcademyLessonEditor, type Draft } from "./AcademyLessonEditor";
import { academyRequest } from "./managed-client";
import { Overview, Students } from "./AcademyReports";
import { AssessmentEditor } from "./AssessmentEditor";
import { PlacementBank } from "./PlacementBank";
import { scope } from "@/lib/academy/placement";
import { PublishingSettings, PipelinePanel } from "./PublicationPanel";
import { BulkImport } from "./BulkImport";

export type Catalog = Awaited<ReturnType<typeof adminCourses>>[number];
const root = "/api/admin/academy/managed/";
const tabs = [
  "Overview",
  "Courses & Modules",
  "Video Manager",
  "Placement Tests",
  "Quiz Manager",
  "Student Progress",
  "Video Security",
  "Learning Settings",
];
const icons = [BarChart3, BookOpen, Film, ClipboardCheck, ListChecks, Users, ShieldCheck, Settings];
const policyNames = ["Video and lesson quiz", "Video only", "Video and module exam"];
const options = (names: string[]) =>
  names.map((n) => (
    <option key={n} value={n}>
      {n}
    </option>
  ));
function field(name: string, label: string, value: string | number = "", required = false) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <input
        name={name}
        required={required}
        className={inputClass}
        type={typeof value === "number" ? "number" : "text"}
        min={typeof value === "number" ? 0 : undefined}
        readOnly={
          !!value &&
          ((name === "number" && label === "Existing module number") ||
            (name === "sourceId" && label === "Existing lesson number"))
        }
        defaultValue={value}
      />
    </label>
  );
}
function long(name: string, label: string, value = "") {
  return (
    <label className="grid gap-1 text-sm sm:col-span-2">
      {label}
      <textarea name={name} defaultValue={value} className={inputClass + " min-h-20"} />
    </label>
  );
}
export function LearningManagement() {
  const [tab, go] = useState(0);
  const [courses, set] = useState<Catalog[]>([]);
  const [plans, setPlans] = useState<{ name: string; slug: string }[]>([]);
  const [courseId, select] = useState("");
  const [moduleId, mod] = useState(0),
    [lessonId, pick] = useState("");
  const [editor, edit] = useState(""),
    [number, setNumber] = useState(0),
    [selected, choose] = useState("");
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [draft, load] = useState<Draft>();
  const [exam, target] = useState("lesson");
  const [mode, setMode] = useState("single");
  const [notice, message] = useState("");
  const reload = useCallback(async () => {
    const [courses, plans] = await Promise.all([
      academyRequest<Catalog[]>(root.slice(0, -1)),
      academyRequest<{ name: string; slug: string }[]>(root + "plans"),
    ]);
    set(courses);
    setPlans(plans);
  }, []);
  useEffect(() => {
    void reload().catch(() => fail("Could not load the catalog."));
  }, [reload]);
  const c =
    courses.find((x) => x.id === courseId) ?? courses.find((x) => x.id !== "video-library") ?? courses[0];
  const m = c?.modules.find((x) => x.number === number);
  const l = c?.lessons.find((x) => x.id === selected);
  const filtered = (c?.lessons ?? []).filter((x) => !moduleId || moduleId === x.moduleNumber);
  const lesson = filtered.find((x) => x.id === lessonId) ?? filtered[0];
  const common = { courseId: c?.id, revision: c?.revision };
  const activeLessonId = lesson?.id;
  const single = (tab === 2 && mode === "single") || (tab === 4 && exam === "lesson");
  useEffect(() => {
    let active = true;
    load(undefined);
    if (activeLessonId && single)
      void academyRequest<Draft>(root + "lesson/" + activeLessonId)
        .then((d) => {
          if (active) load(d);
        })
        .catch(() => {
          if (active) fail("Unable to open this lesson.");
        });
    return () => {
      active = false;
    };
  }, [activeLessonId, single]);
  async function save(data: object, route = "catalog") {
    if (busy) return false;
    wait(true);
    fail("");
    message("");
    try {
      const result = await academyRequest<{ id: string; lessonId?: string }>(
        root + route,
        route === "catalog" ? "POST" : "PUT",
        data,
      );
      await reload();
      if (result.id) select(result.id);
      if (result.lessonId) pick(result.lessonId);
      edit("");
      message("Changes saved");
      toast.success("Changes saved");
      return true;
    } catch (e) {
      const errors: Record<string, string> = {
        examUnavailable: "Add a module exam or change the completion policy first.",
        duplicate: "This slug or lesson number is already in use.",
        prerequisite: "Prerequisites must appear before the dependent module.",
        contentChanged: "The catalog changed. Reload and try again.",
        placementRanges: "Use every score from 0 to 100 once and select a lesson in this course.",
        fiveQuestionsRequired: "Check the question count on published lessons.",
        invalidInput: "Check required fields, numeric limits, addresses and lesson numbers.",
      };
      fail(errors[e instanceof Error ? e.message : ""] ?? "Unable to save. Check the form and try again.");
      return false;
    } finally {
      wait(false);
    }
  }
  function switchTab(n: number) {
    go(n);
    edit("");
    fail("");
    message("");
    target("lesson");
    setMode("single");
  }
  const course = editor === "new" ? undefined : c;
  const access = course?.access ?? ["ACTIVE"];
  const modules = c?.modules ?? [];
  const lessons = c?.lessons ?? [];
  const selector = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">
        Module
        <select
          className={inputClass}
          value={moduleId}
          onChange={(e) => {
            mod(+e.target.value);
            pick("");
          }}
        >
          <option value="0">All modules</option>
          {modules.map((x) => (
            <option key={x.number} value={x.number}>
              {x.number} · {x.title}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Lesson
        <select className={inputClass} value={lesson?.id ?? ""} onChange={(e) => pick(e.target.value)}>
          {filtered.map((x) => (
            <option key={x.id} value={x.id}>
              {x.sourceId} · {x.titleEn} {x.published ? "• Published" : "• Draft"}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
  return (
    <div className="min-w-0 space-y-5 pb-12">
      <nav
        className="flex flex-wrap gap-1 border-b pb-3 dark:border-slate-800"
        aria-label="Learning Management"
      >
        {tabs.map((name, i) => {
          const Icon = icons[i];
          return (
            <Button
              type="button"
              key={name}
              variant={tab === i ? "default" : "ghost"}
              size="sm"
              aria-current={tab === i ? "page" : undefined}
              onClick={() => switchTab(i)}
            >
              <Icon className="size-4" />
              {name}
            </Button>
          );
        })}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{tabs[tab]}</h2>
        {tab !== 0 && tab !== 5 && c && (
          <select
            className={inputClass + " max-w-sm"}
            aria-label="Course"
            value={c.id}
            onChange={(e) => {
              select(e.target.value);
              mod(0);
              pick("");
              target("lesson");
              edit("");
            }}
          >
            {courses.map((x) => (
              <option key={x.id} value={x.id}>
                {x.titleEn} · {x.status.toLowerCase()}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-600">
          {notice}
        </p>
      )}
      {tab === 0 && <Overview />}
      {tab === 3 && <><Button asChild><Link href="/admin/academy/assessment">Trader DNA · Question Bank</Link></Button><PlacementBank courses={courses} /></>}
      {tab === 5 && <Students courses={courses} save={save} />}
      {!c && tab > 1 && tab !== 5 && (
        <AdminCard>
          <p className="mb-4">Create a course or import your production files to begin.</p>
          <Button onClick={() => switchTab(1)}>Courses & Modules</Button>
        </AdminCard>
      )}
      {tab === 1 && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => edit("new")}>New course</Button>
            {c && (
              <>
                <Button variant="outline" onClick={() => edit("course")}>
                  Edit course
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setNumber(0);
                    edit("module");
                  }}
                >
                  New module
                </Button>
                <Button
                  disabled={!modules.length}
                  variant="outline"
                  onClick={() => {
                    choose("");
                    edit("lesson");
                  }}
                >
                  New lesson
                </Button>
              </>
            )}
          </div>
          {editor && (
            <AdminCard>
              <form
                className="grid gap-4 sm:grid-cols-2"
                key={editor + number + selected}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  const data: Record<string, unknown> = Object.fromEntries(form);
                  for (const k of [
                    "sort",
                    "number",
                    "moduleNumber",
                    "passPercent",
                    "minutes",
                    "quizSize",
                    "retryLimit",
                  ])
                    if (form.has(k)) data[k] = Number(form.get(k));
                  if (editor === "lesson")
                    await save({
                      ...common,
                      ...data,
                      kind: "lesson",
                      id: l?.id,
                      completion: data.completion || null,
                    });
                  else if (editor === "module")
                    await save({
                      ...common,
                      ...data,
                      kind: "module",
                      published: form.has("published"),
                      prerequisite: Number(data.prerequisite) || null,
                    });
                  else
                    await save({
                      ...data,
                      kind: "course",
                      id: course?.id,
                      revision: course?.revision,
                      access: form.getAll("access"),
                      grants: String(data.grants)
                        .split(/[\s,]+/)
                        .filter(Boolean),
                      watermark: !!course?.watermark,
                      allowReview: !!course?.allowReview,
                    });
                }}
              >
                {editor === "lesson" ? (
                  <>
                    {field(
                      "sourceId",
                      l ? "Existing lesson number" : "Lesson number (e.g. 3.1)",
                      l?.sourceId ?? "",
                      true,
                    )}
                    <label className="grid text-sm">
                      Module
                      <select
                        className={inputClass}
                        name="moduleNumber"
                        required
                        defaultValue={l?.moduleNumber ?? modules[0]?.number}
                      >
                        {modules.map((x) => (
                          <option key={x.number} value={x.number}>
                            {x.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    {field("titleEn", "Title", l?.titleEn, true)}
                    {field("titleFa", "Persian title", l?.titleFa)}
                    {long("descriptionEn", "Description", l?.descriptionEn)}
                    {long("descriptionFa", "Persian description", l?.descriptionFa)}
                    {long("objectives", "Learning objectives", l?.objectives)}
                    {long("resources", "Resources", l?.resources)}
                    {field(
                      "sort",
                      "Position in module",
                      l
                        ? lessons
                            .filter((x) => x.moduleNumber === l.moduleNumber)
                            .findIndex((x) => x.id === l.id) + 1
                        : lessons.length + 1,
                    )}
                    <label className="grid text-sm">
                      Completion
                      <select name="completion" className={inputClass} defaultValue={l?.completion ?? ""}>
                        <option value="">Course default</option>
                        {policies.map((p, i) => (
                          <option key={p} value={p}>
                            {policyNames[i]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {field("passPercent", "Passing score (%)", l?.passPercent ?? 80)}
                    {field("quizSize", "Questions", l?.quizSize ?? 5)}
                    {field("retryLimit", "Attempts (0 for unlimited)", l?.retryLimit ?? 0)}
                  </>
                ) : editor === "module" ? (
                  <>
                    {field(
                      "number",
                      m ? "Existing module number" : "Module number",
                      m?.number ?? modules.length + 1,
                      true,
                    )}
                    {field("title", "Title", m?.title, true)}
                    {long("description", "Description", m?.description)}
                    {long("objectives", "Learning objectives", m?.objectives)}
                    {field("difficulty", "Difficulty", m?.difficulty)}
                    {field("sort", "Order", m?.sort ?? modules.length + 1)}
                    <label className="grid text-sm">
                      Prerequisite
                      <select name="prerequisite" className={inputClass} defaultValue={m?.prerequisite ?? 0}>
                        <option value="0">None</option>
                        {modules
                          .filter((x) => x !== m)
                          .map((x) => (
                            <option key={x.number} value={x.number}>
                              {x.title}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      <input name="published" type="checkbox" defaultChecked={m?.published ?? false} />{" "}
                      Published
                    </label>
                  </>
                ) : (
                  <>
                    {field("titleEn", "Title", course?.titleEn, true)}
                    {field("slug", "Slug", course?.slug ?? course?.id, true)}
                    {field("titleFa", "Persian title", course?.titleFa)}
                    {field("language", "Language code", course?.language ?? "en", true)}
                    {long("description", "Description", course?.description)}
                    {field("difficulty", "Difficulty", course?.difficulty)}
                    {field("cover", "Cover image URL (HTTPS)", course?.cover)}
                    {field("minutes", "Estimated minutes", course?.minutes ?? 0)}
                    {field("sort", "Sort order", course?.sort ?? courses.length + 1)}
                    <label className="grid text-sm">
                      Publication
                      <select name="status" className={inputClass} defaultValue={course?.status ?? "DRAFT"}>
                        {options(["DRAFT", "PUBLISHED", "ARCHIVED"])}
                      </select>
                    </label>
                    <fieldset className="flex flex-wrap gap-3 text-sm sm:col-span-2">
                      <legend className="mb-2 font-medium">Course access · select all that apply</legend>
                      {[
                        ["ACTIVE", "Any active subscription"],
                        ["FREE", "Free for all signed-in users"],
                        ["TRIAL", "Trial"],
                        ["PAID", "Paid"],
                        ...plans.map((p) => ["plan:" + p.slug, p.name]),
                      ].map(([v, label]) => (
                        <label key={v}>
                          <input
                            type="checkbox"
                            name="access"
                            value={v}
                            defaultChecked={access.includes(v)}
                          />{" "}
                          {label}
                        </label>
                      ))}
                    </fieldset>
                    {long("grants", "Individual grants · email addresses", course?.grants.join("\n"))}
                  </>
                )}
                <div className="flex gap-3 sm:col-span-2">
                  <Button disabled={busy}>Save {editor === "new" ? "course" : editor}</Button>
                  <Button type="button" variant="outline" onClick={() => edit("")}>
                    Cancel
                  </Button>
                </div>
              </form>
            </AdminCard>
          )}
          {modules.map((x) => (
            <AdminCard key={x.number}>
              <div
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", String(x.number))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void save({
                    ...common,
                    kind: "move",
                    module: Number(e.dataTransfer.getData("text/plain")),
                    before: x.number,
                  });
                }}
                className="flex cursor-grab items-center gap-2"
              >
                <GripVertical className="size-4" />
                <h3 className="grow font-semibold">
                  {x.number} · {x.title} <small>{x.published ? "Published" : "Draft"}</small>
                </h3>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setNumber(x.number);
                    edit("module");
                    window.scrollTo(0, 0);
                  }}
                >
                  Edit module
                </Button>
              </div>
              {lessons
                .filter((y) => y.moduleNumber === x.number)
                .map((y) => (
                  <div
                    key={y.id}
                    className="mt-2 flex flex-wrap items-center gap-3 border-t pt-2 text-sm dark:border-slate-800"
                  >
                    <span className="grow">
                      {y.sourceId} · {y.titleEn}
                    </span>
                    <small>
                      {y.sourceStatus} · {y.published ? "Published" : (y.versions[0]?.state ?? "Draft")}
                    </small>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        choose(y.id);
                        edit("lesson");
                        window.scrollTo(0, 0);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        pick(y.id);
                        mod(x.number);
                        switchTab(2);
                      }}
                    >
                      Video & preview
                    </Button>
                  </div>
                ))}
            </AdminCard>
          ))}
          <details>
            <summary className="cursor-pointer font-medium">Import production order</summary>
            <AcademyImport onSaved={reload} />
          </details>
        </>
      )}
      {c && (
        <div key={c.id + "-" + tab} className="space-y-4">
          {tab === 2 && (
            <div className="flex flex-wrap gap-3">
              <Button variant={mode === "single" ? "default" : "outline"} onClick={() => setMode("single")}>
                Single lesson
              </Button>
              <Button variant={mode === "bulk" ? "default" : "outline"} onClick={() => setMode("bulk")}>
                Bulk module import
              </Button>
            </div>
          )}
          {tab === 2 && mode === "single" && (
            <PipelinePanel
              course={c}
              reload={reload}
              open={(id) => {
                mod(0);
                pick(id);
                setTimeout(
                  () => document.getElementById("lesson-editor")?.scrollIntoView({ behavior: "smooth" }),
                  100,
                );
              }}
            />
          )}
          {tab === 7 && c.id !== "video-library" && <PublishingSettings course={c} reload={reload} />}
          {tab === 2 && mode === "bulk" && <BulkImport course={c} reload={reload} />}
          {tab === 4 && (
            <select
              className={inputClass + " max-w-md"}
              aria-label="Quiz assignment"
              value={exam}
              onChange={(e) => target(e.target.value)}
            >
              <option value="lesson">Lesson quiz</option>
              {modules.map((x) => (
                <option key={x.number} value={x.number}>
                  Module {x.number} · {x.title}
                </option>
              ))}
              <option value="final">Final course examination</option>
            </select>
          )}
          {single && (
            <>
              <AdminCard className="space-y-3">
                <div id="lesson-editor">{selector}</div>
                <p className="text-sm text-slate-500">
                  {lesson
                    ? "Manage files, quizzes and review below. Publication follows Learning Settings."
                    : "Add a lesson under Courses & Modules first."}
                </p>
              </AdminCard>
              {draft && draft.id === lesson?.id && (
                <AcademyLessonEditor key={draft.id} initial={draft} onCatalogChange={reload} />
              )}
            </>
          )}
          {((tab === 3 && !scope.some(s => s === c.slug)) || (tab === 4 && !single)) && (
            <AssessmentEditor
              key={exam + c.revision}
              course={c}
              placement={tab === 3}
              moduleNumber={Number(exam) || undefined}
              save={save}
            />
          )}
          {tab === 6 && (
            <AdminCard>
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  void save({
                    ...c,
                    kind: "course",
                    slug: c.slug ?? c.id,
                    watermark: form.has("watermark"),
                    allowReview: form.has("allowReview"),
                  });
                }}
              >
                <p>
                  Private encrypted HLS · One active playback session per student · 90 seconds of inactivity
                  before expiration
                </p>
                <label>
                  <input type="checkbox" name="watermark" defaultChecked={c.watermark} /> Show a moving
                  student and session ID
                </label>
                <label>
                  <input type="checkbox" name="allowReview" defaultChecked={c.allowReview} /> Allow seeking
                  after the lesson is passed
                </label>
                <p className="text-sm text-slate-500">
                  DRM is not enabled. Screen recording may still be possible.
                </p>
                <Button className="justify-self-start">Save video security</Button>
              </form>
            </AdminCard>
          )}
          {tab === 7 && (
            <AdminCard>
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save({ ...c, policy: new FormData(e.currentTarget).get("policy") }, "course/" + c.id);
                }}
              >
                <label>
                  Default completion requirement
                  <select name="policy" className={inputClass} defaultValue={c.policy}>
                    {policies.map((p, i) => (
                      <option key={p} value={p}>
                        {policyNames[i]}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-sm">
                  Configure placement before enrollment. Configure module and final examinations in Quiz
                  Manager.
                </p>
                <Button className="justify-self-start">Save settings</Button>
              </form>
            </AdminCard>
          )}
        </div>
      )}
      <footer className="flex flex-wrap gap-4 text-sm text-slate-500">
        <Link href="/admin/academy/legacy" className="underline">
          Legacy lessons
        </Link>
        <Link className="underline" href="/admin/academy/managed">
          Video library
        </Link>
      </footer>
    </div>
  );
}
