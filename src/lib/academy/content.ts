import { z } from "zod";

function localized(max: number, required = false) {
  return z
    .object({
      en: z.string().trim().max(max),
      fa: z.string().trim().max(max),
    })
    .refine((value) => !required || Boolean(value.en || value.fa));
}

export const questionSchema = z.object({
  prompt: localized(600, true),
  options: z.array(localized(400, true)).min(2).max(8),
  correctIndex: z.number().int().min(0).max(7),
  explanation: localized(1600),
  weight: z.number().int().min(1).max(100).optional(),
  category: z.string().trim().max(100).optional(),
  difficulty: z.string().trim().max(50).optional(),
});

export const questionsSchema = z
  .array(questionSchema.refine((q) => q.correctIndex < q.options.length))
  .max(40);
export type LessonQuestion = z.infer<typeof questionSchema>;

export function validMediaKey(key: string) {
  return (
    key.length <= 240 &&
    key.split("/").every((part) => /^[a-z0-9][a-z0-9_.-]*$/i.test(part) && !part.endsWith("."))
  );
}

function mediaKey(extension: RegExp) {
  return z
    .string()
    .trim()
    .refine((value) => validMediaKey(value) && extension.test(value))
    .nullable();
}

const percentage = z.number().int().min(1).max(100);
export const lessonInputSchema = z
  .object({
    id: z.string().max(50).optional(),
    revision: z.number().int().positive().optional(),
    position: z.number().int().min(1).max(100000),
    published: z.boolean(),
    title: localized(160, true),
    description: localized(3000),
    videoKey: mediaKey(/\.mp4$/i),
    coverKey: mediaKey(/\.(jpg|jpeg|png|webp)$/i),
    captionsEnKey: mediaKey(/\.vtt$/i),
    captionsFaKey: mediaKey(/\.vtt$/i),
    durationMs: z
      .number()
      .int()
      .min(1)
      .max(4 * 60 * 60 * 1000)
      .nullable(),
    watchPercent: percentage,
    passPercent: percentage,
    questions: questionsSchema.refine((items) => items.every((q) => q.options.length === 4)),
  })
  .refine((value) => !value.id || value.revision !== undefined);

export type LessonInput = z.input<typeof lessonInputSchema>;
