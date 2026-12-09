import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { parseMediaRange } from "./media";
import { advancePlayback, emptyPlayback, watchedPercent, type PlaybackInput, type PlaybackState } from "./playback";

const duration = 10000;

function report(state: PlaybackState, playbackId: string, kind: PlaybackInput["kind"], sequence: number, positionMs: number, clock: number) {
  const next = advancePlayback(state, { kind, playbackId, sequence, positionMs }, duration, new Date(clock));
  assert.ok(next);
  return next;
}

test("seeking to the end and reporting it credits no watching", () => {
  const id = randomUUID();
  const newState = report(emptyPlayback, id, "start", 0, 0, 0);
  const jumped = report(newState, id, "end", 1, duration, 100);
  assert.deepEqual(jumped.ranges, []);
  assert.equal(jumped.ended, false);

  const sought = report(newState, id, "seek", 1, duration, 100);
  const tail = randomUUID();
  const restarted = report(sought, tail, "start", 0, duration, 200);
  const ended = report(restarted, tail, "end", 1, duration, 400);
  assert.equal(ended.ended, false);
  assert.equal(watchedPercent(ended.ranges, duration), 0);
});

test("the union of separate ranges grows after resuming and overlaps count once", () => {
  const first = randomUUID();
  const second = randomUUID();
  let state = report(emptyPlayback, first, "start", 0, 0, 1000);
  state = report(state, first, "pause", 1, 5000, 6000);
  assert.equal(state.resumeMs, 5000);
  state = report(state, second, "start", 0, 3000, 6500);
  state = report(state, second, "sample", 1, 9000, 12500);
  assert.equal(watchedPercent(state.ranges, duration), 90);
  assert.equal(state.ended, false);
  state = report(state, second, "end", 2, 10000, 13500);
  assert.deepEqual(state.ranges, [[0, 10000]]);
  assert.ok(state.ended);
});

test("a valid ending with missing intervals is recorded without crediting the missing intervals", () => {
  const first = randomUUID();
  const second = randomUUID();
  let state = report(emptyPlayback, first, "start", 0, 0, 0);
  state = report(state, first, "pause", 1, 3000, 3000);
  state = report(state, second, "start", 0, 8000, 3500);
  state = report(state, second, "end", 1, 10000, 5500);
  assert.ok(state.ended);
  assert.equal(watchedPercent(state.ranges, duration), 50);
});

test("old playback leases, duplicate samples and stale intervals cannot increase coverage", () => {
  const first = randomUUID();
  const second = randomUUID();
  let state = report(emptyPlayback, first, "start", 0, 0, 0);
  state = report(state, first, "sample", 1, 1000, 1000);
  const receive = (id: string, sequence: number) =>
    advancePlayback(state, { kind: "sample", playbackId: id, sequence, positionMs: 2000 }, duration, new Date(2000));
  assert.equal(receive(first, 1), null);
  state = report(state, second, "start", 0, 1000, 1100);
  assert.equal(receive(first, 2), null);
  state = report(state, second, "end", 1, duration, 20000);
  assert.deepEqual(state.ranges, [[0, 1000]]);
  assert.equal(state.ended, false);
});

test("restarting playback does not replenish clock jitter credit", () => {
  const first = randomUUID();
  const second = randomUUID();
  let state = report(emptyPlayback, first, "start", 0, 0, 0);
  state = report(state, first, "pause", 1, 700, 0);
  state = report(state, second, "start", 0, 700, 0);
  state = report(state, second, "sample", 1, 1400, 0);
  assert.deepEqual(state.ranges, [[0, 700]]);
});

test("clock tolerance cannot instantly credit an entire short clip", () => {
  const playbackId = randomUUID();
  const state = advancePlayback(emptyPlayback, { kind: "start", playbackId, sequence: 0, positionMs: 0 }, 250, new Date(0));
  assert.ok(state);
  const jumped = advancePlayback(state, { kind: "end", playbackId, sequence: 1, positionMs: 250 }, 250, new Date(10));
  assert.ok(jumped);
  assert.equal(watchedPercent(jumped.ranges, 250), 0);
  assert.equal(jumped.ended, false);
});

test("private media implements regular, suffix and open-ended ranges", () => {
  assert.deepEqual(parseMediaRange("bytes=5-9", 10), { start: 5, end: 9 });
  assert.deepEqual(parseMediaRange("bytes=-4", 10), { start: 6, end: 9 });
  assert.deepEqual(parseMediaRange("bytes=6-", 10), { start: 6, end: 9 });
  assert.deepEqual(parseMediaRange("bytes=6-90", 10), { start: 6, end: 9 });
  assert.equal(parseMediaRange("bytes=10-", 10), null);
  assert.equal(parseMediaRange("bytes=-0", 10), null);
  assert.equal(parseMediaRange("bytes=0-1,3-4", 10), null);
});
