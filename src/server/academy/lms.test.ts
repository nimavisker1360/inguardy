import test from "node:test";
import assert from "node:assert/strict";
import { convertSrt, captionDuration } from "./version-media";
import { packageFile, publicQuiz } from "@/lib/academy/package";
import { grade, publicQuestions } from "./rules";
import { eligible } from "./catalog";
import { mediaEntry } from "./hls";
const text = { en: "Option", fa: "" };
const question = { prompt: text, options: [text, text, text, text], correctIndex: 1, explanation: text };
test("Keep lesson numbers as strings and reject traversal and unknown files", () => {
  assert.deepEqual(packageFile("Inguardy-Lesson-10-10-Reading-Price-English.mp4", 100), {
    id: "10.10",
    title: "Reading Price",
    kind: "video",
    lang: "en",
  });
  assert.equal(packageFile("Inguardy-Module-5-Index.json", 10).kind, "index");
  assert.equal(packageFile("Lesson-2-0-Answer-Key.json", 10).kind, "key");
  for (const name of ["../Lesson-2-1.mov", "C:/Lesson-1-2.mp4", "Lesson-3-1.exe", "a/../../Lesson-3-1.vtt"])
    assert.throws(() => packageFile(name, 1));
  assert.throws(() => packageFile("Lesson-3-1.mp4", 2 ** 31));
});
test("SRT conversion preserves text and verifies cue order", () => {
  const vtt = convertSrt(Buffer.from("1\r\n00:00:01,000 --> 00:00:01,500\r\nhello,123"));
  assert.equal(captionDuration(vtt), 1500);
  assert.match(vtt.toString(), /hello,123/);
  assert.throws(() => convertSrt(Buffer.from("00:00:02,000 --> 00:00:01,500\nBad")));
});
test("Private answers never appear in questions and grading respects weights", () => {
  assert.equal(publicQuiz.safeParse([question]).success, false);
  assert.deepEqual(publicQuestions([question]), [{ prompt: text, options: question.options }]);
  assert.equal(grade([question, { ...question, weight: 4 }], [0, 1])?.score, 80);
});
test("Plan expiry, trial, free, grant, draft and archive checks", () => {
  const user = { email: "student@example.invalid", admin: false, plans: [] };
  const course = { status: "PUBLISHED", access: ["ACTIVE"], grants: [] };
  assert.equal(eligible(course, user), false);
  assert.equal(eligible({ ...course, access: ["FREE"] }, user), true);
  assert.equal(eligible({ ...course, grants: [user.email] }, user), true);
  const trial = { ...user, plans: [{ slug: "intro", isTrial: true }] };
  assert.equal(eligible({ ...course, access: ["PAID"] }, trial), false);
  assert.equal(eligible({ ...course, access: ["plan:intro"] }, trial), true);
  for (const status of ["DRAFT", "ARCHIVED"]) assert.equal(eligible({ ...course, status }, trial), false);
});
test("Full Path sandbox only covers the two published active-access courses", () => {
  const learner = { email: "learner@example.invalid", admin: false, plans: [] };
  const tester = { ...learner, sandboxFullPath: true };
  for (const slug of ["foundations-of-trading", "inguardy-technical-analysis"]) {
    const course = { slug, status: "PUBLISHED", access: ["ACTIVE"], grants: [] };
    assert.equal(eligible(course, learner), false);
    assert.equal(eligible(course, tester), true);
    assert.equal(eligible({ ...course, status: "DRAFT" }, tester), false);
    assert.equal(eligible({ ...course, status: "ARCHIVED" }, tester), false);
    assert.equal(eligible({ ...course, access: ["PAID"] }, tester), false);
    assert.equal(eligible({ ...course, slug: "private" }, tester), false);
    assert.equal(eligible({ ...course, slug: null }, tester), false);
  }
});
test("Fourth HLS rendition uses the same restricted segment window", () => {
  const hls = {
    directory: "hls-a",
    variants: Array(4).fill({ width: 1920, height: 1080, bandwidth: 4500000, segments: Array(12).fill(4) }),
  };
  assert.deepEqual(mediaEntry(hls, "v3-00008.ts", 0), { ahead: true });
  assert.equal(mediaEntry(hls, "v3-00008.ts", 4000)?.file, "v3-00008.ts");
});
