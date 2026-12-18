import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  bankSchema,
  identifier,
  identity,
  item,
  ranges,
  selected,
  validateForm,
  type Bank,
  type PlacementResult,
  type ResponsePair,
} from "@/lib/academy/placement";
import { AcademyError } from "./service";

export class FormError extends AcademyError {
  constructor(public fields: string[]) {
    super(422, "invalidForm");
  }
}
export function parseForm<T>(schema: z.ZodType<T>, value: unknown, file = "") {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new FormError(
      result.error.issues.map(
        (issue) =>
          [file, ...issue.path].filter((s) => s !== "").join(".") +
          " • " +
          (issue.code === "custom" ? issue.message : "invalid"),
      ),
    );
  return result.data;
}

const questionsFile = z.strictObject({ ...identity, questions: z.array(item).min(1).max(400) });
const answerFile = z.strictObject({
  ...identity,
  answers: z
    .array(
      z.strictObject({
        questionId: identifier,
        correctOptionId: identifier,
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().max(4000),
      }),
    )
    .max(400),
});
const rulesFile = z.strictObject({
  ...identity,
  mode: z.enum(["OPTIONAL", "REQUIRED"]),
  pointsPerQuestion: z.literal(1),
  questionsPerCategory: z.number().int().positive(),
  minRiskCorrectToSkipFoundations: z.number().int().nonnegative(),
  ranges,
});
export function importForm(files: unknown): Bank {
  const { questions, keys, rules } = parseForm(
    z.strictObject({ questions: z.unknown(), keys: z.unknown(), rules: z.unknown() }),
    files,
  );
  const source = parseForm(questionsFile, questions, "Questions");
  const key = parseForm(answerFile, keys, "Answer-Key");
  const config = parseForm(rulesFile, rules, "Rules");
  const errors: string[] = [];
  for (const field of ["bankId", "version", "locale"] as const) {
    if (key[field] !== source[field]) errors.push("Answer-Key." + field + " • mismatch");
    if (config[field] !== source[field]) errors.push("Rules." + field + " • mismatch");
  }
  const byId = new Map<string, (typeof key.answers)[number]>();
  key.answers.forEach((answer, i) => {
    const path = "Answer-Key.answers." + i;
    const q = source.questions.find((q) => q.id === answer.questionId);
    if (!q) errors.push(path + ".questionId • extra");
    if (byId.has(answer.questionId)) errors.push(path + ".questionId • duplicate");
    if (q && q.options[answer.correctIndex].id !== answer.correctOptionId)
      errors.push(path + ".correctIndex / correctOptionId • mismatch");
    byId.set(answer.questionId, answer);
  });
  source.questions.forEach((q, i) => {
    if (!byId.has(q.id)) errors.push("Questions.questions." + i + ".id • missingKey");
  });
  if (errors.length) throw new FormError(errors);
  const form = parseForm(bankSchema, {
    ...source,
    mode: config.mode,
    retakes: 0,
    questionsPerCategory: config.questionsPerCategory,
    minimums: [{ category: "risk", min: config.minRiskCorrectToSkipFoundations }],
    ranges: config.ranges,
    questions: source.questions.map((q) => {
      const a = byId.get(q.id)!;
      return {
        ...q,
        locale: source.locale,
        active: true,
        selected: true,
        correctOptionId: a.correctOptionId,
        explanation: a.explanation,
      };
    }),
  });
  errors.push(...validateForm(form));
  if (form.version === 1 && (form.questions.length !== 20 || form.questionsPerCategory !== 4))
    errors.push("Rules.questionsPerCategory • count");
  if (errors.length) throw new FormError(errors);
  return form;
}

export async function readPackage(encoded: string) {
  const { ZipReader, Uint8ArrayReader, TextWriter } = await import("@zip.js/zip.js");
  const reader = new ZipReader(new Uint8ArrayReader(Buffer.from(encoded, "base64")), {
    useWebWorkers: false,
  });
  try {
    const entries = await reader.getEntries();
    async function read(name: string) {
      const matches = entries.filter((e) => e.filename === name);
      if (matches.length !== 1)
        throw new FormError([name + " • " + (matches.length ? "duplicate" : "missing")]);
      const file = matches[0];
      if (file.directory || file.encrypted || file.uncompressedSize > 1024 * 1024)
        throw new FormError([name + " • invalid"]);
      try {
        return JSON.parse(
          await file.getData(new TextWriter(), {
            checkSignature: true,
            onprogress(bytes) {
              if (bytes > 1024 * 1024) throw new Error();
            },
          }),
        ) as unknown;
      } catch {
        throw new FormError([name + " • invalid"]);
      }
    }
    return {
      questions: await read("Questions.json"),
      keys: await read("Answer-Key-SERVER-ONLY.json"),
      rules: await read("Rules-SERVER-ONLY.json"),
    };
  } catch (e) {
    if (e instanceof FormError) throw e;
    throw new FormError(["ZIP • invalid"]);
  } finally {
    await reader.close();
  }
}

export function exportForm(f: Bank, privateKey: boolean) {
  const { bankId, version, locale } = f;
  const questions = selected(f);
  return privateKey
    ? {
        bankId,
        version,
        locale,
        answers: questions.map((q) => ({
          questionId: q.id,
          correctOptionId: q.correctOptionId,
          correctIndex: q.options.findIndex((o) => o.id === q.correctOptionId),
          explanation: q.explanation,
        })),
      }
    : {
        bankId,
        version,
        locale,
        questions: questions.map(({ id, prompt, category, options }) => ({ id, prompt, category, options })),
      };
}
export function prepareQuestions(f: Bank) {
  return selected(f).map(({ id, prompt, category, options }) => {
    const order = options.map(({ id, text }) => ({ id, text }));
    for (let i = order.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return { id, prompt, category, options: order };
  });
}
export function scoreForm(f: Bank, responses: ResponsePair[]): PlacementResult {
  const items = selected(f),
    answers = new Map(responses.map((a) => [a.questionId, a.optionId]));
  if (
    answers.size !== items.length ||
    responses.length !== items.length ||
    items.some((q) => !q.options.some((o) => o.id === answers.get(q.id)))
  )
    throw new AcademyError(422, "answerAll");
  const categories = [...new Set(items.map((q) => q.category))].map((name) => {
    const group = items.filter((q) => q.category === name);
    return {
      name,
      total: group.length,
      correct: group.filter((q) => q.correctOptionId === answers.get(q.id)).length,
    };
  });
  const raw = categories.reduce((sum, c) => sum + c.correct, 0);
  const unmet = f.minimums.filter((m) => categories.find((c) => c.name === m.category)!.correct < m.min);
  const range = unmet.length
    ? f.ranges[0]
    : f.ranges.find((r) => raw >= r.minCorrect && raw <= r.maxCorrect)!;
  return {
    raw,
    total: items.length,
    categories,
    unmet,
    level: range.level,
    courseSlug: range.courseSlug,
    lessonId: range.lessonId,
  };
}
