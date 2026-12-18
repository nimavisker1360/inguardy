import { publicQuiz } from "./package";
import { z } from "zod";
import { questionSchema, questionsSchema } from "./content";

export const technicalCourseId = "technical";
export const videoLibraryId = "video-library";
export const sourceStatuses = ["UNKNOWN", "READY", "PLANNED", "RECORDING_REQUIRED"] as const;
export const policies = ["VIDEO_AND_QUIZ", "VIDEO_ONLY", "VIDEO_AND_MODULE_EXAM"] as const;
export const sourceFiles = [
  "Inguardy-Technical-Course-Production-Order.json",
  "Inguardy-Technical-Course-Production-Order.md",
  "Inguardy-Module-3-Index.json",
  "Inguardy-Lesson-3-1-Production-Preview.html",
  "Inguardy-Lesson-3-2-Production-Preview.html",
  "Inguardy-Lesson-3-2-Transcript.md",
] as const;

const text = z.string().trim().max(20000);
const nullableNumber = z.number().finite().nullable();
export const sceneSchema = z.object({
  title: text,
  narration: text,
  visual: text,
  captions: text,
  quality: z.object({ narration: z.boolean(), visual: z.boolean(), timing: z.boolean() }).optional(),
  words: z
    .array(
      z.object({
        word: z.string().trim().min(1).max(100),
        fromMs: z.number().int().nonnegative(),
        toMs: z.number().int().positive(),
      }),
    )
    .max(2000)
    .refine((words) =>
      words.every((word, i) => word.toMs > word.fromMs && (!i || word.fromMs >= words[i - 1].toMs)),
    ),
});
export const productionSchema = z.object({
  pendingQuiz: publicQuiz.optional(),
  transcript: text,
  scenes: z.array(sceneSchema).max(100),
  speechRate: nullableNumber,
  pitch: nullableNumber,
  volume: nullableNumber,
  charts: z
    .array(
      z
        .object({
          candles: z
            .array(
              z.object({
                open: z.number().finite(),
                high: z.number().finite(),
                low: z.number().finite(),
                close: z.number().finite(),
              }),
            )
            .min(2)
            .max(300)
            .refine((candles) =>
              candles.every(
                ({ open, high, low, close }) => high >= Math.max(open, close) && low <= Math.min(open, close),
              ),
            ),
          levels: z
            .array(z.object({ candle: z.number().int().nonnegative(), price: z.number().finite() }))
            .max(30),
        })
        .refine(({ candles, levels }) =>
          levels.every(
            ({ candle, price }) =>
              candles[candle] && price >= candles[candle].low && price <= candles[candle].high,
          ),
        ),
    )
    .max(30),
});
export const emptyProduction = {
  transcript: "",
  scenes: [],
  speechRate: null,
  pitch: null,
  volume: null,
  charts: [],
};
export const reviewSchema = z.object({
  picture: z.boolean(),
  sound: z.boolean(),
  captions: z.boolean(),
  charts: z.boolean(),
  recordingEvidence: z.string().trim().max(4000),
});
export const assetSchema = z.object({
  cover: z
    .string()
    .regex(/^cover-[a-f0-9-]+\.(png|jpg|webp)$/)
    .optional(),
  tracks: z.record(z.string().regex(/^[a-z]{2}$/), z.string().regex(/^captions-[a-f0-9-]+\.vtt$/)).optional(),
  captions: z
    .string()
    .regex(/^captions-[a-f0-9-]+\.vtt$/)
    .optional(),
});
export const placementSchema = z.object({
  questions: questionsSchema.min(1),
  seconds: z.number().int().min(0).max(86400).optional(),
  count: z.number().int().min(1).max(40).optional(),
  retakes: z.number().int().min(0).max(100).optional(),
  ranges: z
    .array(
      z.object({
        level: z.string().trim().max(60).optional(),
        min: z.number().int().min(0).max(100),
        max: z.number().int().min(0).max(100),
        lessonId: z.string().min(1).max(100),
      }),
    )
    .min(1)
    .max(101),
});
export const finalSchema = z.object({
  questions: questionsSchema.min(1),
  passPercent: z.number().int().min(1).max(100),
  retry: z.boolean(),
  limit: z.number().int().min(0).max(100).optional(),
});
export const courseSettingsSchema = z.object({
  revision: z.number().int().positive(),
  policy: z.enum(policies),
  placement: placementSchema.nullable(),
  finalExam: finalSchema.nullable(),
});
export const answerSchema = z.object({
  revision: z.number().int().positive(),
  versionId: z.uuid().optional(),
  requestId: z.uuid(),
  answers: z.array(z.number().int().min(0).max(7)).min(1).max(40),
});
export const draftSchema = z
  .object({
    revision: z.number().int().positive(),
    title: z
      .object({ en: z.string().trim().max(160), fa: z.string().trim().max(160) })
      .refine(({ en, fa }) => Boolean(en || fa)),
    production: productionSchema,
    questions: z.array(questionSchema.omit({ correctIndex: true }).partial({ explanation: true })).max(40),
    answerKey: z.array(z.number().int().min(0).max(7)).max(40),
  })
  .refine(({ questions, answerKey }) => questions.length === answerKey.length);
export const snapshotSchema = z.object({
  title: z.object({ en: z.string(), fa: z.string() }),
  transcript: text,
  questions: questionsSchema,
  assets: assetSchema,
});
export type CourseSettings = z.input<typeof courseSettingsSchema>;
export type ProductionDraft = z.input<typeof productionSchema>;
export type QualityReview = z.input<typeof reviewSchema>;
export type AssessmentSubmission = z.input<typeof answerSchema>;
