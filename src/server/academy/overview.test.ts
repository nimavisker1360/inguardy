import { test } from "node:test";
import assert from "node:assert/strict";
import { academyUrl, modules, step, time } from "@/lib/academy/overview";
import type { ManagedCourse, CourseLesson } from "@/lib/academy/learner";

const text = { en: "Lesson", fa: "" };
function course(id: string, ...numbers: number[]): ManagedCourse {
  return {
    id,
    title: text,
    phase: "CONFIGURING",
    placement: null,
    continueId: null,
    pathComplete: false,
    final: null,
    finalResult: null,
    lessons: numbers.map((moduleNumber, i): CourseLesson => ({
      id: id + i,
      sourceId: moduleNumber + "." + i,
      title: text,
      moduleNumber,
      access: "LOCKED",
      ready: false,
      completed: false,
      watched: 0,
      cover: null,
      durationMs: 60000,
    })),
  };
}
const entry = { locale: "en" as const, canTest: false };
test("Catalog totals include future modules without an enrollment", () => {
  const catalog = [course("a", 1, 1), course("b", 2, 6, 11, 12, 12)];
  assert.deepEqual(
    modules(catalog).map((g) => g.number),
    [1, 2, 6, 11, 12],
  );
  const state = step({ catalog, entry });
  assert.equal(state.started, false);
  assert.equal(state.duration, 420000);
  assert.equal(time(state.duration), "7:00");
  assert.equal(time(13048000), "3:37:28");
  assert.equal(state.lesson, undefined);
});
test("Placement exemptions never add completions, pending retries stay current", () => {
  const a = course("a", 1),
    b = course("b", 2, 3, 4);
  const catalog = [a, b];
  a.lessons[0].access = b.lessons[0].access = "EXEMPT";
  b.phase = "LEARNING";
  b.continueId = b.lessons[1].id;
  b.lessons[1].quizState = "retry";
  const progress = step({ catalog, entry });
  assert.equal(progress.lesson?.id, b.continueId);
  assert.equal(progress.quiz, true);
  assert.equal(progress.completed, 0);
  b.lessons[1].completed = true;
  assert.equal(step({ catalog, entry }).percent, 50);
  b.lessons[2].completed = true;
  b.pathComplete = true;
  assert.equal(step({ catalog, entry }).done, true);
  assert.equal(step({ catalog, entry }).completed, 2);
});
test("Continuation across courses requires the server's advance action", () => {
  const a = course("a", 1),
    b = course("b", 2);
  const catalog = [a, b];
  a.phase = "LEARNING";
  a.pathComplete = a.lessons[0].completed = true;
  assert.equal(step({ catalog, entry }).lesson, undefined);
  const direct = { courseId: "b", courseSlug: "b", lessonId: "2.0", id: "b0", status: "ready" as const };
  const state = step({ catalog, entry: { ...entry, direct } });
  assert.equal(state.lesson?.id, "b0");
  assert.equal(state.done, false);
  assert.equal(academyUrl("technical", "fa", "open"), "/dashboard/academy?course=technical&lang=fa&open=1");
});
