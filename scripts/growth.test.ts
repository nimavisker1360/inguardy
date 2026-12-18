import { test } from "node:test";
import assert from "node:assert/strict";
import { allowed, optionsFor } from "../src/lib/entitlements";
import { routeFeatures } from "../src/server/entitlements/routes";
import {
  badges,
  changes,
  phase,
  priorities,
  schedule,
  shouldRemind,
  tracks,
  utc,
  type Metrics,
  type Plan,
} from "../src/lib/growth";
const m: Metrics = {
  score: null,
  compliance: null,
  reviewed: 0,
  trades: 0,
  lifetime: false,
  critical: null,
  risk: 0,
  breaches: 0,
  psych: 0,
  checklist: null,
  checks: 0,
  dna: [],
  experience: null,
  placement: null,
  gap: null,
  lessons: 0,
  quizzes: 0,
  policy: 1,
  coach: null,
};
const p: Plan = {
  id: "test",
  version: 1,
  startedAt: "2026-01-01",
  paused: false,
  focus: "risk",
  reminder: "off",
  baseline: m,
  entries: [],
  schedule: schedule(m, "risk"),
};
test("Growth requires Full Path for page and API, including all four periods", () => {
  for (const d of [30, 90, 180, 365]) {
    assert.ok(
      optionsFor("FULL_PATH_" + d + "D", "improvement").includes("included"),
    );
    assert.deepEqual(optionsFor("COACH_" + d + "D", "improvement"), [
      "disabled",
    ]);
  }
  assert.deepEqual(optionsFor("FREE", "improvement"), ["disabled"]);
  for (const prefix of ["", "/api"])
    assert.deepEqual(
      routeFeatures(prefix + "/dashboard/growth-plan", new URLSearchParams()),
      ["improvement"],
    );
  assert.ok(
    allowed(
      { ...Object.create(null), improvement: { mode: "included" } },
      "improvement",
    ),
  );
});
test("All tracks give 30 paper-compatible tasks and the required reviews", () => {
  for (const k of tracks) {
    const tasks = schedule(m, k);
    assert.equal(tasks.length, 30);
    assert.deepEqual(
      tasks.flatMap((t, i) => (t.kind === "review" ? [i + 1] : [])),
      [7, 14, 21, 28, 29, 30],
    );
    for (const i of [3, 6, 10, 13, 17, 20, 24, 27])
      assert.equal(tasks[i - 1].kind, k);
    assert.equal(new Set(tasks.map((t) => t.prompt)).size, 30);
    assert.ok(tasks.every((t) => t.prompt.length > 15));
  }
});
test("Priorities use real signals and never impute an unobserved score", () => {
  assert.equal(priorities(m)[0].focus, "learning");
  const active = { ...m, lifetime: true };
  assert.equal(
    priorities({ ...active, experience: "under6m" })[0].focus,
    "learning",
  );
  assert.equal(priorities({ ...active, risk: 1 })[0].focus, "risk");
  assert.equal(priorities({ ...active, trades: 1 })[0].focus, "psychology");
  assert.equal(
    priorities({ ...active, checks: 2, checklist: 60 })[0].focus,
    "checklist",
  );
  assert.equal(priorities({ ...active, dna: ["T"] })[0].focus, "strategy");
  assert.equal(
    priorities({ ...active, coach: "POSITION_SIZE" })[0].focus,
    "risk",
  );
  assert.equal(
    priorities({ ...active, gap: "Foundations" })[0].focus,
    "learning",
  );
  assert.equal(priorities(active, p)[0].focus, "journal");
  assert.deepEqual(changes(m, { ...m, score: 70 }), []);
  assert.deepEqual(
    changes({ ...m, score: 60 }, { ...m, policy: 2, score: 90 }),
    [],
  );
  assert.equal(
    changes({ ...m, score: 50 }, { ...m, score: 60, lessons: 2 }).length,
    2,
  );
});
test("Time, pause and achievements never reward trading volume or missing days", () => {
  const today = utc(new Date("2026-02-02T23:59:59Z"));
  assert.equal(phase(p, today).day, 1);
  assert.deepEqual(badges(p), []);
  const entered = {
    ...p,
    entries: [
      { at: today, date: today, source: "Written exercise", metrics: m },
    ],
  };
  assert.ok(phase(entered, today).waiting);
  assert.equal(phase(entered, "2026-05-01").day, 2);
  assert.ok(!phase({ ...entered, paused: true }, "2026-05-01").available);
  assert.equal(badges(entered).length, 1);
  const done = { ...p, entries: Array(30).fill(entered.entries[0]) };
  assert.ok(!phase(done, today).available);
  assert.equal(badges(done).length, 4);
});
test("Dashboard reminders are opt-in and respect pauses and completed days", () => {
  const d = "2026-03-04";
  assert.ok(shouldRemind(false, "daily", 4, null, d));
  assert.ok(shouldRemind(false, "weekly", 6, null, d));
  assert.ok(!shouldRemind(false, "weekly", 7, null, d));
  assert.ok(!shouldRemind(false, "off", 6, null, d));
  assert.ok(!shouldRemind(false, "daily", 30, null, d));
  assert.ok(!shouldRemind(true, "daily", 6, null, d));
  assert.ok(!shouldRemind(false, "daily", 6, d, d));
});
