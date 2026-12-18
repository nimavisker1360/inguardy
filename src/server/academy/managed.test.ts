import assert from "node:assert/strict";
import test from "node:test";
import { sourceFiles, productionSchema, emptyProduction } from "@/lib/academy/production";
import { compareTranscript, extractArticles, inspectDocuments } from "./import";
import { mediaEntry } from "./hls";
import { validLease } from "./managed";
import {
  advanceClock,
  grade,
  reportWait,
  resumePlaybackAt,
  validateRanges,
  type PlaybackReport,
} from "./rules";

const start = new Date("2026-01-01T12:00:00.000Z");
const clock = {
  positionMs: 0,
  contiguousMs: 0,
  completedAt: null,
  sequence: 0,
  sampleAt: null,
  jitterMs: 200,
};
const tick = (report: PlaybackReport["kind"], sequence: number, positionMs: number): PlaybackReport => ({
  kind: report,
  sequence,
  positionMs,
});
const at = (ms: number) => new Date(start.getTime() + ms);
const duration = 3800;
const question = {
  prompt: { en: "Question", fa: "" },
  options: Array(4).fill({ en: "Choice", fa: "" }),
  correctIndex: 0,
  explanation: { en: "", fa: "" },
};

test("HTML is treated as inert text, ordered by article, and 3.2 checks all ten sections", () => {
  const html = Array.from(
    { length: 10 },
    (_, index) =>
      "<article><h2>Part " +
      (index + 1) +
      '</h2><p>Word &amp; phrase</p><script>secret</script><img src="https://example.invalid"></article>',
  ).join("");
  const markdown =
    "# Transcript\n\n" +
    Array.from({ length: 10 }, (_, index) => "## Part " + (index + 1) + "\n\nWord & phrase").join("\n");
  const articles = extractArticles(html);
  assert.equal(articles.length, 10);
  assert.deepEqual(articles[0], { title: "Part 1", text: "Word & phrase" });
  assert.deepEqual(compareTranscript(articles, markdown), []);
  const report = inspectDocuments({
    [sourceFiles[4]]: html,
    [sourceFiles[5]]: markdown.replace("phrase", "difference"),
  });
  assert.equal(report.differences?.length, 1);
  assert.equal(report.missing.length, 4);
  assert.equal(report.nextProductionLessonId, null);
  assert.equal(inspectDocuments({}).missing.length, 6);
});

test("placement covers 0–100 once including exact interval edges and only this course", () => {
  const ids = new Set(["2.1", "3.7"]);
  const ranges = [
    { min: 0, max: 79, lessonId: "2.1" },
    { min: 80, max: 100, lessonId: "3.7" },
  ];
  assert.equal(validateRanges(ranges, ids), true);
  for (const bad of [
    [{ ...ranges[0], min: 1 }, ranges[1]],
    [ranges[0], { ...ranges[1], min: 79 }],
    [ranges[0], { ...ranges[1], min: 81 }],
    [ranges[0], { ...ranges[1], lessonId: "1.1" }],
  ])
    assert.equal(validateRanges(bad, ids), false);
});

test("clock rejects ended alone, replayed sequence, seek, speed and a stalled wall clock", () => {
  assert.equal(advanceClock(clock, tick("end", 1, duration), duration, at(5000)), null);
  assert.equal(advanceClock(clock, tick("playing", 1, 500), duration, start), null);
  const playing = advanceClock(clock, tick("playing", 1, 0), duration, start)!;
  assert.equal(advanceClock(playing, tick("playing", 1, 0), duration, at(2000)), null);
  assert.equal(advanceClock(playing, tick("sample", 2, 2200), duration, at(1000)), null);
  assert.equal(advanceClock(playing, tick("sample", 2, duration), duration, at(9000)), null);
  assert.equal(advanceClock(playing, tick("end", 2, duration), duration, at(1000)), null);
});

test("clock stops credit during buffer, pause and disconnect, and resumes at the verified position", () => {
  const playing = advanceClock(clock, tick("playing", 1, 0), duration, start)!;
  const buffered = advanceClock(playing, tick("buffer", 2, 1000), duration, at(1020))!;
  assert.equal(buffered.contiguousMs, 1000);
  assert.equal(advanceClock(buffered, tick("sample", 3, 2000), duration, at(10000)), null);
  const resumes = advanceClock(buffered, tick("playing", 3, 1000), duration, at(10000))!;
  const paused = advanceClock(resumes, tick("pause", 4, 2000), duration, at(11000))!;
  assert.equal(paused.contiguousMs, 2000);
  const resumedAfterRefresh = advanceClock(
    { ...paused, sequence: 0 },
    tick("playing", 1, 2000),
    duration,
    at(30000),
  )!;
  const nearButShort = advanceClock(resumedAfterRefresh, tick("end", 2, 3500), duration, at(31800))!;
  assert.equal(nearButShort.completedAt, null);
  const ended = advanceClock(resumedAfterRefresh, tick("end", 2, 3670), duration, at(31800))!;
  assert.ok(ended.completedAt);
});

test("a slightly early heartbeat can wait for elapsed server time but a jump cannot", () => {
  const playing = advanceClock(clock, tick("playing", 1, 0), duration, start)!;
  const sample = tick("sample", 2, 2000);
  assert.equal(advanceClock(playing, sample, duration, at(1600)), null);
  assert.equal(reportWait(playing, sample, duration, at(1600)), 200);
  assert.equal(advanceClock(playing, sample, duration, at(1800))?.positionMs, 2000);
  assert.equal(reportWait(playing, tick("end", 2, 3800), duration, at(1000)), 0);
  assert.equal(reportWait(playing, tick("sample", 1, 2000), duration, at(1600)), 0);
});

test("completed lessons replay from zero at the end and resume an interrupted review", () => {
  const finished = { ...clock, completedAt: start, contiguousMs: duration, positionMs: duration };
  assert.equal(resumePlaybackAt(finished, duration, true), 0);
  assert.equal(resumePlaybackAt({ ...finished, positionMs: 1100 }, duration, true), 1100);
  assert.equal(resumePlaybackAt({ ...clock, contiguousMs: 1000 }, duration, false), 1000);
  assert.equal(resumePlaybackAt(null, duration, true), 0);
});

test("keys and manifests are enumerated and future fragments respect the buffer window", () => {
  const hls = {
    directory: "hls-1111",
    variants: [{ width: 640, height: 360, bandwidth: 700000, segments: Array(11).fill(4) }],
  };
  assert.match(mediaEntry(hls, "master.m3u8", 0)?.playlist ?? "", /v0\.m3u8/);
  assert.match(mediaEntry(hls, "v0.m3u8", 0)?.playlist ?? "", /URI="v0.key"/);
  assert.deepEqual(mediaEntry(hls, "v0.key", 0), { file: "v0.key" });
  assert.equal(mediaEntry(hls, "v1.key", 0), null);
  assert.equal(mediaEntry(hls, "original.mp4", 0), null);
  assert.deepEqual(mediaEntry(hls, "v0-00008.ts", 0), { ahead: true });
  assert.deepEqual(mediaEntry(hls, "v0-00008.ts", 4000), { file: "v0-00008.ts" });
});

test("lease expiry, account separation and session separation", () => {
  const lease = { userId: "learner", authSessionId: "primary", expiresAt: at(1000) };
  assert.equal(validLease(lease, "learner", "primary", at(999)), true);
  assert.equal(validLease(lease, "learner", "primary", at(1000)), false);
  assert.equal(validLease(lease, "learner", "secondary", start), false);
  assert.equal(validLease(lease, "other", "primary", start), false);
});

test("grading boundaries 3/5, 4/5 and 5/5", () => {
  const quiz = Array(5).fill(question);
  assert.deepEqual(
    [3, 4, 5].map((count) => grade(quiz, [...Array(count).fill(0), ...Array(5 - count).fill(1)])),
    [
      { correct: 3, score: 60 },
      { correct: 4, score: 80 },
      { correct: 5, score: 100 },
    ],
  );
  assert.equal(grade(quiz, [0]), null);
});

test("chart schema validates OHLC and anchors price levels to a real candle", () => {
  const candles = [
    { open: 10, close: 11, low: 9, high: 13 },
    { open: 11, close: 10, low: 8, high: 12 },
  ];
  assert.ok(
    productionSchema.safeParse({
      ...emptyProduction,
      charts: [{ candles, levels: [{ candle: 1, price: 9 }] }],
    }).success,
  );
  assert.equal(
    productionSchema.safeParse({
      ...emptyProduction,
      charts: [{ candles, levels: [{ candle: 1, price: 13 }] }],
    }).success,
    false,
  );
  assert.equal(
    productionSchema.safeParse({
      ...emptyProduction,
      charts: [{ candles: [{ ...candles[0], high: 10 }, candles[1]], levels: [] }],
    }).success,
    false,
  );
});
