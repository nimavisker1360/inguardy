import { z } from "zod";

type Range = [number, number];

export const playbackInput = z.object({
  kind: z.enum(["start", "sample", "pause", "seek", "end"]),
  playbackId: z.uuid(),
  sequence: z.number().int().min(0).max(1000000),
  positionMs: z.number().int().min(0).max(4 * 60 * 60 * 1000 + 1000),
});

export type PlaybackInput = z.infer<typeof playbackInput>;

export type PlaybackState = {
  ranges: Range[];
  resumeMs: number;
  ended: boolean;
  playbackId: string | null;
  playbackSequence: number;
  playbackPosition: number;
  playbackAt: Date | null;
  playbackCreditMs: number;
};

export const emptyPlayback: PlaybackState = {
  ranges: [],
  resumeMs: 0,
  ended: false,
  playbackId: null,
  playbackSequence: 0,
  playbackPosition: 0,
  playbackAt: null,
  playbackCreditMs: 700,
};

export function readRanges(value: unknown): Range[] {
  return Array.isArray(value) ? value.filter((item): item is Range =>
    Array.isArray(item) && item.length === 2 &&
    Number.isSafeInteger(item[0]) && Number.isSafeInteger(item[1]) &&
    item[0] >= 0 && item[1] > item[0]
  ) : [];
}

function cover(ranges: Range[], start: number, end: number): Range[] {
  const merged: Range[] = [];
  for (const [from, to] of [...ranges, [start, end] as Range].sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && from <= previous[1]) previous[1] = Math.max(previous[1], to);
    else merged.push([from, to]);
  }

  // Bound document size without crediting gaps between ranges.
  if (merged.length <= 512) return merged;
  return merged.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 512).sort((a, b) => a[0] - b[0]);
}

export function watchedPercent(ranges: Range[], durationMs: number) {
  const covered = ranges.reduce((total, [from, to]) => total + Math.max(0, Math.min(to, durationMs) - from), 0);
  return Math.min(100, Math.floor(covered * 100 / durationMs));
}

export function advancePlayback(
  state: PlaybackState,
  input: PlaybackInput,
  durationMs: number,
  now: Date,
): PlaybackState | null {
  if (input.positionMs > durationMs + 250) return null;
  let position = Math.min(durationMs, input.positionMs);
  const edgeRounding = Math.min(30, Math.floor(durationMs / 100));
  if (input.kind === "start" && position <= edgeRounding) position = 0;
  if (input.kind === "end" && durationMs - position <= edgeRounding) position = durationMs;

  if (input.kind === "start") {
    if (input.sequence !== 0 || input.playbackId === state.playbackId) return null;
    return {
      ...state,
      resumeMs: position,
      playbackId: input.playbackId,
      playbackSequence: 0,
      playbackPosition: position,
      playbackAt: now,
    };
  }

  if (input.playbackId !== state.playbackId || input.sequence !== state.playbackSequence + 1) return null;

  const next = { ...state, resumeMs: position, playbackSequence: input.sequence };
  if (input.kind === "seek") {
    return { ...next, playbackAt: null };
  }
  if (!state.playbackAt) return null;

  const elapsed = now.getTime() - state.playbackAt.getTime();
  const distance = position - state.playbackPosition;
  // Carry jitter allowance across starts so restarting cannot mint extra credit.
  const jitterLimit = Math.min(700, Math.floor(durationMs / 10));
  const balance = Math.min(state.playbackCreditMs, jitterLimit) + elapsed - distance;
  const withinPlaybackClock = elapsed >= 0 && elapsed <= 9000 && distance >= 0 && balance >= 0;

  if (!withinPlaybackClock) {
    // Stale reports and discontinuities establish no watched range or end.
    return {
      ...next,
      playbackPosition: position,
      playbackAt: input.kind === "sample" ? now : null,
    };
  }

  const endTolerance = Math.min(200, Math.floor(durationMs / 20));
  const terminal = input.kind === "end" && position >= durationMs - endTolerance &&
    (distance > 0 || state.ranges.some(([from, to]) => from < position && to >= position));
  return {
    ...next,
    ranges: distance > 0 ? cover(state.ranges, state.playbackPosition, position) : state.ranges,
    ended: state.ended || terminal,
    playbackPosition: position,
    playbackAt: input.kind === "sample" ? now : null,
    playbackCreditMs: Math.min(jitterLimit, balance),
  };
}
