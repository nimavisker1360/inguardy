// Only against a disposable local copy of the QA schema and published catalog.
// Simulate subsequent practice dates by moving ONLY the fixture's saved UTC dates.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import db from "../src/lib/prisma";
import {
  change,
  dashboard,
  growthNav,
  GrowthError,
} from "../src/server/growth";
import { getUserEntitlements } from "../src/server/entitlements";
import { draw } from "../src/server/dna/engine";
import { valid } from "../src/server/dna/validate";
import { reportFor } from "../src/server/dna/report";
import { json } from "../src/server/dna/model";
import { placementLearner } from "../src/server/academy/placement-learner";
import {
  getManagedCourse,
  takeLessonQuiz,
} from "../src/server/academy/managed";
import { snapshotSchema } from "../src/lib/academy/production";
import { type Plan, badges, phase, utc } from "../src/lib/growth";
const day = 86400000;
const start = { action: "start", previous: null, confirm: true };
const ref = (p: Plan) => ({ id: p.id, version: p.version });
const denied = (status: number) => (e: unknown) =>
  e instanceof GrowthError && e.status === status;
const reflect = (p: Plan) => ({
  action: "reflect",
  ...ref(p),
  note:
    "Paper scenario " +
    (p.entries.length + 1) +
    " documented the missing confirmation.",
  next: "I will wait for the checklist before making a decision.",
});
async function user(slug?: string) {
  const u = await db.user.create({
    data: {
      name: "Growth QA",
      email: randomUUID() + "@example.invalid",
      emailVerified: true,
    },
  });
  if (slug) await grant(u.id, slug);
  return u.id;
}
async function grant(userId: string, slug: string) {
  const plan = await db.plan.findUniqueOrThrow({ where: { slug } });
  await db.subscription.create({
    data: {
      userId,
      planId: plan.id,
      status: "ACTIVE",
      startedAt: new Date(Date.now() - 10000),
      expiresAt: new Date(Date.now() + day),
    },
  });
}
async function nextDay(userId: string, p: Plan) {
  const entries = p.entries.map((e, i) => ({
    ...e,
    date: utc(new Date(Date.now() - (p.entries.length - i) * day)),
    at: new Date(Date.now() - (p.entries.length - i) * day).toISOString(),
  }));
  assert.equal(
    await db.$executeRaw`UPDATE "GrowthPlan" SET "startedAt"=${new Date(Date.now() - entries.length * day)}, entries=${JSON.stringify(entries)}::jsonb WHERE "userId"=${userId} AND id=${p.id}`,
    1,
  );
}
async function learning(id: string) {
  const act = (action: string, args: Record<string, unknown> = {}) =>
    placementLearner(id, { locale: "en", action, ...args });
  let q = (await act("begin")).ongoing!;
  assert.equal(q.questions.length, 20);
  for (const [cursor, item] of q.questions.entries()) {
    q = (
      await act("save", {
        id: q.id,
        sequence: q.sequence,
        cursor,
        response: { questionId: item.id, optionId: item.options[0].id },
      })
    ).ongoing!;
  }
  const result = await act("submit", { id: q.id, sequence: q.sequence });
  assert.ok(result.result);
  const first = result.starts!.at(-1)!;
  assert.equal(first.status, "ready");
  await act("choose", { id: q.id, lesson: first.id });
  const course = await getManagedCourse(id, first.courseId);
  const [lesson, second] = course.lessons;
  assert.equal(lesson.access, "OPEN");
  assert.equal(second.access, "LOCKED");
  let data = await dashboard(id);
  assert.equal(
    data.current.placement,
    (result.result.raw * 100) / result.result.total,
  );
  assert.equal(data.lesson?.title, lesson.title.en);
  assert.equal(data.lesson?.quiz, false);
  await assert.rejects(
    takeLessonQuiz(id, lesson.id, {
      revision: 1,
      answers: [0],
      requestId: randomUUID(),
    }),
  );
  const l = await db.academyLesson.findUniqueOrThrow({
    where: { id: lesson.id },
  });
  const v = await db.academyVideoVersion.findUniqueOrThrow({
    where: { id: l.liveVersionId! },
  });
  // Simulate the LMS's verified end-of-playback record in this isolated fixture.
  await db.academyPlayback.create({
    data: {
      userId: id,
      versionId: v.id,
      completedAt: new Date(),
      contiguousMs: v.durationMs!,
      positionMs: v.durationMs!,
    },
  });
  data = await dashboard(id);
  assert.ok(data.lesson?.quiz);
  const questions = snapshotSchema.parse(v.snapshot).questions;
  const result2 = await takeLessonQuiz(id, l.id, {
    requestId: randomUUID(),
    versionId: v.id,
    revision: l.revision,
    answers: questions.map((x) => x.correctIndex),
  });
  assert.equal(result2.passed, true);
  assert.equal(
    (await getManagedCourse(id, first.courseId)).lessons[1].access,
    "OPEN",
  );
  data = await dashboard(id);
  assert.equal(data.lesson?.title, second.title.en);
  assert.equal(data.current.quizzes, 1);
  assert.equal(data.current.lessons, 1);
  console.log(
    "PASS placement, enrollment, watch-first guard, quiz scoring and sequential unlock",
  );
}
async function history(userId: string) {
  const rev = await db.dnaRevision.findFirstOrThrow({
    where: { published: true },
    orderBy: { id: "desc" },
  });
  const bank = valid(rev.form);
  const sample = draw(bank, []);
  const answers = Object.fromEntries(
    sample.map(({ id, order }) => {
      const q = bank.items.find((x) => x.id === id)!;
      return [
        id,
        q.slot === "P1"
          ? "over1y"
          : q.correct
            ? "unknown"
            : (q.options[0]?.id ?? order[0]),
      ];
    }),
  );
  const result = reportFor(bank, sample, answers);
  await db.dnaAttempt.create({
    data: {
      userId,
      revisionId: rev.id,
      kind: "initial_assessment",
      algorithm: "fixture",
      sample: json(sample),
      answers: json(answers),
      result: json(result),
      submittedAt: new Date(),
    },
  });
  const account = await db.tradingAccount.create({
    data: { userId, name: "QA practice" },
  });
  const a = { userId, accountId: account.id };
  const trade = await db.trade.create({
    data: {
      ...a,
      symbol: "XAUUSD",
      direction: "BUY",
      status: "CLOSED",
      openedAt: new Date(Date.now() - 50000),
      closedAt: new Date(),
      psychologyReviewCompletedAt: new Date(),
    },
  });
  const rules = ["Risk", "Psychology", "Entry", "Exit"].map((section, i) => ({
    section,
    title: "Practice " + i,
    isRequired: true,
    isCritical: false,
    expectedAnswer: "YES",
    answer: i === 0 ? "NO" : "YES",
  }));
  await db.checklistRun.create({
    data: {
      ...a,
      tradeId: trade.id,
      templateName: "QA",
      symbol: "XAUUSD",
      session: "London",
      direction: "BUY",
      timeframe: "M5",
      completed: true,
      checkedAt: new Date(),
      status: "COMPLETED",
      completion: 100,
      compliance: 75,
      criticalFailures: 0,
      failures: [],
      rules,
    },
  });
  await db.riskEvent.create({
    data: { ...a, riskLevel: "WARNING", riskScore: 45, reasons: [] },
  });
  await db.tradeCoachCommitment.create({
    data: {
      ...a,
      sourceTradeId: trade.id,
      actionText: "Review sizing",
      evidence: "Sizing",
      status: "ACCEPTED",
      category: "RISK",
      acceptedAt: new Date(),
    },
  });
  const { current: m } = await dashboard(userId);
  assert.deepEqual(m.dna, result.needs);
  assert.equal(m.experience, "over1y");
  assert.equal(m.risk, 1);
  assert.equal(m.trades, 1);
  assert.equal(m.psych, 1);
  assert.equal(m.checklist, 75);
  assert.equal(m.compliance, 75);
  assert.ok(m.score !== null && Math.abs(m.score - (100 * 35) / 65) < 0.01);
  assert.equal(m.coach, "RISK");
  console.log(
    "PASS DNA, trade, psychology, accepted coach, checklist and discipline metrics",
  );
}
async function main() {
  const dbname = "inguardy_growth_1217_r1";
  const u = new URL(process.env.DATABASE_URL!);
  assert.ok(
    ["localhost", "127.0.0.1"].includes(u.hostname) &&
      u.pathname === "/" + dbname,
  );
  assert.equal(
    (
      await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`
    )[0].name,
    dbname,
  );
  const free = await user(),
    coach = await user("COACH_30D"),
    id = await user("FULL_PATH_30D"),
    other = await user("FULL_PATH_365D");
  for (const uid of [free, coach]) {
    await assert.rejects(dashboard(uid), denied(403));
    await assert.rejects(change(uid, start), denied(403));
    assert.equal(await growthNav(uid), null);
  }
  assert.equal(
    (await getUserEntitlements(id)).rights.improvement.mode,
    "included",
  );
  const read = async () => (await dashboard(id)).plan!;
  const empty = await dashboard(id);
  assert.equal(empty.current.score, null);
  assert.equal(empty.current.compliance, null);
  assert.equal(empty.plan, null);
  await assert.rejects(change(id, { ...start, confirm: false }), denied(400));
  const concurrent = await Promise.allSettled(
    Array.from({ length: 4 }, () => change(id, start)),
  );
  assert.equal(concurrent.filter((t) => t.status === "fulfilled").length, 1);
  let p = await read();
  assert.equal(p.focus, "learning");
  assert.equal(p.reminder, "off");
  assert.equal(p.entries.length, 0);
  const cmd = async (action: string, args: Record<string, unknown> = {}) => {
    await change(id, { action, ...ref(p), ...args });
    p = await read();
  };
  await cmd("reminder", { reminder: "daily" });
  assert.equal((await growthNav(id))?.day, 1);
  await cmd("pause", { paused: true });
  assert.equal((await growthNav(id))?.day, 0);
  await assert.rejects(change(id, reflect(p)), denied(409));
  await db.subscription.updateMany({
    where: { userId: id },
    data: { expiresAt: new Date(Date.now() - 5000) },
  });
  await assert.rejects(change(id, reflect(p)), denied(403));
  await assert.rejects(dashboard(id), denied(403));
  await grant(id, "FULL_PATH_90D");
  assert.equal((await read()).id, p.id);
  assert.equal((await read()).paused, true);
  await cmd("pause", { paused: false });
  await cmd("focus", { focus: "risk" });
  assert.equal(p.schedule[2].kind, "risk");
  await assert.rejects(
    change(id, { action: "verify", ...ref(p), source: "forged" }),
    denied(400),
  );
  await assert.rejects(
    change(id, { action: "verify", ...ref(p) }),
    denied(422),
  );
  await assert.rejects(
    change(id, { ...reflect(p), note: "short" }),
    denied(400),
  );
  await assert.rejects(change(other, reflect(p)), denied(409));
  console.log(
    "PASS access, concurrent start, pause, renewal, ownership, empty evidence and focus",
  );
  await db.dailyJournal.create({
    data: {
      userId: id,
      date: new Date(),
      status: "COMPLETED",
      todayFocus: "Observe",
      endOfDayNotes: "Waited for a valid signal",
      completedAt: new Date(),
    },
  });
  await cmd("verify");
  assert.equal(p.entries[0].source, "Completed daily journal");
  await assert.rejects(change(id, reflect(p)), denied(409));
  await nextDay(id, p);
  await learning(id);
  await cmd("verify");
  assert.equal(p.entries[1].source, "Passed academy quiz");
  await nextDay(id, p);
  const race = await Promise.allSettled(
    Array.from({ length: 6 }, () => change(id, reflect(p))),
  );
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  p = await read();
  assert.equal(p.entries.length, 3);
  await nextDay(id, p);
  await assert.rejects(
    change(id, { ...reflect(p), note: p.entries[2].note }),
    denied(422),
  );
  await cmd("reminder", { reminder: "weekly" });
  const timings: number[] = [];
  for (let d = 4; d <= 30; d++) {
    if (d !== 4) await nextDay(id, p);
    const before = performance.now();
    assert.equal((await growthNav(id))?.day, d % 7 === 0 ? d : 0);
    await change(id, reflect(p));
    p = await read();
    assert.equal(p.entries.length, d);
    assert.equal(p.entries[d - 1].source, "Written exercise");
    timings.push(performance.now() - before);
  }
  assert.ok(phase(p, utc(new Date())).done);
  assert.equal(badges(p).length, 4);
  assert.equal(await db.trade.count({ where: { userId: id } }), 0);
  assert.equal(await db.aiUsageEvent.count({ where: { userId: id } }), 0);
  await assert.rejects(change(id, reflect(p)), denied(409));
  await assert.rejects(change(id, start), denied(409));
  await assert.rejects(
    change(id, { ...start, previous: ref(p), confirm: false }),
    denied(400),
  );
  await change(id, { ...start, previous: ref(p) });
  const latest = await dashboard(id);
  assert.notEqual(latest.plan!.id, p.id);
  assert.equal(latest.history.length, 1);
  assert.deepEqual((await dashboard(id, p.id)).plan!.entries, p.entries);
  await assert.rejects(dashboard(other, p.id), denied(404));
  console.log(
    "PASS 30 practice days, 4 weekly reviews, final review, next plan, archive, zero trades or AI credits",
    JSON.stringify({
      sample: timings.length,
      medianMs: Math.round(timings.sort((a, b) => a - b)[13]),
      maxMs: Math.round(timings.at(-1)!),
    }),
  );
  await history(other);
  await change(other, start);
  assert.equal((await dashboard(other)).plan?.focus, "risk");
  // Re-use the second user's paper account to exercise the remaining integrations.
  let practice = (await dashboard(other)).plan!;
  for (let d = 1; d <= 6; d++) {
    if (d > 1) await nextDay(other, practice);
    if (d < 4) {
      await change(other, reflect(practice));
      practice = (await dashboard(other)).plan!;
      continue;
    }
    if (d === 4) {
      await db.trade.updateMany({
        where: { userId: other },
        data: { psychologyReviewCompletedAt: new Date(Date.now() - day * 3) },
      });
      await assert.rejects(
        change(other, { action: "verify", ...ref(practice) }),
        denied(422),
      );
      await db.trade.updateMany({
        where: { userId: other },
        data: { psychologyReviewCompletedAt: new Date() },
      });
    }
    if (d === 5) {
      await db.checklistRun.updateMany({
        where: { userId: other },
        data: { completed: false },
      });
      await assert.rejects(
        change(other, { action: "verify", ...ref(practice) }),
        denied(422),
      );
      await db.checklistRun.updateMany({
        where: { userId: other },
        data: { completed: true, checkedAt: new Date() },
      });
    }
    if (d === 6) {
      const saved = (await dashboard(other)).plan!.entries.slice();
      await change(other, {
        action: "focus",
        ...ref(practice),
        focus: "replay",
      });
      practice = (await dashboard(other)).plan!;
      assert.deepEqual(practice.entries, saved);
      assert.equal(practice.schedule[5].kind, "replay");
      const session = await db.backtestSession.create({
        data: {
          userId: other,
          symbol: "XAUUSD",
          timeframe: "M5",
          endDate: new Date("2026-09-30T23:59:59Z"),
          historySize: 500,
          replayStartTime: new Date("2026-09-30T12:00:00Z"),
        },
      });
      await assert.rejects(
        change(other, { action: "verify", ...ref(practice) }),
        denied(422),
      );
      await db.backtestSession.update({
        where: { id: session.id },
        data: {
          currentCandleTime: new Date("2026-09-30T12:10:00Z"),
          status: "COMPLETED",
          completedAt: new Date(),
        },
      });
    }
    await change(other, { action: "verify", ...ref(practice) });
    practice = (await dashboard(other)).plan!;
    assert.equal(
      practice.entries[d - 1].source,
      ["Psychology review", "Completed checklist", "Saved replay completed"][
        d - 4
      ],
    );
  }
  await nextDay(other, practice);
  await assert.rejects(
    change(other, { action: "verify", ...ref(practice) }),
    denied(422),
  );
  console.log(
    "PASS psychology, checklist and replay verification; stale, incomplete and review evidence rejected",
  );
  console.log("PASS growth integration");
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
