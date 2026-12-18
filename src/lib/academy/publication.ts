import { z } from "zod";
export const modes = ["MANUAL", "AUTOMATIC_AFTER_VALIDATION", "AUTOMATIC_AFTER_MANUAL_REVIEW"] as const;
export const placementPolicies = ["REQUIRED", "OPTIONAL", "FIRST_ELIGIBLE"] as const;
export const settingsSchema = z
  .object({
    mode: z.enum(modes),
    enabled: z.boolean(),
    videos: z.boolean(),
    lessons: z.boolean(),
    modules: z.boolean(),
    courses: z.boolean(),
    manual: z.boolean(),
    thumbnail: z.boolean(),
    subtitles: z.boolean(),
    transcript: z.boolean(),
    quiz: z.boolean(),
    key: z.boolean(),
    choices: z.number().int().min(2).max(8),
    minimumScore: z.number().int().min(1).max(100),
  })
  .strict();
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
  mode: "MANUAL",
  enabled: false,
  videos: true,
  lessons: true,
  modules: true,
  courses: true,
  manual: true,
  thumbnail: true,
  subtitles: true,
  transcript: false,
  quiz: false,
  key: false,
  choices: 4,
  minimumScore: 80,
};
export const reviewRequired = (rules: Settings) =>
  rules.manual || rules.mode === "AUTOMATIC_AFTER_MANUAL_REVIEW";
export const automatic = (rules: Settings, selected: boolean) =>
  selected && rules.enabled && rules.mode !== "MANUAL";
export const labels = {
  enabled: "Enable automatic publishing",
  videos: "Automatically publish processed videos",
  lessons: "Automatically publish eligible lessons",
  modules: "Automatically publish eligible modules",
  courses: "Automatically publish eligible courses",
  manual: "Require manual quality review",
  thumbnail: "Require thumbnail",
  subtitles: "Require subtitles",
  transcript: "Require transcript",
  quiz: "Require valid quiz",
  key: "Require private answer key",
} as const;
export const settingsInput = z.object({
  global: settingsSchema,
  globalRevision: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
  selected: z.boolean(),
  override: settingsSchema.nullable(),
  placementPolicy: z.enum(placementPolicies),
  showFuture: z.boolean(),
});
export const batchInput = z.object({
  action: z.enum(["validate", "publish", "retry", "stop"]),
  ids: z.array(z.string().min(1)).min(1).max(500),
  confirmation: z.string().optional(),
  remaining: z.boolean().optional(),
});
export const versionAction = z.object({
  action: z.enum(["cancel", "archive", "resume", "reject", "retry"]),
  receivedBytes: z.number().int().optional(),
});
