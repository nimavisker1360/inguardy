import type { Axis, Question, TextPair } from "@/lib/dna";
import { additionalGoals, type Policy } from "@/lib/dna-recommendation";
export const bank = "initial-v1";
export { slots } from "@/lib/assessment-format";
export const defaults = {
  weights: { K: 15, T: 30, R: 20, E: 20, D: 15 },
  strength: 75,
  weak: 60,
  levels: [40, 60, 75, 90],
};
export type Rules = typeof defaults & { recommendation?: Policy };
export type Item = Question & {
  active: boolean;
  difficulty: string;
  correct?: string;
  reason?: TextPair;
  tag?: string;
  lesson?: string;
  points?: Array<number | null>;
};
export type Bank = { rules: Rules; items: Item[] };
// The stored sample fixes the available options, including on resume.
export function withGoals(form: Bank): Bank {
  return {
    ...form,
    items: form.items.map((q) =>
      q.slot === "P2"
        ? { ...q, options: [...q.options, ...additionalGoals] }
        : q,
    ),
  };
}
export type Sample = { id: string; order: string[] }[];
export type Answers = Record<string, string>;
export type Values = Record<Axis, number>;
export function enabled() {
  return process.env.ASSESSMENT_ENABLED === "true";
}
export function json<T>(v: T) {
  return JSON.parse(
    JSON.stringify(v),
  ) as import("@prisma/client").Prisma.InputJsonValue;
}
export function present(item: Item, order: string[]): Question {
  const { id, slot, prompt, chart } = item;
  return {
    id,
    slot,
    prompt,
    chart,
    options: order.map((key) => {
      const { id, text } = item.options.find((x) => x.id === key)!;
      return { id, text };
    }),
  };
}
