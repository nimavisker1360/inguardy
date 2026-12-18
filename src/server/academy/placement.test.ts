import { test } from "node:test";
import assert from "node:assert/strict";
import { scope, validateForm, bankSchema } from "@/lib/academy/placement";
import { importForm, exportForm, scoreForm, prepareQuestions, FormError } from "./placement-form";
import { checkRoutes, resolveTarget, type Curriculum } from "./placement-targets";

function fixture() {
  const identity = { locale: "en", version: 1, bankId: "fixture" };
  const questions = Array.from({ length: 20 }, (_, i) => ({
    id: "q" + i,
    category: i < 4 ? "risk" : "group" + Math.floor(i / 4),
    prompt: "Sample " + i,
    options: ["a", "b", "c", "d"].map((id) => ({ id, text: id.toUpperCase() })),
  }));
  const answers = questions.map((q) => ({
    questionId: q.id,
    correctIndex: 1,
    correctOptionId: "b",
    explanation: "private note",
  }));
  const ranges = ["1.1", "2.0", "3.1", "4.1", "5.1"].map((lessonId, i) => ({
    lessonId,
    level: "Level " + i,
    minCorrect: [0, 8, 12, 15, 18][i],
    maxCorrect: [7, 11, 14, 17, 20][i],
    courseSlug: scope[i ? 1 : 0],
  }));
  return {
    questions: { ...identity, questions },
    keys: { ...identity, answers },
    rules: {
      ...identity,
      mode: "OPTIONAL",
      pointsPerQuestion: 1,
      questionsPerCategory: 4,
      minRiskCorrectToSkipFoundations: 3,
      ranges,
    },
  };
}
test("no fallback for a missing slug, missing lesson, unpublished module or invalid prerequisite", () => {
  const form = importForm(fixture());
  assert.equal(checkRoutes(form, []).errors.length, 5);
  const target = form.ranges[1];
  const moduleRow = { published: false, prerequisite: null as number | null };
  const courses: Curriculum = [
    {
      slug: scope[1],
      id: "technical",
      status: "PUBLISHED",
      access: ["FREE"],
      grants: [],
      placementPolicy: "OPTIONAL",
      lessons: [
        {
          sourceId: "2.1",
          id: "lesson",
          moduleNumber: 2,
          position: 1,
          module: moduleRow,
          published: true,
          liveVersionId: null,
          versions: [],
        },
      ],
    },
  ];
  assert.equal(resolveTarget(courses, target).status, "missing");
  courses[0].lessons[0].sourceId = "2.0";
  assert.equal(resolveTarget(courses, target).status, "unpublished");
  moduleRow.published = true;
  moduleRow.prerequisite = 2;
  assert.equal(resolveTarget(courses, target).status, "prerequisite");
  moduleRow.prerequisite = null;
  assert.equal(resolveTarget(courses, target).status, "unpublished");
});
test("every raw placement score, all boundaries and category override", () => {
  const form = importForm(fixture());
  for (let n = 0; n <= 20; n++) {
    const result = scoreForm(
      form,
      form.questions.map((q, i) => ({ questionId: q.id, optionId: i < n ? "b" : "c" })),
    );
    assert.equal(result.raw, n);
    assert.equal(
      result.lessonId,
      n <= 7 ? "1.1" : n <= 11 ? "2.0" : n <= 14 ? "3.1" : n <= 17 ? "4.1" : "5.1",
    );
  }
  for (const risk of [2, 3]) {
    const result = scoreForm(
      form,
      form.questions.map((q, i) => ({ questionId: q.id, optionId: i < risk || i >= 4 ? "b" : "a" })),
    );
    assert.equal(result.raw, 16 + risk);
    assert.equal(result.lessonId, risk === 2 ? "1.1" : "5.1");
    assert.equal(result.unmet.length, risk === 2 ? 1 : 0);
  }
  assert.throws(() => scoreForm(form, []), /answerAll/);
});
test("reject malformed identities, options, IDs and original index, independent of key row order", () => {
  const mutations: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => (f.keys.bankId = "other"),
    (f) => (f.rules.locale = "fa"),
    (f) => f.keys.version++,
    (f) => f.keys.answers.pop(),
    (f) => f.keys.answers.push(f.keys.answers[0]),
    (f) => (f.keys.answers[0].questionId = "extra"),
    (f) => f.keys.answers[0].correctIndex++,
    (f) => (f.keys.answers[0].correctOptionId = "absent"),
    (f) => f.questions.questions[0].options.reverse(),
    (f) => (f.questions.questions[0].options[0].id = "b"),
    (f) => (f.questions.questions[0].options[0].text = " B "),
    (f) => (f.questions.questions[0].options[0].text = " "),
    (f) => (f.questions.questions[0].id = "q1"),
    (f) => f.questions.questions[0].options.pop(),
    (f) => f.rules.ranges[0].maxCorrect++,
    (f) => f.rules.ranges[1].minCorrect++,
    (f) => (f.rules.minRiskCorrectToSkipFoundations = 5),
    (f) => (f.rules.ranges[1].courseSlug = "other" as (typeof scope)[0]),
  ];
  for (const mutate of mutations) {
    const f = fixture();
    mutate(f);
    assert.throws(() => importForm(f), FormError);
  }
  const f = fixture();
  f.keys.answers.reverse();
  const form = importForm(f);
  form.questions[0].options.reverse();
  assert.equal(bankSchema.safeParse(form).success, true);
  assert.equal(
    (exportForm(form, true) as { answers: { correctIndex: number }[] }).answers[0].correctIndex,
    2,
  );
  for (const list of [prepareQuestions(form), exportForm(form, false)])
    assert.doesNotMatch(JSON.stringify(list), /correctIndex|correctOptionId|explanation|private note/);
});
test("archived rows stay out of tests, changed length needs new ranges and minimums", () => {
  const form = importForm(fixture());
  form.questions.slice(0, 4).forEach((q) => {
    q.active = false;
    q.selected = false;
  });
  assert.equal(prepareQuestions(form).length, 16);
  assert.ok(validateForm(form).length);
  form.ranges.pop();
  form.ranges[3].maxCorrect = 16;
  form.minimums = [];
  assert.deepEqual(validateForm(form), []);
});
