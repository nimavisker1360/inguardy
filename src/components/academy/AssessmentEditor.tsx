"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { inputClass, AdminCard } from "@/components/admin/AdminUI";
import { keys, publicQuiz } from "@/lib/academy/package";
import { type LessonQuestion } from "@/lib/academy/content";
import { placementSchema, finalSchema } from "@/lib/academy/production";
import type { Catalog } from "./LearningManagement";

const blank = { en: "", fa: "" };
export function QuestionBank({
  items,
  change,
}: {
  items: LessonQuestion[];
  change: (items: LessonQuestion[]) => void;
}) {
  const [lang, language] = useState<"en" | "fa">("en");
  const [error, fail] = useState("");
  const [preview, show] = useState(false);
  function patch(i: number, data: Partial<LessonQuestion>) {
    change(items.map((q, n) => (i === n ? { ...q, ...data } : q)));
  }
  async function importFile(file: File, secret: boolean) {
    try {
      if (file.size > 1024 * 1024) throw Error();
      const doc = JSON.parse(await file.text());
      if (secret) {
        const answers = keys.parse(doc.answerKey ?? doc);
        if (answers.length !== items.length) throw Error();
        change(items.map((q, i) => ({ ...q, correctIndex: answers[i] })));
      } else
        change(
          publicQuiz
            .parse(doc.questions ?? doc)
            .map((q) => ({ ...q, explanation: q.explanation ?? blank, correctIndex: -1 })),
        );
      fail("");
    } catch {
      fail("Check the JSON format and question count. Keys use zero-based choices.");
    }
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        {[false, true].map((secret) => (
          <label className="grid gap-1 text-sm" key={String(secret)}>
            {secret ? "Private answer key JSON" : "Public quiz JSON"}
            <input
              className={inputClass}
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f, secret);
                e.target.value = "";
              }}
            />
          </label>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <b>{items.length} questions</b>
        <select
          aria-label="Translation"
          className={inputClass + " max-w-36"}
          value={lang}
          onChange={(e) => language(e.target.value as typeof lang)}
        >
          <option value="en">English</option>
          <option value="fa">فارسی</option>
        </select>
        <Button type="button" variant="outline" onClick={() => show(!preview)}>
          {preview ? "Edit questions" : "Preview quiz"}
        </Button>
      </div>
      {items.map((q, i) =>
        preview ? (
          <fieldset key={i}>
            <legend>
              {i + 1}. {q.prompt[lang]}
            </legend>
            {q.options.map((o, k) => (
              <label key={k} className="block">
                <input name={"preview" + i} type="radio" /> {o[lang]}
              </label>
            ))}
          </fieldset>
        ) : (
          <details key={i} className="rounded-xl border p-3 dark:border-slate-700" open={true}>
            <summary className="cursor-pointer">
              {i + 1}. {q.prompt[lang] || "Question"} {q.correctIndex < 0 && " · Answer required"}
            </summary>
            <div className="mt-3 grid gap-3 text-sm">
              <label>
                Question
                <input
                  dir="auto"
                  className={inputClass}
                  value={q.prompt[lang]}
                  onChange={(e) => patch(i, { prompt: { ...q.prompt, [lang]: e.target.value } })}
                />
              </label>
              <p>Mark the correct choice</p>
              {q.options.map((o, k) => (
                <div key={k} className="flex items-center gap-2">
                  <input
                    aria-label={"Correct choice " + (k + 1)}
                    name={"correct" + i}
                    type="radio"
                    checked={q.correctIndex === k}
                    onChange={() => patch(i, { correctIndex: k })}
                  />
                  <input
                    dir="auto"
                    className={inputClass}
                    aria-label={"Option " + (k + 1)}
                    value={o[lang]}
                    onChange={(e) =>
                      patch(i, {
                        options: q.options.map((v, n) => (n === k ? { ...o, [lang]: e.target.value } : v)),
                      })
                    }
                  />
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={q.options.length >= 8}
                  onClick={() => patch(i, { options: [...q.options, blank] })}
                >
                  Add choice
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={q.options.length <= 2}
                  onClick={() =>
                    patch(i, {
                      options: q.options.slice(0, -1),
                      correctIndex: q.correctIndex === q.options.length - 1 ? -1 : q.correctIndex,
                    })
                  }
                >
                  Remove last choice
                </Button>
              </div>
              <label>
                Explanation
                <input
                  dir="auto"
                  className={inputClass}
                  value={q.explanation[lang]}
                  onChange={(e) => patch(i, { explanation: { ...q.explanation, [lang]: e.target.value } })}
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                {(["category", "difficulty", "weight"] as const).map((k) => (
                  <label className="capitalize" key={k}>
                    {k}
                    <input
                      className={inputClass}
                      type={k === "weight" ? "number" : "text"}
                      min="1"
                      max="100"
                      value={q[k] ?? (k === "weight" ? 1 : "")}
                      onChange={(e) => patch(i, { [k]: k === "weight" ? +e.target.value : e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!i}
                  onClick={() => {
                    const list = [...items];
                    list.splice(i - 1, 0, ...list.splice(i, 1));
                    change(list);
                  }}
                >
                  Move up
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => change(items.filter((_, n) => i !== n))}
                >
                  Remove
                </Button>
              </div>
            </div>
          </details>
        ),
      )}
      <Button
        type="button"
        variant="outline"
        disabled={items.length >= 40}
        onClick={() =>
          change([
            ...items,
            { prompt: blank, options: [blank, blank, blank, blank], correctIndex: -1, explanation: blank },
          ])
        }
      >
        Add question
      </Button>
    </div>
  );
}
export function AssessmentEditor({
  course,
  placement,
  moduleNumber,
  save,
}: {
  course: Catalog;
  placement: boolean;
  moduleNumber?: number;
  save: (item: object, route?: string) => Promise<boolean>;
}) {
  const test = placementSchema.safeParse(course.placement).data;
  const exam = finalSchema.safeParse(
    moduleNumber ? course.modules.find((m) => m.number === moduleNumber)?.exam : course.finalExam,
  ).data;
  const [items, change] = useState((placement ? test : exam)?.questions ?? []);
  const [ranges, set] = useState(test?.ranges ?? []);
  const [error, fail] = useState("");
  const [enabled, toggle] = useState(Boolean(placement ? test : exam));
  return (
    <AdminCard>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const value = (k: string) => Number(form.get(k));
          const result = placement
            ? placementSchema.safeParse({
                questions: items,
                ranges,
                count: value("count") || items.length,
                seconds: value("seconds"),
                retakes: value("retakes"),
              })
            : finalSchema.safeParse({
                questions: items,
                passPercent: value("pass"),
                retry: value("limit") !== 1,
                limit: value("limit"),
              });
          if (enabled && !result.success) {
            fail("Check the questions, correct answers and score ranges.");
            return;
          }
          fail("");
          const content = enabled ? result.data : null;
          if (moduleNumber)
            await save({
              kind: "exam",
              number: moduleNumber,
              courseId: course.id,
              revision: course.revision,
              exam: content,
            });
          else
            await save(
              {
                revision: course.revision,
                policy: course.policy,
                placement: placement ? content : course.placement,
                finalExam: placement ? course.finalExam : content,
              },
              "course/" + course.id,
            );
        }}
      >
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} />
          {placement ? "Placement test" : moduleNumber ? "Module examination" : "Final course examination"}
        </label>
        {enabled && (
          <>
            <QuestionBank items={items} change={change} />
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              {(placement
                ? [
                    ["count", "Questions (blank for all)", test?.count],
                    ["seconds", "Time in seconds (0 for untimed)", test?.seconds ?? 0],
                    ["retakes", "Timed restarts", test?.retakes ?? 0],
                  ]
                : [
                    ["pass", "Passing score (%)", exam?.passPercent ?? 80],
                    [
                      "limit",
                      "Attempt limit (0 for unlimited)",
                      exam?.limit ?? (exam?.retry === false ? 1 : 0),
                    ],
                  ]
              ).map(([k, label, v]) => (
                <label key={k}>
                  {label}
                  <input type="number" min="0" name={String(k)} className={inputClass} defaultValue={v} />
                </label>
              ))}
            </div>
            {placement && (
              <>
                <p className="text-sm">
                  Cover every score from 0 to 100 once. Choose the first lesson in this course for each level.
                </p>
                {ranges.map((r, i) => (
                  <div className="grid gap-2 sm:grid-cols-[1fr_5rem_5rem_2fr_auto]" key={i}>
                    {(["level", "min", "max", "lessonId"] as const).map((k) => {
                      const update = (v: string) =>
                        set(
                          ranges.map((x, n) =>
                            i === n ? { ...x, [k]: k === "min" || k === "max" ? Number(v) : v } : x,
                          ),
                        );
                      return k === "lessonId" ? (
                        <select
                          key={k}
                          aria-label="Starting lesson"
                          className={inputClass}
                          value={r.lessonId}
                          onChange={(e) => update(e.target.value)}
                        >
                          {course.lessons.map((l) => (
                            <option key={l.id} value={l.sourceId ?? ""}>
                              Module {l.moduleNumber} · {l.sourceId} {l.titleEn}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          key={k}
                          className={inputClass}
                          aria-label={k}
                          type={k === "level" ? "text" : "number"}
                          required
                          value={r[k] ?? ""}
                          onChange={(e) => update(e.target.value)}
                        />
                      );
                    })}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => set(ranges.filter((_, n) => i !== n))}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  disabled={!course.lessons.length}
                  onClick={() =>
                    set([
                      ...ranges,
                      {
                        level:
                          ["Beginner", "Elementary", "Intermediate", "Advanced", "Professional"][
                            ranges.length
                          ] ?? "",
                        min: 0,
                        max: 100,
                        lessonId: course.lessons[0].sourceId!,
                      },
                    ])
                  }
                >
                  Add level
                </Button>
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div>
          <Button>Save assessment</Button>
        </div>
      </form>
    </AdminCard>
  );
}
