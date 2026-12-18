import { randomInt } from "node:crypto";
import { axes, type Axis, type Scores } from "@/lib/dna";
import {
  slots,
  type Bank,
  type Sample,
  type Rules,
  type Answers,
  type Values,
} from "./model";
export function draw(
  form: Bank,
  history: Sample[],
  groups = slots,
  random = (n: number) => randomInt(n),
): Sample {
  const recent = new Set(
    history
      .slice(0, 2)
      .flat()
      .map((x) => x.id),
  );
  const counts = new Map<string, number>();
  for (const { id } of history.flat())
    counts.set(id, (counts.get(id) ?? 0) + 1);
  return groups.map((slot) => {
    const pool = form.items.filter((q) => q.slot === slot && q.active);
    if (!pool.length) throw Error("coverage");
    const cost = (id: string) =>
      Number(recent.has(id)) * (history.length + 1) + (counts.get(id) ?? 0);
    const min = Math.min(...pool.map((q) => cost(q.id)));
    const best = pool.filter((q) => cost(q.id) === min);
    const q = best[random(best.length)],
      order = q.options.map((o) => o.id);
    if (q.correct)
      for (let i = 3; i > 0; i--) {
        const j = random(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
    return { id: q.id, order };
  });
}
export function context(form: Bank, sample: Sample, answers: Answers) {
  return Object.fromEntries(
    sample.map(({ id }) => [
      form.items.find((q) => q.id === id)!.slot,
      answers[id],
    ]),
  );
}
// Only adapt once, before any technical item is shown. Selection and option IDs never change.
export function adapt(form: Bank, sample: Sample, answers: Answers) {
  const { P1 } = context(form, sample, answers);
  if (!["over1y", "sixTo12m"].includes(P1)) return sample;
  const technical = sample.filter((q) => q.id.startsWith("T"));
  if (technical.length !== 4) return sample;
  return sample.map((q) =>
    q.id.startsWith("T") ? technical[(technical.indexOf(q) + 2) % 4] : q,
  );
}
export function level(total: number, r: Rules) {
  return ["Beginner", "Developing", "Intermediate", "Advanced", "Expert"][
    r.levels.filter((v) => total >= v).length
  ];
}
export function weighted(v: Values, r: Rules) {
  return axes.reduce((sum, k) => sum + v[k] * r.weights[k], 0) / 100;
}
export function score(form: Bank, sample: Sample, answers: Answers) {
  const { rules } = form;
  const evidence = sample.map(({ id, order }) => {
    const q = form.items.find((x) => x.id === id)!,
      choice = answers[id];
    if (!order.includes(choice)) throw Error("answer");
    const value = q.points
      ? q.points[q.options.findIndex((o) => o.id === choice)]
      : q.correct
        ? Number(choice === q.correct) * 100
        : null;
    return { q, value };
  });
  const scores = {} as Scores;
  for (const k of axes) {
    const all = evidence.filter((x) => x.q.slot[0] === k);
    const values = all.flatMap((x) => (x.value === null ? [] : [x.value]));
    scores[k] = {
      size: all.length,
      count: values.length,
      value: values.length
        ? values.reduce((a, b) => a + b, 0) / values.length
        : null,
    };
  }
  const w = rules.weights,
    knowledge =
      (scores.K.value! * w.K + scores.T.value! * w.T + scores.R.value! * w.R) /
      (w.K + w.T + w.R);
  const total = axes.every(
    (k) => scores[k].count === scores[k].size && scores[k].count > 0,
  )
    ? weighted(
        Object.fromEntries(axes.map((k) => [k, scores[k].value])) as Record<
          Axis,
          number
        >,
        rules,
      )
    : null;
  return {
    scores,
    total,
    knowledge,
    level: total === null ? null : level(total, rules),
  };
}
