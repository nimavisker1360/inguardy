import { z } from "zod";

export const locales = z.enum(["en", "fa"]);
export type Locale = z.infer<typeof locales>;
export const scope = ["foundations-of-trading", "inguardy-technical-analysis"] as const;
export const identifier = z.string().regex(/^[\w.-]{1,100}$/);
const label = z.string().trim().min(1).max(100);
const count = z.number().int().min(0).max(200);
export const identity = {
  bankId: identifier,
  version: z.number().int().positive().max(1000000),
  locale: locales,
};
export const item = z.strictObject({
  id: identifier,
  category: label,
  prompt: z.string().trim().min(1).max(2000),
  options: z.array(z.strictObject({ id: identifier, text: z.string().trim().min(1).max(800) })).length(4),
});
export const question = item
  .extend({
    locale: locales,
    active: z.boolean(),
    selected: z.boolean(),
    correctOptionId: identifier,
    explanation: z.string().trim().max(4000),
  })
  .superRefine((q, ctx) => {
    for (const key of ["id", "text"] as const) {
      const values = q.options.map((o) =>
        key === "id" ? o.id : o.text.normalize("NFKC").replace(/\s+/g, " ").toLowerCase(),
      );
      values.forEach((v, i) => {
        if (values.indexOf(v) !== i)
          ctx.addIssue({ code: "custom", path: ["options", i, key], message: "distinct" });
      });
    }
    if (!q.options.some((o) => o.id === q.correctOptionId))
      ctx.addIssue({ code: "custom", path: ["correctOptionId"], message: "key" });
    if (!q.active && q.selected) ctx.addIssue({ code: "custom", path: ["selected"], message: "archived" });
  });
export const ranges = z
  .array(
    z.strictObject({
      minCorrect: count,
      maxCorrect: count,
      level: label,
      courseSlug: z.enum(scope),
      lessonId: z.string().regex(/^\d+\.\d+$/),
    }),
  )
  .min(1)
  .max(50);
export const bankSchema = z
  .strictObject({
    ...identity,
    mode: z.enum(["OPTIONAL", "REQUIRED"]),
    retakes: count,
    questionsPerCategory: count.min(1),
    minimums: z.array(z.strictObject({ category: label, min: count })).max(200),
    ranges,
    questions: z.array(question).max(400),
  })
  .superRefine((f, ctx) => {
    f.questions.forEach((q, i) => {
      if (f.questions.findIndex((x) => x.id === q.id) !== i)
        ctx.addIssue({ code: "custom", path: ["questions", i, "id"], message: "duplicate" });
      if (q.locale !== f.locale)
        ctx.addIssue({ code: "custom", path: ["questions", i, "locale"], message: "locale" });
    });
  });
export type Bank = z.infer<typeof bankSchema>;
export type Item = z.infer<typeof question>;
export type PublicItem = z.infer<typeof item>;
export type ResponsePair = { questionId: string; optionId: string };
export function selected(f: Bank) {
  return f.questions.filter((q) => q.active && q.selected);
}
export function validateForm(f: Bank) {
  const items = selected(f),
    errors: string[] = [];
  const categories = [...new Set(items.map((q) => q.category))];
  if (!items.length || items.length > 200) errors.push("questions • length");
  for (const c of categories)
    if (items.filter((q) => q.category === c).length !== f.questionsPerCategory) errors.push(c + " • count");
  f.minimums.forEach(({ category, min }, i) => {
    if (
      !categories.includes(category) ||
      min > f.questionsPerCategory ||
      f.minimums.findIndex((m) => m.category === category) !== i
    )
      errors.push("minimums." + i + " • minimum");
  });
  let next = 0;
  f.ranges.forEach((r, i) => {
    if (r.minCorrect !== next || r.maxCorrect < r.minCorrect || r.maxCorrect > items.length)
      errors.push("ranges." + i + " • boundaries");
    next = r.maxCorrect + 1;
  });
  if (next !== items.length + 1) errors.push("ranges • boundaries");
  return errors;
}
export type PlacementResult = {
  raw: number;
  total: number;
  level: string;
  courseSlug: string;
  lessonId: string;
  categories: { name: string; correct: number; total: number }[];
  unmet: { category: string; min: number }[];
};
export type Destination = {
  id: string;
  courseId: string;
  courseSlug: string;
  lessonId: string;
  status: "ready" | "processing" | "unpublished" | "missing" | "prerequisite" | "restricted";
};
export type PlacementView = {
  locale: Locale;
  canTest: boolean;
  questionCount?: number;
  direct?: Destination;
  resume?: boolean;
  canRetake?: boolean;
  ongoing?: {
    id: string;
    sequence: number;
    cursor: number;
    questions: PublicItem[];
    responses: ResponsePair[];
  };
  result?: PlacementResult;
  attemptId?: string;
  starts?: Destination[];
  continueId?: string;
};
export type RevisionInfo = {
  revision: number;
  version: number;
  action: string;
  published: boolean;
  actor: string;
  createdAt: string;
  changedIds: string[];
  source: number | null;
};
export type BankView = {
  head: number;
  live?: number;
  form?: Bank;
  history: RevisionInfo[];
  errors: string[];
  warnings: string[];
  unchanged?: boolean;
};
