import type { Axis, Scores } from "@/lib/dna";
import { recommend } from "./plans";
import { suggest } from "@/lib/dna-recommendation";
import { context, score } from "./engine";
import type { Bank, Answers, Sample, Rules } from "./model";
const priority: Axis[] = ["R", "T", "K", "D", "E"];
export function insights(
  scores: Scores,
  r: Rules,
  never: boolean,
  signals: string[],
) {
  const complete = priority.filter(
    (k) => scores[k].count === scores[k].size && scores[k].value !== null,
  );
  const raw = (k: Axis) => scores[k].value!;
  const sorted = [...complete].sort((a, b) => raw(a) - raw(b));
  const strengths = complete
    .filter((k) => raw(k) >= r.strength)
    .sort((a, b) => raw(b) - raw(a))
    .slice(0, 2);
  const needs = sorted.filter((k) => raw(k) < r.weak).slice(0, 2);
  const low = (k: Axis) => complete.includes(k) && raw(k) < r.weak;
  const organized = (["T", "D", "E"] as Axis[]).every(
    (k) => complete.includes(k) && raw(k) >= r.strength,
  );
  const title = never
    ? "new"
    : complete.length < 5
      ? "exploring"
      : organized
        ? "organized"
        : low("D")
          ? "discipline"
          : "exploring";
  return {
    title,
    needs,
    strengths,
    discipline: low("D"),
    signals: low("E") ? signals : [],
    practice: never ? ("new" as const) : sorted[0],
  };
}
export function reportFor(
  form: Bank,
  sample: Sample,
  answers: Answers,
  revision?: number,
) {
  const result = score(form, sample, answers),
    ctx = context(form, sample, answers);
  const signals = sample.flatMap(({ id }) => {
    const q = form.items.find((q) => q.id === id)!;
    const v = q.points?.[q.options.findIndex((o) => o.id === answers[id])];
    return q.slot[0] === "E" && q.tag && v != null && v <= 40 ? [q.tag] : [];
  });
  const errors = sample.flatMap(({ id }) => {
    const q = form.items.find((x) => x.id === id)!;
    return q.lesson && q.slot[0] === "T" && q.correct !== answers[id]
      ? [q]
      : [];
  });
  return {
    ...result,
    lessons: errors.map((x) => x.lesson!),
    skill: errors[0]?.slot,
    // Existing attempts retain the original goal-only policy and option set.
    recommendation: sample.some(
      (q) =>
        q.order.includes("optimize") &&
        form.items.find((i) => i.id === q.id)?.slot === "P2",
    )
      ? suggest(
          { ...ctx, scores: result.scores },
          form.rules.recommendation,
          revision,
        )
      : recommend(ctx.P2, result.scores),
    ...insights(result.scores, form.rules, ctx.P1 === "never", signals),
  };
}
export type Report = ReturnType<typeof reportFor>;
