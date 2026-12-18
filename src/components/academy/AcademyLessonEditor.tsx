"use client";

import { QuestionBank } from "./AssessmentEditor";
import type { LessonQuestion } from "@/lib/academy/content";
import { useEffect, useState, type ReactNode } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import type { LearningText, QuizQuestion } from "@/lib/academy/types";
import type { ProductionDraft, QualityReview } from "@/lib/academy/production";
import { AcademyUpload } from "./AcademyUpload";
import { ManagedPlayer } from "./ManagedPlayer";
import { academyRequest, uploadAcademyAsset } from "./managed-client";

export type Draft = {
  manualRequired: boolean;
  id: string;
  revision: number;
  title: LearningText;
  production: ProductionDraft;
  questions: (QuizQuestion & Partial<LessonQuestion>)[];
  answerKey: number[];
  versions: Version[];
  liveVersionId: string | null;
  published: boolean;
  requiresRecording: boolean;
  sourceContent: { articles: { title: string; text: string }[]; transcriptVerified: boolean } | null;
};
type Version = {
  reviewState: string;
  validationErrors: string[];
  language: string;
  active: boolean;
  percent: number;
  id: string;
  durationMs: number | null;
  state: string;
  error: string | null;
  attempts: number;
  uploadBytes: number;
  receivedBytes: number;
  assets: { cover?: string; captions?: string; tracks?: Record<string, string> } | null;
  review: QualityReview | null;
  frozen: boolean;
  createdAt: string;
};
const root = "/api/admin/academy/managed";
const area = "min-h-20 " + inputClass;
const quality = ["picture", "sound", "captions", "charts"] as const;
const blank: LearningText = { en: "", fa: "" };

export function AcademyField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

function LocalizedFields({
  label,
  value,
  update,
}: {
  label: string;
  value: LearningText;
  update: (value: LearningText) => void;
}) {
  return (
    <AcademyField label={label}>
      <input
        className={inputClass}
        value={value.en}
        onChange={(event) => update({ ...value, en: event.target.value })}
      />
    </AcademyField>
  );
}

function VersionEditor({
  item,
  draft,
  refresh,
  replace,
}: {
  item: Version;
  draft: Draft;
  refresh: () => Promise<void>;
  replace: (draft: Draft) => void;
}) {
  const { t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [lang, language] = useState("en");
  const [preview, setPreview] = useState(false);
  const [review, setReview] = useState<QualityReview>(
    item.review ?? {
      picture: false,
      sound: false,
      captions: false,
      charts: false,
      recordingEvidence: "",
    },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = root + "/version/" + item.id;
  const previewUrl = root + "/preview/" + item.id + "/";
  const live = item.active && draft.published;

  async function act(operation: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await operation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "requestFailed");
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File, kind: "cover" | "captions") {
    try {
      await uploadAcademyAsset(item.id, kind, file, undefined, kind === "captions" ? lang : "en");
    } catch (e) {
      throw Error(file.name + " · " + draft.title.en + " · " + (e as Error).message);
    }
    await refresh();
  }

  return (
    <details className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <summary className="cursor-pointer">
        {item.language.toUpperCase()} ·{" "}
        {["ABANDONED", "CANCELLED"].includes(item.state) ? item.state : copy("videoState." + item.state)}{" "}
        {item.state === "PROCESSING" && item.percent + "%"} · {new Date(item.createdAt).toLocaleString()}{" "}
        {live && " · " + copy("published")}
      </summary>
      {item.error && (
        <p role="status" className="text-amber-700 dark:text-amber-300">
          {item.error} ({item.attempts}/3)
        </p>
      )}
      {item.state === "UPLOADING" && <p>{Math.floor((item.receivedBytes * 100) / item.uploadBytes)}%</p>}
      {item.state === "READY" && (
        <>
          <p className="text-sm">
            {copy("duration")} {Math.round((item.durationMs ?? 0) / 1000)} s
          </p>
          {!item.frozen && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-sm sm:col-span-2">
                Subtitle language · two-letter code · available{" "}
                {["en", ...Object.keys(item.assets?.tracks ?? {})].join(", ")}
                <input
                  maxLength={2}
                  className={inputClass}
                  value={lang}
                  onChange={(e) => language(e.target.value.toLowerCase())}
                />
              </label>
              {(["cover", "captions"] as const).map((kind) => (
                <AcademyField key={kind} label={copy(kind) + (item.assets?.[kind] ? " ✓" : "")}>
                  <input
                    type="file"
                    className={inputClass}
                    disabled={busy}
                    accept={kind === "cover" ? "image/jpeg,image/png,image/webp" : ".vtt,.srt"}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void act(() => upload(file, kind));
                    }}
                  />
                </AcademyField>
              ))}
            </div>
          )}
          <Button variant="outline" onClick={() => setPreview(!preview)}>
            {copy(preview ? "hidePreview" : "learnerPreview")}
          </Button>
          {preview && (
            <ManagedPlayer
              lessonId={draft.id}
              versionId={item.id}
              previewUrl={previewUrl + "master.m3u8"}
              captions={item.assets?.captions ? previewUrl + "captions" : null}
              cover={item.assets?.cover ? previewUrl + "cover" : null}
            />
          )}
          <p className="text-sm">{item.reviewState.replaceAll("_", " ")}</p>
          {item.validationErrors?.map((msg) => (
            <p key={msg} role="alert" className="text-sm text-amber-700 dark:text-amber-300">
              {msg}
            </p>
          ))}
          {!item.frozen &&
            (draft.manualRequired || draft.requiresRecording || item.reviewState === "MANUALLY_REJECTED") && (
              <fieldset className="grid gap-2 border-t pt-3">
                <legend className="text-sm font-semibold">{copy("manualReview")}</legend>
                {(draft.manualRequired || item.reviewState === "MANUALLY_REJECTED") &&
                  quality.map((key) => (
                    <label key={key} className="flex items-start gap-2 text-sm">
                      <input
                        className="mt-1"
                        type="checkbox"
                        checked={review[key]}
                        onChange={(event) => setReview({ ...review, [key]: event.target.checked })}
                      />
                      {copy("quality." + key)}
                    </label>
                  ))}
                {draft.requiresRecording && (
                  <AcademyField label={copy("recordingEvidence")}>
                    <textarea
                      className={area}
                      value={review.recordingEvidence}
                      onChange={(event) => setReview({ ...review, recordingEvidence: event.target.value })}
                    />
                  </AcademyField>
                )}
                <Button
                  className="justify-self-start"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    void act(async () => {
                      await academyRequest(endpoint + "/review", "PUT", { revision: draft.revision, review });
                      await refresh();
                    });
                  }}
                >
                  {copy("saveReview")}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await academyRequest(root + "/manage/" + item.id, "POST", { action: "reject" });
                      await refresh();
                    })
                  }
                >
                  Reject review
                </Button>
              </fieldset>
            )}
          <Button
            disabled={
              busy || live || item.reviewState === "NOT_REVIEWED" || item.reviewState === "MANUALLY_REJECTED"
            }
            onClick={() => {
              void act(async () => {
                replace(
                  await academyRequest<Draft>(root + "/lesson/" + draft.id + "/publish", "POST", {
                    revision: draft.revision,
                    versionId: item.id,
                  }),
                );
              });
            }}
          >
            {copy("publishVersion")}
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error.includes(" ") ? error : copy("errors." + error)}
        </p>
      )}
    </details>
  );
}

export function AcademyLessonEditor({
  initial,
  onCatalogChange,
}: {
  initial: Draft;
  onCatalogChange: () => Promise<void>;
}) {
  const { t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [draft, setDraft] = useState(initial);
  const [charts, setCharts] = useState(JSON.stringify(initial.production.charts, null, 2));
  const [wordTimes, setWordTimes] = useState(() =>
    initial.production.scenes.map((scene) => JSON.stringify(scene.words)),
  );
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lessonUrl = root + "/lesson/" + draft.id;
  const update = (data: Partial<Draft>) => {
    setDirty(true);
    setDraft((old) => ({ ...old, ...data }));
  };
  const production = (data: Partial<ProductionDraft>) =>
    update({ production: { ...draft.production, ...data } });
  const setScene = (index: number, data: Partial<ProductionDraft["scenes"][number]>) => {
    production({
      scenes: draft.production.scenes.map((scene, i) => (i === index ? { ...scene, ...data } : scene)),
    });
  };

  const processing = draft.versions.some((v) =>
    ["QUEUED", "UPLOADING", "PROCESSING", "READY"].includes(v.state),
  );
  useEffect(() => {
    if (!processing) return;
    let active = true;
    const timer = setInterval(() => {
      void academyRequest<Draft>(lessonUrl)
        .then((d) => {
          if (active)
            setDraft((current) => ({
              ...current,
              versions: d.versions,
              published: d.published,
              liveVersionId: d.liveVersionId,
              manualRequired: d.manualRequired,
              ...(!dirty && d.published !== current.published ? { revision: d.revision } : {}),
            }));
        })
        .catch(() => setError("requestFailed"));
    }, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [processing, lessonUrl, dirty]);
  async function reload() {
    const fresh = await academyRequest<Draft>(lessonUrl);
    setDraft((current) => ({ ...current, versions: fresh.versions }));
    await onCatalogChange();
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(
        failure instanceof SyntaxError
          ? "invalidInput"
          : failure instanceof Error
            ? failure.message
            : "requestFailed",
      );
    } finally {
      setBusy(false);
    }
  }

  function replace(fresh: Draft) {
    setDraft(fresh);
    setDirty(false);
    void onCatalogChange().catch(() => setError("requestFailed"));
  }

  return (
    <div className="space-y-4">
      <AdminCard className="space-y-3">
        <h2 className="font-semibold">{copy("lessonFile")}</h2>
        <LocalizedFields
          label={copy("lessonTitle")}
          value={draft.title}
          update={(title) => update({ title })}
        />
        {draft.production.pendingQuiz && (
          <p role="alert">
            A public quiz is waiting for its private answer key. Import the key under Bulk module import
            before publishing.
          </p>
        )}
        {draft.sourceContent && (
          <details>
            <summary className="cursor-pointer">{copy("articles")}</summary>
            <div className="max-h-52 overflow-auto whitespace-pre-wrap text-sm" dir="auto">
              {draft.sourceContent.articles.map((article, index) => (
                <div key={index} className="py-2">
                  <b>{article.title}</b>
                  <p>{article.text}</p>
                </div>
              ))}
            </div>
            <Button
              variant="outline"
              disabled={draft.production.scenes.length > 0}
              onClick={() => {
                const scenes = draft.sourceContent!.articles.map(({ title, text }) => ({
                  title,
                  narration: text,
                  visual: "",
                  captions: "",
                  words: [],
                }));
                production({ scenes });
                setWordTimes(scenes.map(() => "[]"));
              }}
            >
              {copy("copyArticles")}
            </Button>
          </details>
        )}
        <AcademyField label={copy("transcript")}>
          <textarea
            className={area}
            dir="auto"
            value={draft.production.transcript}
            onChange={(event) => production({ transcript: event.target.value })}
          />
        </AcademyField>
        <AcademyField label={copy("uploadTranscript")}>
          <input
            type="file"
            accept=".md,.txt"
            className={inputClass}
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) return;
              if (file.size > 80000) {
                setError("uploadTooLarge");
                return;
              }
              production({ transcript: await file.text() });
            }}
          />
        </AcademyField>
        <details className="space-y-3">
          <summary className="cursor-pointer font-medium">{copy("scenes")}</summary>
          <p className="text-sm">{copy("voice")}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {(["speechRate", "pitch", "volume"] as const).map((field) => (
              <AcademyField key={field} label={copy(field)}>
                <input
                  type="number"
                  className={inputClass}
                  step="any"
                  placeholder={copy("source.UNKNOWN")}
                  value={draft.production[field] ?? ""}
                  onChange={(event) =>
                    production({ [field]: event.target.value === "" ? null : Number(event.target.value) })
                  }
                />
              </AcademyField>
            ))}
          </div>
          {draft.production.scenes.map((scene, index) => (
            <details
              key={index}
              className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
            >
              <summary className="cursor-pointer">
                {scene.title || copy("scenes") + " " + (index + 1)}
              </summary>
              <AcademyField label={copy("lessonTitle")}>
                <input
                  className={inputClass}
                  value={scene.title}
                  onChange={(event) => setScene(index, { title: event.target.value })}
                />
              </AcademyField>
              {(["narration", "visual", "captions"] as const).map((field) => (
                <AcademyField key={field} label={copy(field)}>
                  <textarea
                    lang="en"
                    dir="ltr"
                    className={area}
                    value={scene[field]}
                    onChange={(event) => setScene(index, { [field]: event.target.value })}
                  />
                </AcademyField>
              ))}
              <AcademyField label={copy("words")}>
                <textarea
                  dir="ltr"
                  className={area}
                  value={wordTimes[index]}
                  onChange={(event) => {
                    setDirty(true);
                    setWordTimes((old) => old.map((value, i) => (i === index ? event.target.value : value)));
                  }}
                />
              </AcademyField>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">{copy("manualReview")}</legend>
                {(["narration", "visual", "timing"] as const).map((field) => (
                  <label key={field} className="flex items-start gap-2 text-sm">
                    <input
                      className="mt-1"
                      type="checkbox"
                      checked={scene.quality?.[field] ?? false}
                      onChange={(event) =>
                        setScene(index, {
                          quality: {
                            ...(scene.quality ?? { narration: false, visual: false, timing: false }),
                            [field]: event.target.checked,
                          },
                        })
                      }
                    />
                    {copy("sceneQuality." + field)}
                  </label>
                ))}
              </fieldset>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  production({ scenes: draft.production.scenes.filter((_, i) => i !== index) });
                  setWordTimes((old) => old.filter((_, i) => i !== index));
                }}
              >
                {copy("remove")}
              </Button>
            </details>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              production({
                scenes: [
                  ...draft.production.scenes,
                  { title: "", narration: "", visual: "", captions: "", words: [] },
                ],
              });
              setWordTimes((old) => [...old, "[]"]);
            }}
          >
            {copy("addScene")}
          </Button>
          <AcademyField label={copy("chartData")}>
            <textarea
              className={area}
              dir="ltr"
              value={charts}
              onChange={(event) => {
                setDirty(true);
                setCharts(event.target.value);
              }}
            />
          </AcademyField>
        </details>
        <details className="space-y-3">
          <summary className="cursor-pointer font-medium">
            {copy("lessonQuestions")} ({draft.questions.length})
          </summary>
          <QuestionBank
            items={draft.questions.map((q, i) => ({
              ...q,
              explanation: q.explanation ?? blank,
              correctIndex: draft.answerKey[i],
            }))}
            change={(items) =>
              update({
                questions: items.map(({ prompt, options, category, weight, difficulty, explanation }) => ({
                  prompt,
                  options,
                  category,
                  weight,
                  difficulty,
                  explanation,
                })),
                answerKey: items.map((q) => q.correctIndex),
              })
            }
          />
        </details>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {copy("errors." + error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy || !dirty}
            onClick={() => {
              void run(async () => {
                const fresh = await academyRequest<Draft>(lessonUrl, "PUT", {
                  revision: draft.revision,
                  title: draft.title,
                  questions: draft.questions,
                  answerKey: draft.answerKey,
                  production: {
                    ...draft.production,
                    charts: JSON.parse(charts),
                    scenes: draft.production.scenes.map((scene, index) => ({
                      ...scene,
                      words: JSON.parse(wordTimes[index]),
                    })),
                  },
                });
                replace(fresh);
              });
            }}
          >
            {copy("saveDraft")}
          </Button>
          {draft.published && (
            <Button
              variant="outline"
              disabled={busy || dirty}
              onClick={() => {
                void run(async () => {
                  replace(
                    await academyRequest<Draft>(lessonUrl + "/publish", "POST", {
                      revision: draft.revision,
                      versionId: null,
                    }),
                  );
                });
              }}
            >
              {copy("unpublish")}
            </Button>
          )}
        </div>
      </AdminCard>
      <AdminCard className="space-y-3">
        <AcademyUpload id={draft.id} onFinish={reload} />
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{copy("versions")}</h3>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              void run(reload);
            }}
          >
            {copy("refresh")}
          </Button>
        </div>
        {dirty ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">{copy("saveBeforeReview")}</p>
        ) : (
          draft.versions.map((item) => (
            <VersionEditor
              key={item.id + "-" + draft.revision}
              item={item}
              draft={draft}
              refresh={reload}
              replace={replace}
            />
          ))
        )}
      </AdminCard>
    </div>
  );
}
