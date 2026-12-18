import type { LessonQuestion } from "@/lib/academy/content";
import { placementSchema } from "@/lib/academy/production";
import { z } from "zod";

export const playbackReportSchema = z.object({
  sequence: z.number().int().positive().max(1000000),
  positionMs: z.number().int().min(0).max(14400250),
  kind: z.enum(["playing", "sample", "pause", "buffer", "end"]),
});
export type PlaybackReport = z.infer<typeof playbackReportSchema>;
type Clock = {
  sequence: number;
  positionMs: number;
  contiguousMs: number;
  sampleAt: Date | null;
  jitterMs: number;
  completedAt: Date | null;
};

export const endToleranceMs = 200;
export const bufferWindowMs = 28000;
export const leaseMs = 90000;
const maxHeartbeatGapMs = 8500;
const maxReportWaitMs = 750;

export function resumePlaybackAt(
  clock: Pick<Clock, "positionMs" | "contiguousMs" | "completedAt"> | null,
  durationMs: number,
  lessonCompleted: boolean,
) {
  if (!clock) return 0;
  if (lessonCompleted || clock.completedAt) {
    const tolerance = Math.min(endToleranceMs, Math.floor(durationMs / 20));
    return clock.positionMs >= durationMs - tolerance ? 0 : clock.positionMs;
  }
  return Math.min(clock.contiguousMs, durationMs - 1);
}

export function reportWait(clock: Clock, report: PlaybackReport, durationMs: number, now: Date) {
  if (!clock.sampleAt || report.kind === "playing" || report.sequence !== clock.sequence + 1) return 0;
  const elapsed = now.getTime() - clock.sampleAt.getTime();
  const delta = Math.min(report.positionMs, durationMs) - clock.positionMs;
  const wait = delta - elapsed - clock.jitterMs;
  return elapsed >= 0 && elapsed < maxHeartbeatGapMs && wait > 0 && wait <= maxReportWaitMs ? wait : 0;
}

export function validateRanges(
  ranges: z.infer<typeof placementSchema>["ranges"],
  lessonIds: ReadonlySet<string>,
) {
  let expected = 0;
  for (const { min, max, lessonId } of [...ranges].sort((a, b) => a.min - b.min)) {
    if (min !== expected || max < min || !lessonIds.has(lessonId)) return false;
    expected = max + 1;
  }
  return expected === 101;
}

export function grade(questions: LessonQuestion[], answers: number[]) {
  if (!questions.length || questions.length !== answers.length) return null;
  const correct = questions.reduce(
    (sum, question, i) => sum + Number(question.correctIndex === answers[i]),
    0,
  );
  const weight = questions.reduce((sum, q) => sum + (q.weight ?? 1), 0);
  const earned = questions.reduce(
    (sum, q, i) => sum + (answers[i] === q.correctIndex ? (q.weight ?? 1) : 0),
    0,
  );
  return { correct, score: Math.floor((earned * 100) / weight) };
}

export function advanceClock(
  clock: Clock,
  report: PlaybackReport,
  durationMs: number,
  now: Date,
): Clock | null {
  if (report.sequence !== clock.sequence + 1 || report.positionMs > durationMs + endToleranceMs) return null;
  const positionMs = Math.min(report.positionMs, durationMs);
  const delta = positionMs - clock.positionMs;
  if (report.kind === "playing") {
    if (clock.sampleAt || Math.abs(delta) > 50) return null;
    return {
      sequence: report.sequence,
      positionMs: clock.positionMs,
      contiguousMs: clock.contiguousMs,
      completedAt: clock.completedAt,
      jitterMs: clock.jitterMs,
      sampleAt: now,
    };
  }
  if (!clock.sampleAt) return null;
  const elapsed = now.getTime() - clock.sampleAt.getTime();
  const jitterUsed = Math.max(0, delta - elapsed);
  if (elapsed < 0 || elapsed > maxHeartbeatGapMs || delta < 0 || jitterUsed > clock.jitterMs) return null;

  const contiguousMs = Math.max(clock.contiguousMs, positionMs);
  const atEnd = durationMs - contiguousMs <= Math.min(endToleranceMs, Math.floor(durationMs / 20));
  const completedAt = clock.completedAt ?? (report.kind === "end" && atEnd && contiguousMs > 0 ? now : null);
  return {
    sequence: report.sequence,
    positionMs,
    contiguousMs,
    completedAt,
    sampleAt: report.kind === "sample" ? now : null,
    jitterMs:
      delta > 0 && report.kind === "sample"
        ? Math.min(200, clock.jitterMs + elapsed - delta)
        : clock.jitterMs - jitterUsed,
  };
}

export function segmentAllowed(startMs: number, contiguousMs: number) {
  return startMs <= contiguousMs + bufferWindowMs;
}

export function publicQuestions(questions: LessonQuestion[]) {
  return questions.map(({ prompt, options }) => ({ prompt, options }));
}

export function learnerAccess(access?: string | null): "OPEN" | "EXEMPT" | "LOCKED" {
  return access === "OPEN" || access === "EXEMPT" ? access : "LOCKED";
}
