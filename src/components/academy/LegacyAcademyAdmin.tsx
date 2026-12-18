"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AdminCard, ErrorState, LoadingState, inputClass } from "@/components/admin/AdminUI";
import { localText } from "@/components/academy/AcademyQuiz";
import { Button } from "@/components/ui/button";
import { lessonInputSchema, type LessonInput, type LessonQuestion } from "@/lib/academy/content";
import type { LearningText } from "@/lib/academy/types";
import english from "../../../public/locales/en/common.json";
import { DirectAcademyUpload } from "./DirectAcademyUpload";
import { cn } from "@/lib/utils";

type AdminLesson = LessonInput & { ready: boolean };
const emptyText = () => ({ en: "", fa: "" });
const newQuestion = (): LessonQuestion => ({
  prompt: emptyText(),
  options: Array.from({ length: 4 }, emptyText),
  correctIndex: 0,
  explanation: emptyText(),
});

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium"><span>{label}</span>{children}</label>;
}

function TextFields({ label, value, onChange, max, multiline }: {
  label: string;
  value: LearningText;
  onChange: (value: LearningText) => void;
  max: number;
  multiline?: boolean;
}) {
  const props = {
    maxLength: max, value: value.en,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange({ ...value, en: event.target.value }),
  };
  return <Field label={label}>
    {multiline ? <textarea {...props} rows={3} className={cn(inputClass, "h-auto py-2")} />
      : <input {...props} className={inputClass} />}
  </Field>;
}

const copy = (key: keyof typeof english.academy.admin) => english.academy.admin[key];
const num = new Intl.NumberFormat("en");

export function LegacyAcademyAdmin() {
  const [lessons, setLessons] = useState<AdminLesson[]>([]);
  const [selected, setSelected] = useState<LessonInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [filesSaved, setFilesSaved] = useState(false);

  const load = useCallback(async (uploadedId?: string) => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/admin/academy", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const items: AdminLesson[] = await response.json();
      setLessons(items);
      if (uploadedId) {
        const saved = items.find(({ id }) => id === uploadedId);
        if (!saved) throw new Error("Upload could not be loaded.");
        setSelected((draft) => draft?.id === uploadedId ? { ...draft, revision: saved.revision,
          videoKey: saved.videoKey, durationMs: saved.durationMs, coverKey: saved.coverKey, captionsEnKey: saved.captionsEnKey,
        } : saved);
        setFilesSaved(true);
      }
    } catch {
      setLoadError("requestFailed");
      if (uploadedId) throw new Error("Upload could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function select(item: LessonInput) {
    setSelected(item);
    setFilesSaved(false);
    setError("");
    setMessage("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || saving) return;
    setMessage("");
    const parsed = lessonInputSchema.safeParse(selected);
    if (!parsed.success) {
      setError("invalidInput");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/admin/academy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(typeof data.code === "string" ? data.code : "requestFailed");
        return;
      }
      const saved: AdminLesson = data;
      setLessons((current) => [...current.filter((item) => item.id !== saved.id), saved].sort((a, b) => a.position - b.position));
      setSelected(saved);
      setMessage(saved.published && !saved.ready ? "savedPreparing" : "saved");
    } catch {
      setError("requestFailed");
    } finally {
      setSaving(false);
    }
  }

  function setField<K extends keyof LessonInput>(key: K, value: LessonInput[K]) {
    setSelected((current) => current ? { ...current, [key]: value } : current);
    setMessage("");
  }

  function newVideo() {
    setSelected(null);
    setFilesSaved(false);
    setMessage("");
    setError("");
  }

  function replaceQuestion(index: number, replacement: LessonQuestion) {
    if (selected) setField("questions", selected.questions.map((question, i) => i === index ? replacement : question));
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[17rem_minmax(0,1fr)]" lang="en" dir="ltr">
      <AdminCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{english.academy.lessons}</h2>
          <Button variant="outline" size="sm" disabled={saving || !selected} onClick={newVideo}>New video</Button>
        </div>
        {loading && <LoadingState label={english.academy.loading} />}
        {loadError && <ErrorState message={english.academy.errors.requestFailed} onRetry={() => { void load(); }} />}
        {!loading && !loadError && !lessons.length && <p className="text-sm text-slate-500">{english.academy.noLessons}</p>}
        {lessons.map((item) => (
          <Button key={item.id} variant="outline" disabled={saving} aria-current={item.id === selected?.id ? "true" : undefined}
            onClick={() => select(item)} className="h-auto w-full flex-col items-start gap-1 whitespace-normal py-2 text-start">
            <span className="break-all">{num.format(item.position)}. {localText(item.title, "en")}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {item.published ? copy("published") : copy("draft")} · {item.ready ? copy("contentReady") : english.academy.status.preparing}
            </span>
          </Button>
        ))}
      </AdminCard>

      <div className="space-y-4">
        <AdminCard className="space-y-4">
          <h2 className="text-lg font-semibold">{selected ? localText(selected.title, "en") : "Upload a video"}</h2>
          <DirectAcademyUpload key={selected?.id ?? "new"} lesson={selected?.id && selected.revision
            ? { id: selected.id, revision: selected.revision } : undefined} onComplete={load} />
          {filesSaved && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">Files saved.</p>}
        </AdminCard>
        {selected && <AdminCard>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Lesson settings</summary>
          <form onSubmit={save} className="mt-4 space-y-5">
            <fieldset disabled={saving} className="min-w-0 space-y-5">
              <legend className="mb-4 text-lg font-semibold">{copy("editLesson")}</legend>
              <TextFields label={copy("title")} max={160} value={selected.title} onChange={(value) => setField("title", value)} />
              <TextFields label={copy("description")} max={3000} value={selected.description} onChange={(value) => setField("description", value)} multiline />
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={copy("position")}>
                  <input type="number" min={1} max={100000} className={inputClass} required value={selected.position || ""}
                    onChange={(event) => setField("position", Number(event.target.value))} />
                </Field>
                <Field label={copy("watchPercent")}>
                  <input type="number" min={1} max={100} className={inputClass} required value={selected.watchPercent || ""}
                    onChange={(event) => setField("watchPercent", Number(event.target.value))} />
                </Field>
                <Field label={copy("passPercent")}>
                  <input type="number" min={1} max={100} className={inputClass} required value={selected.passPercent || ""}
                    onChange={(event) => setField("passPercent", Number(event.target.value))} />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={selected.published} className="accent-blue-600"
                  onChange={(event) => setField("published", event.target.checked)} />
                {copy("publish")}
              </label>
              <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">{english.academy.quiz}</h2>
                  <Button type="button" variant="outline" size="sm" disabled={selected.questions.length >= 40}
                    onClick={() => setField("questions", [...selected.questions, newQuestion()])}>{copy("addQuestion")}</Button>
                </div>
                {!selected.questions.length && <p className="text-sm text-slate-500">{copy("noQuestions")}</p>}
                {selected.questions.map((question, index) => (
                  <div key={index} className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">{copy("question")} {num.format(index + 1)}</h3>
                      <Button type="button" variant="ghost" size="sm"
                        onClick={() => setField("questions", selected.questions.filter((_, i) => i !== index))}>{copy("remove")}</Button>
                    </div>
                    <TextFields label={copy("prompt")} max={600} value={question.prompt}
                      onChange={(prompt) => replaceQuestion(index, { ...question, prompt })} />
                    {question.options.map((option, optionIndex) => (
                      <TextFields key={optionIndex} label={`${copy("option")} ${num.format(optionIndex + 1)}`} max={400} value={option}
                        onChange={(value) => replaceQuestion(index, {
                          ...question, options: question.options.map((item, i) => i === optionIndex ? value : item),
                        })} />
                    ))}
                    <Field label={copy("correct")}>
                      <select className={inputClass} value={question.correctIndex}
                        onChange={(event) => replaceQuestion(index, { ...question, correctIndex: Number(event.target.value) })}>
                        {question.options.map((_, i) => <option key={i} value={i}>{copy("option")} {num.format(i + 1)}</option>)}
                      </select>
                    </Field>
                    <TextFields label={copy("explanation")} max={1600} value={question.explanation}
                      onChange={(explanation) => replaceQuestion(index, { ...question, explanation })} multiline />
                  </div>
                ))}
              </section>
            </fieldset>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{english.academy.errors[error as keyof typeof english.academy.errors] ?? english.academy.errors.requestFailed}</p>}
            {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{copy(message === "savedPreparing" ? "savedPreparing" : "saved")}</p>}
            <Button className="text-white" type="submit" disabled={saving}>{copy(saving ? "saving" : "save")}</Button>
          </form>
          </details>
        </AdminCard>}
      </div>
    </div>
  );
}
