import { z } from "zod";
import { questionSchema } from "./content";
const identifier = z.string().trim().min(1).max(100);
const option = z.object({ id: identifier, text: z.string().trim().min(1).max(400) }).strict();
const external = z
  .object({
    id: identifier,
    prompt: z.string().trim().min(1).max(600),
    options: z.array(option).min(2).max(8),
  })
  .strict();
const localized = (en: string) => ({ en, fa: "" });
export const publicQuiz = z
  .array(
    questionSchema
      .omit({ correctIndex: true })
      .partial({ explanation: true })
      .extend({ id: identifier.optional(), optionIds: z.array(identifier).min(2).max(8).optional() })
      .strict(),
  )
  .min(1)
  .max(40);
export const keys = z.array(z.number().int().min(0).max(7)).min(1).max(40);
export const privateAnswers = z
  .array(
    z
      .object({
        questionId: identifier,
        correctOptionId: identifier,
        explanation: z.string().max(1600).optional(),
      })
      .strict(),
  )
  .min(1)
  .max(40);
export function normalizeQuiz(input: unknown) {
  if (!Array.isArray(input)) throw Error("Expected a questions array.");
  const items = input.map((value, i) => {
    if (typeof value?.prompt !== "string") return value;
    const parsed = external.safeParse(value);
    if (!parsed.success)
      throw Error(
        "Question " +
          (i + 1) +
          " · " +
          parsed.error.issues[0].path.join(".") +
          " · " +
          parsed.error.issues[0].message,
      );
    const { id, prompt, options } = parsed.data;
    return {
      id,
      prompt: localized(prompt),
      options: options.map((o) => localized(o.text)),
      optionIds: options.map((o) => o.id),
    };
  });
  const result = publicQuiz.safeParse(items);
  if (!result.success)
    throw Error(
      "Questions " + result.error.issues[0].path.join(".") + " · " + result.error.issues[0].message,
    );
  const questions = result.data;
  if (questions.some((q) => q.id || q.optionIds)) {
    if (questions.some((q) => !q.id) || new Set(questions.map((q) => q.id)).size !== questions.length)
      throw Error("Missing or duplicate question ID.");
    for (const q of questions)
      if (
        !q.optionIds ||
        q.optionIds.length !== q.options.length ||
        new Set(q.optionIds).size !== q.options.length
      )
        throw Error("Missing or duplicate option ID in " + q.id);
  }
  return questions;
}
export function matchAnswers(questions: z.infer<typeof publicQuiz>, input: unknown) {
  const legacy = keys.safeParse(input).data;
  if (legacy && questions.some((q) => q.id))
    throw Error("Use questionId and correctOptionId for ID-based questions.");
  const answers = legacy ? [] : privateAnswers.parse(input);
  if ((legacy ?? answers).length !== questions.length) throw Error("Quiz and answer key counts differ.");
  const map = new Map(answers.map((a) => [a.questionId, a]));
  if (map.size !== answers.length) throw Error("Duplicate question ID in private answer key.");
  return questions.map((q, i) => {
    const a = q.id ? map.get(q.id) : undefined;
    if (!legacy && !a) throw Error("No matching answer for question " + (q.id ?? i + 1));
    const correctIndex = legacy?.[i] ?? q.optionIds?.indexOf(a!.correctOptionId) ?? -1;
    if (correctIndex < 0 || correctIndex >= q.options.length)
      throw Error("Invalid correct option for " + (q.id ?? i + 1));
    return {
      ...q,
      correctIndex,
      explanation: a?.explanation !== undefined ? localized(a.explanation) : (q.explanation ?? localized("")),
    };
  });
}
export const fileKind = {
  mp4: "video",
  webm: "video",
  mov: "video",
  mkv: "video",
  vtt: "captions",
  srt: "captions",
  jpg: "cover",
  jpeg: "cover",
  png: "cover",
  webp: "cover",
  txt: "transcript",
  md: "transcript",
  json: "quiz",
} as const;
export function packageFile(path: string, size: number) {
  if (/(^[\\/]|[:\\\x00-\x1f]|(^|\/)\.{1,2}(\/|$))/.test(path) || path.length > 300)
    throw Error("Unsafe archive path");
  const name = path.split("/").at(-1)!;
  const ext = name.split(".").at(-1)!.toLowerCase();
  const kind = Object.hasOwn(fileKind, ext) ? fileKind[ext as keyof typeof fileKind] : null;
  if (!kind || !size || size > (kind === "video" ? 1536 : kind === "cover" ? 5 : 1) * 1048576)
    throw Error("Unsupported or oversized file · " + name);
  const index = name.match(/^Inguardy-Module-(\d+)-Index\.json$/i);
  if (index) return { kind: "index" as const, id: index[1], title: "", lang: "en" };
  const match = name.match(/^(?:Inguardy-)?(?:Lesson-)?(\d+)[.-](\d+)(?:-(.*))?\.[^.]+$/i);
  if (!match) throw Error("Missing lesson number · " + name);
  const label = match[3] ?? "";
  return {
    id: match[1] + "." + match[2],
    kind: kind === "quiz" && /(key|private|answers)/i.test(label) ? ("key" as const) : kind,
    title: kind === "video" ? label.replace(/-(English|Persian|en|fa)$/i, "").replaceAll("-", " ") : "",
    lang: /-(Persian|fa)$/i.test("-" + label) ? "fa" : "en",
  };
}
