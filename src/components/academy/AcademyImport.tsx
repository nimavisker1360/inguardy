"use client";

import { useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { sourceFiles } from "@/lib/academy/production";
import { useLanguage } from "@/lib/language-context";
import { academyRequest } from "./managed-client";

type Documents = Partial<Record<(typeof sourceFiles)[number], string>>;
type Preview = {
  missing: string[];
  digest: string;
  problems: string[];
  warnings: string[];
  differences: string[] | null;
  rows: {
    lessonId: string;
    nextLessonId: string | null;
    sourceStatus: string;
    title: { en: string; fa: string };
  }[];
  articles31: { title: string; text: string }[];
  articles32: { title: string; text: string }[];
  nextProductionLessonId: string | null;
  result?: { created: number; existing: number };
};

export function AcademyImport({ onSaved }: { onSaved: () => Promise<void> }) {
  const { t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [documents, setDocuments] = useState<Documents>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function execute(digest?: string) {
    setBusy(true);
    setError("");
    try {
      setPreview(
        await academyRequest<Preview>("/api/admin/academy/managed/import", "POST", { documents, digest }),
      );
      if (digest) await onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "requestFailed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminCard className="space-y-3">
      <details open>
        <summary className="cursor-pointer font-semibold">{copy("import")}</summary>
        <p className="my-3 text-sm text-slate-500">{copy("importHelp")}</p>
        <input
          aria-label={copy("sourceFiles")}
          className={inputClass}
          type="file"
          multiple
          accept=".json,.md,.html"
          disabled={busy}
          onChange={async (event) => {
            const values = Array.from(event.currentTarget.files ?? []);
            if (
              values.some(
                (file) => !sourceFiles.some((name) => name === file.name) || file.size > 2 * 1024 * 1024,
              )
            ) {
              setError("invalidSourceFile");
              return;
            }
            setPreview(null);
            setError("");
            const entries = await Promise.all(values.map(async (file) => [file.name, await file.text()]));
            setDocuments((current) => ({ ...current, ...Object.fromEntries(entries) }));
          }}
        />
        {Object.keys(documents).length > 0 && (
          <ul className="mt-2 text-xs break-all" dir="ltr">
            {Object.keys(documents).map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              void execute();
            }}
          >
            {copy("importPreview")}
          </Button>
          {preview && !preview.problems.length && !preview.differences?.length && (
            <Button
              disabled={busy}
              onClick={() => {
                void execute(preview.digest);
              }}
            >
              {copy("saveImport")}
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-red-600">
            {copy("errors." + error)}
          </p>
        )}
        {preview && (
          <div className="mt-4 space-y-3 text-sm">
            {preview.nextProductionLessonId && (
              <p>
                {copy("productionNext")} {preview.nextProductionLessonId}
              </p>
            )}
            {preview.result && (
              <p role="status">
                {copy("imported")} {preview.result.created} · {copy("existing")} {preview.result.existing}
              </p>
            )}
            {preview.missing.length > 0 && (
              <section>
                <h3 className="font-semibold">{copy("missingFiles")}</h3>
                <ul className="break-all text-start" dir="ltr">
                  {preview.missing.map((file) => (
                    <li key={file}>{file}</li>
                  ))}
                </ul>
              </section>
            )}
            {preview.problems.concat(preview.warnings, preview.differences ?? []).length > 0 && (
              <ul className="text-amber-700 dark:text-amber-300" dir="ltr">
                {preview.problems
                  .concat(preview.warnings, preview.differences ?? [])
                  .map((problem, index) => (
                    <li key={index}>{problem}</li>
                  ))}
              </ul>
            )}
            <p>
              {copy(
                preview.differences === null
                  ? "transcriptUnknown"
                  : preview.differences.length
                    ? "transcriptMismatch"
                    : "transcriptMatch",
              )}
            </p>
            {preview.rows.length > 0 && (
              <details>
                <summary className="cursor-pointer">
                  {copy("rows")} ({preview.rows.length})
                </summary>
                <ol dir="ltr" className="max-h-64 overflow-auto">
                  {preview.rows.map((row, index) => (
                    <li key={index}>
                      {row.lessonId} · {row.title.en || row.title.fa} · {copy("source." + row.sourceStatus)} ·{" "}
                      {row.nextLessonId ?? "—"}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {[preview.articles31, preview.articles32].map(
              (articles, index) =>
                articles.length > 0 && (
                  <details key={index}>
                    <summary className="cursor-pointer">
                      {copy("articles")} {index ? "3.2" : "3.1"} ({articles.length})
                    </summary>
                    <div dir="auto" className="max-h-72 space-y-3 overflow-auto">
                      {articles.map((article, i) => (
                        <div key={i}>
                          <h3 className="font-semibold">{article.title}</h3>
                          <p className="whitespace-pre-wrap">{article.text}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                ),
            )}
          </div>
        )}
      </details>
    </AdminCard>
  );
}
