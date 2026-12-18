"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { policies, sourceStatuses, videoLibraryId, type CourseSettings } from "@/lib/academy/production";
import { useLanguage } from "@/lib/language-context";
import { AcademyImport } from "./AcademyImport";
import { AcademyField, AcademyLessonEditor, type Draft } from "./AcademyLessonEditor";
import { localText } from "./AcademyQuiz";
import { academyRequest } from "./managed-client";

type Catalog = CourseSettings & {
  id: string; titleEn: string; titleFa: string;
  lessons: { id: string; sourceId: string; moduleNumber: number | null; titleEn: string; titleFa: string; published: boolean;
    sourceStatus: string; liveVersionId: string | null; versions: { state: string; review: unknown }[] }[];
};
const root = "/api/admin/academy/managed";

function CourseSettingsForm({ course, onSave }: { course: Catalog; onSave: () => Promise<void> }) {
  const { t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [policy, setPolicy] = useState(course.policy);
  const [placement, setPlacement] = useState(JSON.stringify(course.placement, null, 2));
  const [finalExam, setFinal] = useState(JSON.stringify(course.finalExam, null, 2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <AdminCard>
    <details>
      <summary className="cursor-pointer font-semibold">{copy("settings")}</summary>
      <form className="mt-3 space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        setBusy(true);
        try {
          await academyRequest(root + "/course/" + course.id, "PUT", {
            revision: course.revision, policy, placement: JSON.parse(placement), finalExam: JSON.parse(finalExam),
          });
          await onSave();
        } catch (failure) {
          setError(failure instanceof SyntaxError ? "invalidInput" : failure instanceof Error ? failure.message : "requestFailed");
        } finally { setBusy(false); }
      }}>
        <AcademyField label={copy("unlockPolicy")}>
          <select className={inputClass} value={policy} onChange={(event) => setPolicy(event.target.value as CourseSettings["policy"])}>
            {policies.map((item) => <option key={item} value={item}>{copy("policy." + item)}</option>)}
          </select>
        </AcademyField>
        <p className="text-sm">{copy("settingsHelp")}</p>
        <AcademyField label={copy("placement")}><textarea dir="ltr" className={inputClass + " min-h-32 font-mono"} value={placement}
          spellCheck={false} onChange={(event) => setPlacement(event.target.value)} /></AcademyField>
        <AcademyField label={copy("final")}><textarea dir="ltr" className={inputClass + " min-h-32 font-mono"} value={finalExam}
          spellCheck={false} onChange={(event) => setFinal(event.target.value)} /></AcademyField>
        <details className="text-sm">
          <summary className="cursor-pointer">{copy("schema")}</summary>
          <pre className="overflow-auto rounded-lg bg-slate-100 p-3 text-start text-xs dark:bg-slate-900" dir="ltr">{[
            'placement = { "questions": [question, ...], "ranges": [{ "min": integer, "max": integer, "lessonId": "source ID" }, ...] }',
            'finalExam = { "questions": [question, ...], "passPercent": integer, "retry": boolean }',
            'question = { "prompt": localized, "options": [localized, localized, localized, localized], "correctIndex": 0–3, "explanation": localized }',
            'localized = { "en": "English text", "fa": "" }',
          ].join("\n")}</pre>
        </details>
        {error && <p role="alert" className="text-sm text-red-600">{copy("errors." + error)}</p>}
        <Button type="submit" disabled={busy}>{copy("saveSettings")}</Button>
      </form>
    </details>
  </AdminCard>;
}

export function ManagedAdmin() {
  const { language, t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [catalog, setCatalog] = useState<Catalog[]>([]);
  const [courseId, setCourseId] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [module, setModule] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState("sequence");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    const data = await academyRequest<Catalog[]>(root);
    setCatalog(data);
    setCourseId((selected) => data.some(({ id }) => id === selected) ? selected
      : data.find(({ id }) => id !== videoLibraryId)?.id ?? data[0]?.id ?? "");
  }, []);

  useEffect(() => { void reload().catch(() => setError("requestFailed")); }, [reload]);
  const course = catalog.find(({ id }) => id === courseId);
  const filtered = (course?.lessons ?? []).filter((item) => {
    const matches = (item.sourceId + " " + item.titleEn + " " + item.titleFa).toLowerCase().includes(search.trim().toLowerCase());
    return matches && (!module || String(item.moduleNumber) === module) && (!filter ||
      (filter === "published" ? item.published : filter === "draft" ? !item.published : filter === item.sourceStatus));
  });
  if (sort === "title") filtered.sort((a, b) => localText({ en: a.titleEn, fa: a.titleFa }, language)
    .localeCompare(localText({ en: b.titleEn, fa: b.titleFa }, language), language));
  if (sort === "reverse") filtered.reverse();
  const modules = Array.from(new Set(course?.lessons.map(({ moduleNumber }) => moduleNumber) ?? []));

  async function select(id: string) {
    setBusy(true);
    setError("");
    try { setDraft(await academyRequest<Draft>(root + "/lesson/" + id)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "requestFailed"); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap justify-end gap-3"><Link className="text-sm underline" href="/admin/academy/legacy">{copy("legacy")}</Link></div>
    <AcademyImport onSaved={reload} />
    {error && <p role="alert" className="text-sm text-red-600">{copy("errors." + error)}</p>}
    {!course && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">{copy("placementUnavailable")}</p>}
    {course && <>
      <AdminCard className="space-y-2">
        <AcademyField label={copy("course")}>
          <select className={inputClass} value={courseId} disabled={busy} onChange={(event) => {
            setCourseId(event.target.value); setDraft(null); setModule("");
          }}>{catalog.map((item) => <option key={item.id} value={item.id}>{localText({ en: item.titleEn, fa: item.titleFa }, language)}</option>)}</select>
        </AcademyField>
        {!course.placement && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">{copy("placementUnavailable")}</p>}
      </AdminCard>
      <CourseSettingsForm key={course.id + "-" + course.revision} course={course} onSave={reload} />
      <div className="grid items-start gap-4 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <AdminCard className="space-y-3">
          <h2 className="font-semibold">{t("academy.lessons")}</h2>
          <AcademyField label={copy("search")}><input className={inputClass} type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></AcademyField>
          <AcademyField label={copy("module")}><select className={inputClass} value={module} onChange={(event) => setModule(event.target.value)}>
            <option value="">{copy("all")}</option>{modules.map((item) => <option key={item} value={String(item)}>{item}</option>)}
          </select></AcademyField>
          <AcademyField label={copy("status")}><select className={inputClass} value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="">{copy("all")}</option><option value="draft">{copy("draft")}</option><option value="published">{copy("published")}</option>
            {sourceStatuses.map((item) => <option key={item} value={item}>{copy("source." + item)}</option>)}
          </select></AcademyField>
          <AcademyField label={copy("sort")}><select className={inputClass} value={sort} onChange={(event) => setSort(event.target.value)}>
            {["sequence", "reverse", "title"].map((item) => <option key={item} value={item}>{copy("sortBy." + item)}</option>)}
          </select></AcademyField>
          {!filtered.length && <p className="text-sm text-slate-500">{t("academy.noLessons")}</p>}
          <ol className="max-h-[40rem] space-y-1 overflow-auto">{filtered.map((item) => <li key={item.id}>
            <button className="w-full rounded-lg border border-slate-200 px-2 py-2 text-start text-sm hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
              type="button" disabled={busy} aria-current={item.id === draft?.id ? "true" : undefined} onClick={() => { void select(item.id); }}>
              <span className="block font-medium">{course.id !== videoLibraryId && item.sourceId + " · "}{localText({ en: item.titleEn, fa: item.titleFa }, language)}</span>
              <span className="block text-xs text-slate-500">{copy("source." + item.sourceStatus)} · {copy(item.published ? "published" : "draft")}</span>
              <span className="block text-xs text-slate-500">{copy("videoState." + (item.versions[0]?.state ?? "MISSING"))} · {copy(item.versions[0]?.review ? "reviewed" : "awaitingReview")}</span>
            </button>
          </li>)}</ol>
        </AdminCard>
        {draft && <AcademyLessonEditor key={draft.id} initial={draft} onCatalogChange={reload} />}
      </div>
    </>}
  </div>;
}

