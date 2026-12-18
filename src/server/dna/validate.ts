import { z } from "zod";
import { policySchema } from "@/lib/dna-recommendation";
import { slots, type Bank } from "./model";
const text = z.string().trim().min(1).max(800);
const pair = z.strictObject({ en: text, fa: text });
const price = z.number().positive().max(1e8);
const weight = z.number().int().min(0).max(100);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/);
const chart = z
  .strictObject({
    bars: z
      .array(
        z
          .strictObject({
            o: price,
            h: price,
            l: price,
            c: price,
            label: z
              .string()
              .regex(/^[A-Z]?$/)
              .optional(),
            mark: z.enum(["H", "L"]).optional(),
          })
          .refine(
            (b) => b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c),
          ),
      )
      .min(3)
      .max(80),
    lines: z
      .array(
        z.strictObject({ value: price, label: z.string().regex(/^[A-Z]?$/) }),
      )
      .max(5),
  })
  .refine(
    (c) =>
      Math.max(...c.bars.map((b) => b.h)) > Math.min(...c.bars.map((b) => b.l)),
  );
export const context = [
  ["never", "under6m", "sixTo12m", "over1y"],
  ["basics", "full", "coaching", "free"],
  ["zero", "few", "some", "many"],
];
export const schema = z
  .strictObject({
    rules: z
      .strictObject({
        recommendation: policySchema.optional(),
        weights: z.strictObject({
          K: weight,
          T: weight,
          R: weight,
          E: weight,
          D: weight,
        }),
        strength: weight,
        weak: weight,
        levels: z.array(weight).length(4),
      })
      .refine(
        (r) =>
          r.weak <= r.strength &&
          r.levels.every((v, i) => v > (r.levels[i - 1] ?? 0)) &&
          Object.values(r.weights).reduce((a, b) => a + b, 0) === 100 &&
          r.weights.K + r.weights.T + r.weights.R > 0,
      ),
    items: z
      .array(
        z
          .strictObject({
            id,
            slot: z.enum(slots),
            difficulty: text,
            active: z.boolean(),
            prompt: pair,
            options: z
              .array(z.strictObject({ id, text: pair }))
              .min(4)
              .max(5),
            chart: chart.optional(),
            correct: id.optional(),
            reason: pair.optional(),
            points: z.array(weight.nullable()).length(5).optional(),
            tag: z.enum(["revenge", "fomo", "checklist", "journal"]).optional(),
            lesson: z
              .string()
              .regex(/^\d+\.\d+$/)
              .optional(),
          })
          .refine((q) => {
            const k = q.slot[0],
              ids = q.options.map((o) => o.id);
            if (
              new Set(ids).size !== ids.length ||
              !q.id.startsWith(k) ||
              ["en", "fa"].some(
                (l) =>
                  new Set(q.options.map((o) => o.text[l as "en" | "fa"]))
                    .size !== ids.length,
              )
            )
              return false;
            if (k === "P")
              return (
                ids.join() === context[+q.slot[1] - 1].join() &&
                !q.correct &&
                !q.points
              );
            if ("ED".includes(k))
              return (
                ids.length === 5 &&
                !!q.points &&
                q.points[4] === null &&
                q.points.slice(0, 4).every((n) => n !== null) &&
                !q.correct &&
                q.tag ===
                  (
                    {
                      E1: "revenge",
                      E2: "fomo",
                      D1: "checklist",
                      D2: "journal",
                    } as Record<string, string>
                  )[q.slot]
              );
            return (
              ids.length === 5 &&
              ids[4] === "unknown" &&
              !!q.correct &&
              ids.slice(0, 4).includes(q.correct) &&
              !!q.reason &&
              !q.points &&
              (k !== "T" ||
                (!!q.lesson &&
                  !!q.chart &&
                  (q.chart.bars.some((b) => !!b.mark) ||
                    ["A", "B", "C"].every((label) =>
                      q.chart!.bars.some((b) => b.label === label),
                    ))))
            );
          }),
      )
      .min(1)
      .max(250),
  })
  .refine((b) => new Set(b.items.map((q) => q.id)).size === b.items.length);
export function coverage(b: Bank) {
  return Object.fromEntries(
    slots.map((s) => [
      s,
      b.items.filter((q) => q.active && q.slot === s).length,
    ]),
  );
}
export function valid(input: unknown): Bank {
  const b = schema.parse(input);
  if (Object.values(coverage(b)).includes(0)) throw Error("coverage");
  return b;
}
export function diff(a: Bank | undefined, b: Bank) {
  const old = new Map(a?.items.map((q) => [q.id, q]));
  return {
    added: b.items.filter((q) => !old.has(q.id)).map((q) => q.id),
    changed: b.items
      .filter(
        (q) =>
          old.has(q.id) && JSON.stringify(q) !== JSON.stringify(old.get(q.id)),
      )
      .map((q) => q.id),
    missing: [...old.keys()].filter((id) => !b.items.some((q) => q.id === id)),
    rules: JSON.stringify(a?.rules) !== JSON.stringify(b.rules),
  };
}
