import { z } from "zod";

function localized(max: number, required = false) {
  return z.object({
    en: z.string().trim().max(max),
    fa: z.string().trim().max(max),
  }).refine((value) => !required || Boolean(value.en || value.fa));
}

const questionSchema = z.object({
  prompt: localized(600, true),
  options: z.array(localized(400, true)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: localized(1600),
});

export const questionsSchema = z.array(questionSchema).max(40);
export type LessonQuestion = z.infer<typeof questionSchema>;

export function validMediaKey(key: string) {
  return key.length <= 240 && key.split("/").every((part) =>
    /^[a-z0-9][a-z0-9_.-]*$/i.test(part) && !part.endsWith(".")
  );
}

function mediaKey(extension: RegExp) {
  return z.string().trim().refine((value) => validMediaKey(value) && extension.test(value)).nullable();
}

const percentage = z.number().int().min(1).max(100);
export const lessonInputSchema = z.object({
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
  durationMs: z.number().int().min(1).max(4 * 60 * 60 * 1000).nullable(),
  watchPercent: percentage,
  passPercent: percentage,
  questions: questionsSchema,
}).refine((value) => !value.id || value.revision !== undefined);

export type LessonInput = z.input<typeof lessonInputSchema>;
