import assert from "node:assert/strict";
import prisma from "../src/lib/prisma";
import { scope } from "../src/lib/academy/placement";
import { syncPath } from "../src/server/academy/path";
import { day } from "../src/lib/billing";
export function guard() {
  assert.equal(
    process.env.DATABASE_URL,
    "postgresql://dna@127.0.0.1:55974/inguardy_academy_test_dna",
  );
  assert.equal(process.env.DIRECT_URL, process.env.DATABASE_URL);
}
export async function courses() {
  guard();
  await prisma.plan.updateMany({
    where: { tier: { not: null } },
    data: { syncAt: new Date(), syncError: null, methods: ["card"] },
  });
  const pair = { en: "Practice", fa: "تمرین" };
  const questions = Array.from({ length: 5 }, () => ({
    prompt: pair,
    options: ["A", "B", "C", "D"].map((en) => ({ en, fa: en })),
    correctIndex: 0,
    explanation: pair,
  }));
  for (const [i, slug] of scope.entries()) {
    if (await prisma.academyCourse.findUnique({ where: { slug } })) continue;
    const title = i ? "Technical Analysis" : "Foundations";
    const ids = i
      ? [
          "2.0",
          "2.1",
          "2.2",
          "2.3",
          "3.2",
          "3.4",
          "3.6",
          "4.1",
          "4.4",
          "6.1",
          "11.1",
        ]
      : ["1.1"];
    await prisma.$transaction(async (db) => {
      await db.academyCourse.create({
        data: {
          id: slug,
          slug,
          titleEn: title,
          titleFa: title,
          placementPolicy: "OPTIONAL",
          ...(!i
            ? { finalExam: { questions, passPercent: 80, retry: true } }
            : {}),
          modules: {
            create: [...new Set(ids.map((s) => Math.floor(+s)))].map(
              (number) => ({ number, title, sort: number }),
            ),
          },
        },
      });
      for (const [j, sourceId] of ids.entries()) {
        const id = "qa-" + sourceId,
          liveVersionId = crypto.randomUUID();
        await db.academyLesson.create({
          data: {
            id,
            sourceId,
            courseId: slug,
            moduleNumber: Math.floor(+sourceId),
            position: 100 * i + j + 1,
            titleEn: title,
            titleFa: title,
            liveVersionId,
            published: true,
            questions,
            versions: {
              create: {
                id: liveVersionId,
                uploadedBy: "fixture",
                state: "READY",
                active: true,
                durationMs: 120000,
                uploadBytes: 1,
                snapshot: {
                  title: pair,
                  transcript: "test",
                  questions,
                  assets: {},
                },
              },
            },
          },
        });
      }
    });
  }
}
export async function member(userId: string, tier = "COACH", expired = false) {
  guard();
  const plan = await prisma.plan.findUniqueOrThrow({
    where: { slug: tier + "_30D" },
  });
  await prisma.subscription.create({
    data: {
      userId,
      planId: plan.id,
      status: "ACTIVE",
      startedAt: new Date(Date.now() - 40 * day),
      expiresAt: new Date(Date.now() + (expired ? -1 : 25) * day),
    },
  });
  const courseId = scope[tier === "COACH" ? 0 : 1],
    startLessonId = tier === "COACH" ? "qa-1.1" : "qa-2.0";
  await prisma.academyEnrollment.create({
    data: {
      userId,
      courseId,
      startLessonId,
      placementScore: 0,
      rulesRevision: 1,
    },
  });
  await syncPath(prisma, userId, courseId);
}
