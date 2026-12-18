"use client";
import { useState } from "react";
import { BookOpen, Compass } from "lucide-react";
import { academyUrl } from "@/lib/academy/overview";
import { Button } from "@/components/ui/button";
import { translateFor, useLanguage } from "@/lib/language-context";
import type {
  Locale,
  PlacementView,
  ResponsePair,
} from "@/lib/academy/placement";
import { academyRequest } from "./managed-client";

type Attempt = NonNullable<PlacementView["ongoing"]>;
const endpoint = "/api/dashboard/academy/managed/placement";
export function placementText(language: Locale) {
  return (key: string) => {
    const text = translateFor(language, "placement." + key);
    return text === "placement." + key ? key : text;
  };
}
export function LanguageChoice({
  value,
  set,
}: {
  value: Locale;
  set: (lang: Locale) => void;
}) {
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      {placementText(value)("interface")}
      <select
        className="rounded-lg border bg-transparent px-2 py-1 dark:bg-slate-900"
        value={value}
        onChange={(e) => set(e.target.value as Locale)}
      >
        <option value="en">English</option>
        <option value="fa">فارسی</option>
      </select>
    </label>
  );
}
export function QuestionPlayer({
  attempt,
  language,
  busy,
  save,
  submit,
}: {
  attempt: Attempt;
  language: Locale;
  busy: boolean;
  save: (cursor: number, response?: ResponsePair) => void;
  submit?: () => void;
}) {
  const t = placementText(language);
  const [confirm, setConfirm] = useState(false);
  const { cursor, questions, responses } = attempt;
  const q = questions[cursor],
    answer = responses.find((a) => a.questionId === q.id);
  return (
    <fieldset disabled={busy} className="mx-auto grid min-w-0 max-w-2xl gap-4">
      <div className="flex justify-between text-sm tabular-nums">
        <span>
          {t("questions")} · {cursor + 1} / {questions.length}
        </span>
        <span aria-live="polite">
          {busy ? "…" : responses.length + " " + t("saved")}
        </span>
      </div>
      <progress
        className="h-2 w-full accent-indigo-500"
        max={questions.length}
        value={responses.length}
        aria-label={t("saved")}
      />
      {confirm ? (
        <>
          <p className="font-medium">{t("confirm")}</p>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => setConfirm(false)}>
              {t("previous")}
            </Button>
            <Button onClick={submit}>{t("submit")}</Button>
          </div>
        </>
      ) : (
        <>
          <h3 dir="auto" className="text-lg font-semibold">
            {q.prompt}
          </h3>
          {q.options.map((o) => (
            <label
              key={q.id + ":" + o.id}
              className={
                "flex cursor-pointer items-center gap-3 rounded-xl border p-4 " +
                (answer?.optionId === o.id
                  ? "border-indigo-500 bg-indigo-500/10"
                  : "hover:border-indigo-300")
              }
            >
              <input
                type="radio"
                name={q.id}
                checked={answer?.optionId === o.id}
                onChange={() =>
                  save(cursor, { questionId: q.id, optionId: o.id })
                }
              />
              <span dir="auto">{o.text}</span>
            </label>
          ))}
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              disabled={!cursor}
              variant="outline"
              onClick={() => save(cursor - 1)}
            >
              {t("previous")}
            </Button>
            {cursor < questions.length - 1 ? (
              <Button onClick={() => save(cursor + 1)}>{t("next")}</Button>
            ) : (
              submit && (
                <Button
                  disabled={responses.length !== questions.length}
                  onClick={() => setConfirm(true)}
                >
                  {t("review")}
                </Button>
              )
            )}
          </div>
          {cursor === questions.length - 1 &&
            responses.length < questions.length && <p>{t("answerAll")}</p>}
          <div className="flex flex-wrap gap-1">
            {questions.map((item, i) => (
              <button
                type="button"
                key={item.id}
                aria-current={i === cursor ? "step" : undefined}
                className={
                  "size-9 rounded-md border text-xs aria-current:ring-2 " +
                  (responses.some((r) => r.questionId === item.id)
                    ? "bg-emerald-500/20"
                    : "")
                }
                onClick={() => save(i)}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </>
      )}
    </fieldset>
  );
}
export function PlacementEntry({
  initial,
  filter,
  focusTest,
  profileOnly = false,
  onEntry,
}: {
  initial: PlacementView;
  onEntry: (view: PlacementView) => void;
  filter?: string;
  focusTest?: boolean;
  profileOnly?: boolean;
}) {
  const { language } = useLanguage();
  const fa = language === "fa";
  const t = placementText(language);
  const [state, set] = useState(initial);
  const [busy, wait] = useState(false);
  const [playing, play] = useState(Boolean(focusTest && initial.ongoing));
  const [error, fail] = useState("");
  async function run(action: string, data = {}) {
    wait(true);
    fail("");
    try {
      const v = await academyRequest<PlacementView>(
        profileOnly ? "/api/dashboard/academy/managed/assessment" : endpoint,
        "POST",
        { locale: profileOnly ? "en" : language, action, ...data },
      );
      if (v.continueId) {
        window.location.assign(
          academyUrl(filter ? v.continueId : null, language, "open"),
        );
        return;
      }
      set(v);
      if (v.result || action === "begin") onEntry(v);
      play(!!v.ongoing);
    } catch (e) {
      fail(e instanceof Error ? e.message : "requestFailed");
    } finally {
      wait(false);
    }
  }
  const a = state?.ongoing,
    r = state?.result;

  return (
    <section
      id="placement"
      className="scroll-mt-20 space-y-3"
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {r
            ? t("level")
            : playing
              ? t("discover")
              : fa
                ? "از کجا شروع می‌کنید؟"
                : "Where would you like to begin?"}
        </h2>
      </header>
      {error && (
        <p role="alert">
          {t(error)}{" "}
          <Button variant="outline" onClick={() => window.location.reload()}>
            {t("reload")}
          </Button>
        </p>
      )}
      {state && (
        <fieldset
          disabled={busy}
          className={
            "grid min-w-0 gap-4 " +
            (playing || r
              ? "rounded-2xl border bg-white p-5 dark:bg-slate-900"
              : "")
          }
        >
          {playing && a ? (
            <QuestionPlayer
              language={language}
              attempt={a}
              busy={busy}
              save={(cursor, response) =>
                run("save", {
                  id: a.id,
                  sequence: a.sequence,
                  cursor,
                  response,
                })
              }
              submit={() => run("submit", { id: a.id, sequence: a.sequence })}
            />
          ) : r ? (
            <>
              <p className="text-xl font-semibold">
                {r.level} · {t("score")} {r.raw} / {r.total}
              </p>
              <p>{t("scope")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {[true, false].map((strong) => {
                  const scores = r.categories.map((c) => c.correct / c.total);
                  const best = Math.max(...scores),
                    lowest = Math.min(...scores);
                  const matched = r.categories.filter((c) =>
                    strong
                      ? c.correct > 0 && c.correct / c.total === best
                      : c.correct < c.total &&
                        c.correct / c.total === lowest &&
                        lowest !== best,
                  );
                  return (
                    <div className="rounded-xl border p-4" key={String(strong)}>
                      <h3 className="font-bold">
                        {strong
                          ? fa
                            ? "نقاط قوت"
                            : "Strengths"
                          : fa
                            ? "زمینه‌های بهبود"
                            : "Areas to improve"}
                      </h3>
                      <p className="mt-2 text-sm">
                        {matched.length
                          ? matched
                              .map(
                                (c) =>
                                  t(c.name) +
                                  " (" +
                                  c.correct +
                                  "/" +
                                  c.total +
                                  ")",
                              )
                              .join(" · ")
                          : best === lowest && best !== 1
                            ? fa
                              ? "امتیاز دسته‌ها برابر است"
                              : "Scores are equal across categories"
                            : fa
                              ? "موردی شناسایی نشد"
                              : "None identified"}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-3">
                {r.categories.map((c) => (
                  <span
                    className="rounded-xl bg-indigo-500/10 p-3"
                    key={c.name}
                  >
                    {t(c.name)} · {c.correct}/{c.total}
                  </span>
                ))}
              </div>
              {r.unmet.map((c) => (
                <p
                  className="rounded-lg border border-amber-500 p-3"
                  key={c.category}
                >
                  {t("minimumReason")} {t(c.category)} ({c.min}/
                  {r.categories.find((x) => x.name === c.category)?.total}).
                </p>
              ))}
              {state.starts?.map((d, i) => (
                <div
                  key={i}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {t(i ? "earlier" : "recommended")} ·{" "}
                    <bdi>
                      {d.courseSlug} / {d.lessonId}
                    </bdi>
                  </span>
                  {d.status === "ready" && profileOnly ? (
                    <a
                      href="/dashboard/academy"
                      className="font-semibold text-blue-600"
                    >
                      {fa ? "مسیر آموزشی" : "Learning path"}
                    </a>
                  ) : d.status === "ready" ? (
                    <Button
                      variant={i ? "outline" : "default"}
                      onClick={() =>
                        run("choose", { id: state.attemptId, lesson: d.id })
                      }
                    >
                      {t("open")}
                    </Button>
                  ) : (
                    <span>
                      {t(d.status)}{" "}
                      {d.status === "restricted" && (
                        <a
                          href="/premium"
                          className="font-semibold text-blue-600"
                        >
                          {fa ? "ارتقای پلن" : "Upgrade plan"}
                        </a>
                      )}
                    </span>
                  )}
                </div>
              ))}
              {state.canRetake && (
                <Button
                  variant="outline"
                  onClick={() => {
                    if (window.confirm(t("beforeRetake"))) void run("begin");
                  }}
                >
                  {t("retake")}
                </Button>
              )}
            </>
          ) : (
            <div
              className={
                profileOnly ? "grid gap-3" : "grid gap-3 md:grid-cols-2"
              }
            >
              {!profileOnly && (
                <article className="flex flex-col items-start gap-3 rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-5 dark:border-blue-900 dark:from-blue-950 dark:to-slate-900">
                  <h3 className="flex items-center gap-3 font-bold">
                    <BookOpen className="size-6 shrink-0 text-blue-500" />
                    {fa ? "شروع از ابتدا" : "Start from the Beginning"}
                  </h3>
                  <p className="grow text-sm leading-6 text-slate-600 dark:text-slate-300">
                    {fa
                      ? "پایه‌ای قوی بسازید و درس‌ها را گام‌به‌گام دنبال کنید."
                      : "Build a strong foundation and progress through every lesson step by step."}
                  </p>
                  {state.direct?.status === "ready" ? (
                    <Button className="h-11" onClick={() => run("direct")}>
                      {fa ? "شروع یادگیری" : "Start Learning"}
                    </Button>
                  ) : (
                    <p className="text-sm">
                      {t(state.direct?.status ?? "placementUnavailable")}
                    </p>
                  )}
                </article>
              )}
              <article
                id="placement-test"
                className={
                  "flex scroll-mt-20 flex-col items-start gap-3 rounded-2xl border bg-white p-5 dark:bg-slate-900 " +
                  (focusTest
                    ? "ring-2 ring-blue-500"
                    : "border-slate-200 dark:border-slate-800")
                }
              >
                <h3 className="flex items-center gap-3 font-bold">
                  <Compass className="size-6 shrink-0 text-indigo-500" />
                  {fa ? "سطح معامله‌گری من" : "Discover My Trading Level"}
                </h3>
                <p className="grow text-sm leading-6 text-slate-600 dark:text-slate-300">
                  {fa
                    ? "با یک آزمون کوتاه، مسیر متناسب با دانش خود را پیدا کنید."
                    : "Take a short assessment and get a learning path recommended for your current knowledge."}
                </p>
                {a || state.canTest ? (
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <Button
                      className="h-11"
                      variant="outline"
                      onClick={() => (a ? play(true) : run("begin"))}
                    >
                      {a
                        ? t("resume")
                        : fa
                          ? "آزمون تعیین سطح"
                          : "Take Placement Test"}
                    </Button>
                    {a?.questions.length ?? state.questionCount}{" "}
                    {t("questions")}
                  </div>
                ) : (
                  <span className="rounded-full bg-slate-100 px-3 py-2 text-sm font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {fa
                      ? "آزمون تعیین سطح هنوز در دسترس نیست"
                      : "Placement test not yet available"}
                  </span>
                )}
              </article>
            </div>
          )}
        </fieldset>
      )}
    </section>
  );
}
