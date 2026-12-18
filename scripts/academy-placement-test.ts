import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import prisma from "../src/lib/prisma";
import { assignPlacement, getManagedCourse, getManagedCourses } from "../src/server/academy/managed";
import { catalogChange } from "../src/server/academy/catalog";
import { AcademyError } from "../src/server/academy/service";

const db = new URL(process.env.DATABASE_URL!);
assert.equal(db.hostname, "127.0.0.1");
assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
assert.match(db.pathname, /^\/inguardy_academy_test_[a-z0-9_]+$/);
const id = randomUUID(),
  courseId = randomUUID(),
  actor = randomUUID();
const email = id + "@example.invalid";
const text = (en: string) => ({ en, fa: "" });
const question = {
  prompt: text("Question"),
  options: [text("A"), text("B")],
  correctIndex: 1,
  category: "Fixture",
  explanation: text("secret"),
};
const submission = { revision: 1, requestId: randomUUID(), answers: [1] };
const denied = (code: string) => (e: unknown) => e instanceof AcademyError && e.code === code;
async function run() {
  try {
    await prisma.user.create({ data: { id, email, name: "Placement test" } });
    await prisma.academyCourse.create({
      data: {
        id: courseId,
        titleEn: "Placement fixture",
        titleFa: "",
        access: ["PAID"],
        placement: {
          seconds: 1,
          retakes: 1,
          count: 1,
          questions: [question, question],
          ranges: [{ min: 0, max: 100, level: "Advanced", lessonId: "10.10" }],
        },
        modules: { create: { number: 10, sort: 1, title: "Module" } },
      },
    });
    const start = (await prisma.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0;
    for (const [i, sourceId] of ["10.1", "10.10"].entries()) {
      await prisma.academyLesson.create({
        data: {
          courseId,
          sourceId,
          titleEn: sourceId,
          titleFa: "",
          moduleNumber: 10,
          position: start + i + 1,
        },
      });
    }
    assert.ok(!(await getManagedCourses(id)).some((x) => x.id === courseId));
    await assert.rejects(getManagedCourse(id, courseId), denied("forbidden"));
    await prisma.academyCourse.update({ where: { id: courseId }, data: { grants: [email] } });
    assert.ok((await getManagedCourses(id)).some((x) => x.id === courseId));
    assert.equal((await getManagedCourse(id, courseId)).placement?.questions.length, 0);
    await assert.rejects(assignPlacement(id, courseId, submission), denied("timeExpired"));
    const started = await getManagedCourse(id, courseId, true);
    assert.equal(started.placement?.questions.length, 1);
    assert.doesNotMatch(JSON.stringify(started), /correctIndex|secret/);
    await wait(1100);
    await assert.rejects(assignPlacement(id, courseId, submission), denied("timeExpired"));
    await getManagedCourse(id, courseId, true);
    await assignPlacement(id, courseId, submission);
    const result = await getManagedCourse(id, courseId);
    assert.equal(result.level, "Advanced");
    assert.equal(result.lessons[0].access, "EXEMPT");
    assert.equal(result.lessons[1].access, "OPEN");
    assert.equal(result.categories?.[0].score, 100);
    await catalogChange(actor, {
      courseId,
      userId: id,
      kind: "student",
      revision: 1,
      action: "reset-placement",
      confirm: true,
    });
    assert.equal((await getManagedCourse(id, courseId)).phase, "PLACEMENT");
    assert.equal(
      await prisma.academyActivity.count({
        where: { actor, userId: id, courseId, event: "reset-placement" },
      }),
      1,
    );
    await prisma.academyCourse.update({ where: { id: courseId }, data: { grants: [], access: ["FREE"] } });
    assert.ok((await getManagedCourses(id)).some((x) => x.id === courseId));
    await prisma.academyCourse.update({ where: { id: courseId }, data: { status: "ARCHIVED" } });
    await assert.rejects(getManagedCourse(id, courseId), denied("forbidden"));
    console.log(
      "Paid restriction, individual grant, timed expiry, retake, assignment, audited reset, free access and archive passed",
    );
  } finally {
    await prisma.academyActivity.deleteMany({ where: { courseId } });
    await prisma.user.deleteMany({ where: { id } });
    await prisma.academyLesson.deleteMany({ where: { courseId } });
    await prisma.academyCourse.deleteMany({ where: { id: courseId } });
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
