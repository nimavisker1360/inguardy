import { z } from "zod";
import { keys, privateAnswers, matchAnswers, normalizeQuiz } from "@/lib/academy/package";
import { emptyProduction, productionSchema } from "@/lib/academy/production";
import { AcademyError, catalogLock } from "./service";
import { Prisma } from "@prisma/client";
import { clearReview } from "./publication";
import prisma from "@/lib/prisma";

const payload = z
  .object({
    revision: z.number().int(),
    questions: z.array(z.unknown()).max(40).optional(),
    lessonId: z.string().optional(),
    filename: z.string().max(300).optional(),
    answers: privateAnswers.optional(),
    transcript: z.string().max(20000).optional(),
    answerKey: keys.optional(),
  })
  .strict();
export async function importLessonFiles(id: string, secret: boolean, body: unknown, actor: string) {
  const result = payload.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AcademyError(422, issue.path.join(".") + " · " + issue.message);
  }
  if (
    Boolean(result.data.answerKey || result.data.answers) !== secret ||
    (secret && result.data.questions) ||
    (result.data.answerKey && result.data.answers)
  )
    throw new AcademyError(422, "Keep public questions and one private answer key in separate files.");
  const { questions, answerKey, transcript, revision } = result.data;
  return prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const lesson = await db.academyLesson.findFirst({ where: { id, revision, courseId: { not: null } } });
    if (!lesson) throw new AcademyError(409, "contentChanged");
    const production: z.infer<typeof productionSchema> = {
      ...(productionSchema.safeParse(lesson.production).data ?? emptyProduction),
    };
    if (transcript !== undefined) production.transcript = transcript;
    const prefix = (result.data.filename ?? "Quiz") + " · " + lesson.sourceId + " · ";
    if (result.data.lessonId && result.data.lessonId !== lesson.sourceId)
      throw new AcademyError(422, prefix + "Lesson ID mismatch.");
    try {
      if (questions) production.pendingQuiz = normalizeQuiz(questions);
    } catch (e) {
      throw new AcademyError(422, prefix + (e as Error).message);
    }
    const pending = production.pendingQuiz;
    let complete;
    if (secret) {
      if (!pending) throw new AcademyError(422, prefix + "Import public questions first.");
      try {
        complete = matchAnswers(pending, result.data.answers ?? answerKey);
      } catch (e) {
        throw new AcademyError(422, prefix + (e as Error).message);
      }
      delete production.pendingQuiz;
    }
    await db.academyVideoVersion.updateMany({
      where: { lessonId: id, snapshot: { equals: Prisma.DbNull } },
      data: clearReview,
    });
    await db.academyActivity.create({
      data: {
        event: secret ? "key-import" : "file-import",
        actor,
        userId: actor,
        courseId: lesson.courseId!,
        lessonId: id,
      },
    });
    return db.academyLesson.update({
      where: { id },
      data: { production, questions: complete, revision: { increment: 1 } },
      select: { revision: true },
    });
  });
}
