import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { matchAnswers, normalizeQuiz } from "@/lib/academy/package";
import { automatic, defaults } from "@/lib/academy/publication";
import { reviewStatus, validateLesson, type Candidate } from "./validation";
import { validateCover } from "./version-media";
import { publicQuestions } from "./rules";
import { inspectDocuments } from "./import";
import { sourceFiles } from "@/lib/academy/production";
const quiz = ["q1", "q2"].map((id) => ({
  id,
  prompt: "Test",
  options: ["a", "b", "c", "d"].map((id) => ({ id, text: id })),
}));
test("Option IDs and shuffled private keys match without leaking answers", () => {
  const q = normalizeQuiz(quiz);
  const a = [
    { questionId: "q2", correctOptionId: "d" },
    { questionId: "q1", correctOptionId: "b", explanation: "Private explanation" },
  ];
  const result = matchAnswers(q, a);
  assert.deepEqual(
    result.map((x) => x.correctIndex),
    [1, 3],
  );
  assert.equal(result[0].explanation.en, "Private explanation");
  assert.doesNotMatch(JSON.stringify(publicQuestions(result)), /correct|explanation|optionIds|Private/i);
  assert.throws(() => matchAnswers(q, [0, 1]));
  assert.throws(() => matchAnswers(q, [a[0], a[0]]));
  assert.throws(() => matchAnswers(q, [a[0], { ...a[1], correctOptionId: "missing" }]));
  assert.throws(() => normalizeQuiz([quiz[0], quiz[0]]));
  assert.throws(() => normalizeQuiz([{ ...quiz[0], correctIndex: 0 }]));
});
test("Published order aliases keep the exact lesson ID", () => {
  const { rows } = inspectDocuments({
    [sourceFiles[0]]: JSON.stringify({
      rows: [{ id: "3.10", moduleId: "3", moduleTitle: "Liquidity", status: "ready", nextLessonId: null }],
    }),
  });
  assert.equal(rows[0].lessonId, "3.10");
  assert.equal(rows[0].sourceStatus, "READY");
  assert.equal(rows[0].moduleTitle, "Liquidity");
});
test("A review exemption does not approve or override rejection", () => {
  const settings = { ...defaults, mode: "AUTOMATIC_AFTER_VALIDATION" as const, enabled: true, manual: false };
  assert.equal(automatic(settings, false), false);
  assert.equal(automatic(settings, true), true);
  assert.equal(
    reviewStatus({ review: null, reviewState: "NOT_REVIEWED" }, settings),
    "MANUAL_REVIEW_NOT_REQUIRED",
  );
  assert.equal(
    reviewStatus({ review: null, reviewState: "MANUALLY_REJECTED" }, settings),
    "MANUALLY_REJECTED",
  );
  assert.equal(
    reviewStatus(
      { review: null, reviewState: "MANUAL_REVIEW_NOT_REQUIRED" },
      { ...settings, mode: "AUTOMATIC_AFTER_MANUAL_REVIEW" },
    ),
    "NOT_REVIEWED",
  );
});
test("Required quiz and answer key cannot be disabled by publishing settings", () => {
  const v = {
    lesson: { questions: [], completion: "VIDEO_AND_QUIZ", titleEn: "Example", quizSize: 5, passPercent: 80 },
  } as unknown as Candidate;
  const { errors } = validateLesson(v, { ...defaults, transcript: true });
  assert.match(errors.join(), /Missing answer key/);
  assert.match(errors.join(), /Invalid quiz/);
  assert.match(errors.join(), /Missing transcript/);
});
test("JPEG and PNG decode and truncated images fail", async () => {
  const img = sharp({ create: { width: 150, height: 90, channels: 3, background: "blue" } });
  const jpg = await img.jpeg({ progressive: true }).toBuffer();
  assert.equal(await validateCover(jpg), "jpg");
  assert.equal(await validateCover(await img.png().toBuffer()), "png");
  await assert.rejects(validateCover(jpg.subarray(0, 30)));
});
