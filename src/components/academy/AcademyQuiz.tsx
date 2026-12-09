"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import type { Language } from "@/lib/language-preferences";
import type { LearningText, LessonDetail, QuizResult } from "@/lib/academy/types";

export function localText(value: LearningText, language: Language) {
  return value[language] || value[language === "fa" ? "en" : "fa"];
}

export function AcademyQuiz({ lesson, onResult, next, courseCompleted, onNext, review }: {
  lesson: LessonDetail;
  onResult: (result: QuizResult) => void;
  next: boolean;
  courseCompleted: boolean;
  onNext: () => void;
  review: () => void;
}) {
  const { language, t } = useLanguage();
  const fmt = new Intl.NumberFormat(language, { style: "percent" });
  const num = new Intl.NumberFormat(language);
  const format = (copy: string, value: string) => t(`academy.${copy}`).replace("{value}", value);
  const questions = lesson.questions ?? [];
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef<string | null>(null);
  const quizHeading = useRef<HTMLHeadingElement>(null);
  const allAnswered = questions.length > 0 && questions.every((_, index) => answers[index] !== undefined);
  const latestPassed = result?.passed ?? lesson.lastAttemptPassed;
  const latestScore = result?.score ?? lesson.lastScore;
  const attemptCount = Math.max(result?.number ?? 0, lesson.attemptCount);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending || !allAnswered) return;
    setSending(true);
    setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/dashboard/academy/${lesson.id}/quiz`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: requestId.current,
          revision: lesson.revision,
          answers: questions.map((_, index) => answers[index]),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(typeof data.code === "string" ? data.code : "requestFailed");
        return;
      }
      setResult(data);
      setRetrying(false);
      onResult(data);
      quizHeading.current?.focus();
    } catch {
      setError("requestFailed");
    } finally {
      setSending(false);
    }
  }

  function retry() {
    requestId.current = null;
    setAnswers({});
    setResult(null);
    setRetrying(true);
    setError("");
    quizHeading.current?.focus();
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50 sm:p-6" aria-labelledby="academy-quiz">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="academy-quiz" tabIndex={-1} ref={quizHeading} className="text-lg font-semibold">{t("academy.quiz")}</h3>
        {questions.length > 0 && (
          <p className="text-sm text-slate-600 dark:text-slate-400">{format("passingScore", fmt.format(lesson.passPercent / 100))}</p>
        )}
      </div>
      {!lesson.questions ? (
        <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
          <p>{format(lesson.status === "completed" ? "quizPreparing" : "watchRule", fmt.format(lesson.watchPercent / 100))}</p>
          {lesson.status !== "completed" && <p>{format("watched", fmt.format(lesson.watchedPercent / 100))}</p>}
        </div>
      ) : (
        <>
          {latestScore !== null && (
            <div aria-live="polite" className={`mt-4 rounded-lg border p-4 text-sm ${latestPassed
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"}`}>
              <p className="font-semibold">{t(latestPassed ? "academy.passedNotice" : "academy.failedNotice")}</p>
              <p className="mt-1">{format("score", fmt.format(latestScore / 100))} · {format("attempts", num.format(attemptCount))}</p>
              {lesson.status === "completed" && latestPassed === false && <p className="mt-1">{t("academy.passKept")}</p>}
              {courseCompleted && <p className="mt-1">{t("academy.courseComplete")}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {next && (latestPassed || lesson.status === "completed") && <Button className="text-white" type="button" onClick={onNext}>{t("academy.next")}</Button>}
                <Button type="button" variant="outline" onClick={review}>{t("academy.review")}</Button>
                {!retrying && <Button type="button" variant="outline" onClick={retry}>{t("academy.retry")}</Button>}
              </div>
            </div>
          )}
          {(latestScore === null || result || retrying) && <form onSubmit={submit} className="mt-5 space-y-5">
            {questions.map((question, index) => (
              <fieldset key={index} disabled={sending || Boolean(result)} className="min-w-0">
                <legend className="mb-2 break-words text-sm font-semibold" dir="auto">{num.format(index + 1)}. {localText(question.prompt, language)}</legend>
                <div className="grid gap-2">
                  {question.options.map((option, optionIndex) => (
                    <label key={optionIndex} className="flex items-start gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 dark:border-slate-800 dark:has-[:checked]:bg-blue-950/40">
                      <input
                        type="radio" name={`question-${index}`} value={optionIndex}
                        checked={answers[index] === optionIndex}
                        className="mt-0.5 accent-blue-600"
                        onChange={() => {
                          requestId.current = null;
                          setAnswers((previous) => ({ ...previous, [index]: optionIndex }));
                        }}
                      />
                      <span className="min-w-0 break-words" dir="auto">{localText(option, language)}</span>
                    </label>
                  ))}
                </div>
                {result?.feedback[index] && (
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                    <strong>{t(result.feedback[index].correct ? "academy.correct" : "academy.incorrect")}</strong>
                    {" "}{localText(result.feedback[index].explanation, language)}
                  </p>
                )}
              </fieldset>
            ))}
            {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{t(`academy.errors.${error}`)}</p>}
            {!result && <Button className="text-white" type="submit" disabled={!allAnswered || sending}>{t(sending ? "academy.sending" : "academy.submit")}</Button>}
          </form>}
        </>
      )}
    </section>
  );
}
