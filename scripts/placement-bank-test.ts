import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { hashPassword } from "better-auth/crypto";
import { chromium } from "playwright-core";
import db from "../src/lib/prisma";
import { scope, type BankView, type Bank, type PlacementView } from "../src/lib/academy/placement";
import { placementAdmin } from "../src/server/academy/placement-admin";
import { placementLearner } from "../src/server/academy/placement-learner";
import { getManagedCourse, getManagedLesson, assignPlacement } from "../src/server/academy/managed";
import { AcademyError } from "../src/server/academy/service";

const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
assert.match(url.pathname, /^\/inguardy_academy_test_[a-z0-9_]+$/);
const [admin, student, other, direct, blocked, advanced, web] = Array.from({ length: 7 }, () => randomUUID());
const users = [admin, student, other, direct, blocked, advanced, web];
const ids = [randomUUID(), randomUUID()];
const password = randomUUID();
const text = (en: string) => ({ en, fa: "" });
const denied = (code: string) => (e: unknown) => e instanceof AcademyError && e.code === code;
async function write(action: string, head: number, extra = {}) {
  return (await placementAdmin(admin, { action, head, locale: "en", ...extra })) as unknown as BankView;
}
async function learn(id: string, action = "read", args = {}) {
  const state = await placementLearner(id, { locale: "en", action, ...args });
  assert.ok(
    !/correctOptionId|correctIndex|explanation|minimums|ranges|importHash|routes/.test(JSON.stringify(state)),
  );
  return state;
}
async function fill(user: string, attempt: PlacementView, form: Bank) {
  let a = attempt.ongoing!;
  for (const [i, q] of form.questions.entries()) {
    if (!q.selected) continue;
    a = (
      await learn(user, "save", {
        id: a.id,
        sequence: a.sequence,
        cursor: i,
        response: { questionId: q.id, optionId: q.correctOptionId },
      })
    ).ongoing!;
  }
  return { id: a.id, sequence: a.sequence };
}
async function setup() {
  const plan=await db.plan.findUniqueOrThrow({where:{slug:"FULL_PATH_30D"}});
  for (const id of users) {
    await db.user.create({
      data: {
        id,
        email: id + "@example.invalid",
        name: "Placement fixture",
        subscriptions:{create:{planId:plan.id,status:"ACTIVE",startedAt:new Date(),expiresAt:new Date(Date.now()+86400000)}},
        emailVerified: true,
        role: id === admin ? "ADMIN" : "USER",
        accounts: {
          create: { accountId: id, providerId: "credential", password: await hashPassword(password) },
        },
      },
    });
  }
  let position = (await db.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0;
  for (const [i, slug] of scope.entries()) {
    const courseId = ids[i];
    await db.academyCourse.create({
      data: {
        id: courseId,
        titleEn: slug,
        titleFa: "",
        slug,
        placementPolicy: "OPTIONAL",
        access: ["ACTIVE"],
        modules: {
          create: (i ? [2, 3, 4, 5] : [1]).map((number) => ({
            number,
            sort: number,
            title: "Unit",
            prerequisite: number > 2 ? number - 1 : null,
          })),
        },
      },
    });
    const lessons = i
      ? ["2.0", "2.1", "3.1", "4.1", "5.1"]
      : Array.from({ length: 10 }, (_, i) => "1." + (i + 1));
    for (const sourceId of lessons) {
      const id = randomUUID();
      const quiz = Array.from({ length: 5 }, () => ({
        prompt: text("Fixture"),
        options: ["A", "B", "C", "D"].map(text),
        correctIndex: 0,
        explanation: text("Fixture"),
      }));
      await db.academyLesson.create({
        data: {
          courseId,
          sourceId,
          position: ++position,
          published: true,
          liveVersionId: id,
          titleEn: sourceId,
          titleFa: "",
          questions: quiz,
          moduleNumber: Number(sourceId.split(".")[0]),
          versions: {
            create: {
              id,
              active: true,
              uploadedBy: admin,
              uploadBytes: 1,
              state: "READY",
              durationMs: 5000,
              snapshot: { title: text(sourceId), transcript: "", assets: {}, questions: quiz },
            },
          },
        },
      });
    }
  }
}
async function browserCheck() {
  if (!process.env.ACADEMY_TEST_ORIGIN) return;
  const origin = new URL(process.env.ACADEMY_TEST_ORIGIN);
  assert.equal(origin.hostname, "127.0.0.1");
  const browser = await chromium.launch({
    executablePath: process.env.ACADEMY_TEST_CHROMIUM,
    headless: true,
  });
  try {
    const page = await browser.newPage({ baseURL: origin.origin });
    page.setDefaultTimeout(12000);
    const endpoint = "/api/admin/academy/placement";
    const post = () => page.request.post(endpoint, { data: { action: "publish", locale: "en", head: 1 } });
    assert.equal((await post()).status(), 401);
    for (const id of [web, admin]) {
      const auth = await page.request.post("/api/auth/sign-in/email", {
        data: { email: id + "@example.invalid", password },
        headers: { Origin: origin.origin },
      });
      assert.equal(auth.status(), 200);
      if (id === web) {
        assert.equal((await post()).status(), 403);
        await page.goto("/dashboard/academy");
        await page.getByRole("button", { name: "Take Placement Test" }).click();
        await page.getByRole("radio").first().click();
        await page.getByRole("button", { name: "Next", exact: true }).click();
        await page.getByText("Questions · 2 / 20", { exact: true }).waitFor();
        await page.reload();
        await page.getByRole("button", { name: "Resume test" }).click();
        await page.getByRole("button", { name: "Previous", exact: true }).click();
        await page.getByRole("radio", { checked: true }).waitFor();
        for (let n = 2; n <= 20; n++) {
          await page.getByRole("button", { name: "Next", exact: true }).click();
          await page.getByText("Questions · " + n + " / 20", { exact: true }).waitFor();
          await page.getByRole("radio").first().click();
          await page.getByRole("radio", { checked: true }).waitFor();
        }
        await page.getByRole("button", { name: "Review answers" }).click();
        await page.getByRole("button", { name: "Submit answers" }).click();
        await page
          .getByText(/Recommended lesson/)
          .first()
          .waitFor();
        assert.equal(await db.academyEnrollment.count({ where: { userId: web } }), 0);
      } else {
        await page.goto("/admin/academy");
        await page.getByRole("button", { name: "Placement Tests" }).click();
        await page.getByLabel("Question prompt").first().waitFor();
        await page.getByText("Import a placement package", { exact: true }).click();
        await page.locator('input[type="file"][accept=".zip,.json"]').setInputFiles(process.argv[2]);
        await page.getByRole("button", { name: "Dry run", exact: true }).click();
        await page.getByText("v1 · 20 Questions", { exact: true }).waitFor();
        await page.getByLabel("Question prompt").first().fill("Browser draft");
        await page.locator('input[name="correctOption"]:not(:checked)').first().check();
        await page.getByRole("button", { name: "Save draft", exact: true }).click();
        await page.getByText("Saved", { exact: true }).waitFor();
        page.once("dialog", (d) => d.accept());
        await page.getByRole("button", { name: "Publish version", exact: true }).click();
        await page.getByText("Live", { exact: true }).first().waitFor();
        assert.equal(
          (
            await db.academyPlacementRevision.findFirst({
              where: { published: true },
              orderBy: { revision: "desc" },
            })
          )?.revision,
          7,
        );
        assert.ok((await learn(web)).result);
        await page.getByRole("button", { name: "Preview as student" }).click();
        await page.getByText("Questions · 1 / 20", { exact: true }).waitFor();
        await page.getByLabel("Interface").first().selectOption("fa");
        await page.getByText("بانک سؤالات مشترک").waitFor();
      }
      await page.context().clearCookies();
    }
    console.log(
      "Anonymous and learner writes denied, learner resume, admin preview and Persian interface passed",
    );
  } finally {
    await browser.close();
  }
}
async function main() {
  const zip = (await readFile(process.argv[2])).toString("base64");
  assert.equal(await db.academyPlacementRevision.count(), 0);
  assert.equal(await db.academyCourse.count({ where: { slug: { in: [...scope] } } }), 0);
  try {
    await setup();
    const lesson = (sourceId: string, i = 1) =>
      db.academyLesson.findUniqueOrThrow({ where: { courseId_sourceId: { courseId: ids[i], sourceId } } });
    const first = await lesson("1.1", 0),
      target = await lesson("5.1");
    const before = await learn(direct);
    assert.equal(before.canTest, false);
    assert.equal(before.direct?.id, first.id);
    const catalog = await Promise.all(ids.map((id) => getManagedCourse(direct, id)));
    assert.deepEqual(
      catalog.map((c) => c.lessons.length),
      [10, 5],
    );
    assert.equal(catalog[1].lessons[0].sourceId, "2.0");
    for (const c of catalog) {
      assert.ok(c.lessons.every((l) => l.access === "LOCKED" && !l.ready && l.durationMs === 5000));
      assert.doesNotMatch(JSON.stringify(c), /correctIndex|snapshot|versionId|playlist|transcript|token/);
    }
    await assert.rejects(getManagedLesson(direct, catalog[1].lessons[0].id), denied("locked"));
    assert.equal(await db.academyProgress.count({ where: { userId: direct } }), 0);
    assert.equal(await db.academyEnrollment.count({ where: { userId: direct } }), 0);
    await db.academyCourse.update({ where: { id: ids[0] }, data: { placementPolicy: "REQUIRED" } });
    const originalLaunch = process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT;
    delete process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT;
    await assert.rejects(learn(direct, "direct"), denied("placementUnavailable"));
    process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT = "1";
    assert.equal((await learn(direct)).direct?.id, first.id);
    assert.equal((await learn(direct)).canTest, false);
    await db.academyCourse.update({ where: { id: ids[0] }, data: { placementPolicy: "OPTIONAL" } });
    await assert.rejects(getManagedCourse(direct, ids[1], false, true), denied("placementUnavailable"));
    await assert.rejects(
      assignPlacement(direct, ids[1], { requestId: randomUUID(), answers: [], revision: 1 }),
      denied("placementUnavailable"),
    );
    await learn(direct, "direct");
    assert.equal((await getManagedCourse(direct, ids[0])).continueId, first.id);
    await assert.rejects(learn(direct, "advance"), denied("locked"));
    await write("dryRun", 0, { zip });
    assert.equal(await db.academyPlacementRevision.count(), 0);
    const imported = await write("import", 0, { zip });
    await db.academyCourse.updateMany({ where: { id: { in: ids } }, data: { placementPolicy: "REQUIRED" } });
    assert.equal((await learn(student)).direct?.id, first.id);
    assert.equal(imported.head, 1);
    assert.ok((await write("import", 0, { zip })).unchanged);
    assert.equal((await learn(student)).canTest, false);
    await db.academyLesson.update({ where: { id: target.id }, data: { published: false } });
    await assert.rejects(write("publish", 1), denied("invalidForm"));
    await db.academyLesson.update({ where: { id: target.id }, data: { published: true } });
    const published = await write("publish", 1);
    await assert.rejects(learn(student, "direct"), denied("placementUnavailable"));
    if (originalLaunch === undefined) delete process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT;
    else process.env.ACADEMY_DIRECT_UNTIL_PLACEMENT = originalLaunch;
    await db.academyCourse.updateMany({ where: { id: { in: ids } }, data: { placementPolicy: "OPTIONAL" } });
    assert.equal(published.live, 2);
    const form = published.form!;
    const paused = await learn(student, "begin");
    const a = paused.ongoing!;
    await assert.rejects(learn(student, "submit", { id: a.id, sequence: 0 }), denied("answerAll"));
    const changed = structuredClone(form);
    const q = changed.questions[0];
    q.prompt = "Revised prompt";
    q.correctOptionId = q.options.find((o) => o.id !== q.correctOptionId)!.id;
    q.options.reverse();
    const old = changed.questions[1];
    changed.questions[1] = { ...old, id: "replacement" };
    changed.questions.push({ ...old, active: false, selected: false });
    changed.retakes = 1;
    const saves = await Promise.allSettled([
      write("save", 2, { form: changed }),
      write("save", 2, { form: changed }),
    ]);
    assert.equal(saves.filter((s) => s.status === "fulfilled").length, 1);
    assert.ok(saves.some((s) => s.status === "rejected" && denied("contentChanged")(s.reason)));
    const earlier = await learn(other, "begin");
    assert.equal(earlier.ongoing!.questions[0].prompt, a.questions[0].prompt);
    const replacement = await write("publish", 3);
    assert.equal(replacement.live, 4);
    assert.ok(replacement.history[0].changedIds.includes(q.id));
    const earlierResult = await learn(other, "submit", await fill(other, earlier, form));
    assert.equal(earlierResult.canRetake, true);
    const retake = await learn(other, "begin");
    await learn(other, "submit", await fill(other, retake, changed));
    await assert.rejects(learn(other, "begin"), denied("placementUnavailable"));
    assert.ok(JSON.stringify((await learn(student)).ongoing) === JSON.stringify(a));
    const original = await fill(student, paused, form);
    await assert.rejects(
      learn(student, "save", { id: a.id, sequence: 0, cursor: 1 }),
      denied("contentChanged"),
    );
    await db.academyVideoVersion.update({
      where: { id: target.liveVersionId! },
      data: { state: "PROCESSING" },
    });
    const result = await learn(student, "submit", original);
    assert.equal(result.result?.raw, 20);
    assert.equal(result.starts?.[0].status, "processing");
    await assert.rejects(learn(student, "submit", original), denied("contentChanged"));
    await assert.rejects(learn(student, "choose", { id: a.id, lesson: target.id }), denied("preparing"));
    await learn(student, "choose", { id: a.id, lesson: first.id });
    await db.academyVideoVersion.update({ where: { id: target.liveVersionId! }, data: { state: "READY" } });
    const begin = await learn(advanced, "begin");
    assert.equal(begin.ongoing!.questions[0].prompt, q.prompt);
    assert.ok(!begin.ongoing!.questions.some((x) => x.id === old.id));
    const submitted = await fill(advanced, begin, changed);
    assert.equal((await learn(advanced, "submit", submitted)).result?.raw, 20);
    await db.academyCourse.update({ where: { id: ids[1] }, data: { access: ["TRIAL"] } });
    await assert.rejects(
      learn(advanced, "choose", { id: submitted.id, lesson: target.id }),
      denied("forbidden"),
    );
    await db.academyCourse.update({ where: { id: ids[1] }, data: { access: ["ACTIVE"] } });
    await learn(advanced, "choose", { id: submitted.id, lesson: target.id });
    const path = await getManagedCourse(advanced, ids[1]);
    assert.equal(path.continueId, target.id);
    const earlierCourse = await getManagedCourse(advanced, ids[0]);
    assert.equal(earlierCourse.lessons.length, 10);
    assert.ok(earlierCourse.lessons.every((l) => l.access === "EXEMPT" && !l.completed && !l.ready));
    assert.ok(path.lessons.slice(0, -1).every((l) => l.access === "EXEMPT" && !l.completed));
    await assert.rejects(getManagedLesson(advanced, path.lessons[0].id), denied("locked"));
    assert.equal((await write("rollback", 4, { revision: 2 })).live, 5);
    const record = await db.academyPlacementAttempt.findUniqueOrThrow({ where: { id: a.id } });
    assert.equal((record.result as { raw: number }).raw, 20);
    assert.equal((await learn(blocked, "begin")).ongoing!.questions[0].prompt, a.questions[0].prompt);
    await assert.rejects(learn(direct, "begin"), denied("contentChanged"));
    assert.equal((await getManagedCourse(direct, ids[0])).continueId, first.id);
    for (const l of await db.academyLesson.findMany({ where: { courseId: ids[0] } })) {
      const key = { userId: direct, lessonId: l.id };
      const data = { completedAt: new Date(), access: "OPEN" };
      await db.academyProgress.upsert({
        where: { userId_lessonId: key },
        create: { ...key, ...data },
        update: data,
      });
    }
    await db.academyEnrollment.updateMany({ where: { userId: direct }, data: { finishedAt: new Date() } });
    assert.equal((await learn(direct)).direct?.lessonId, "2.0");
    await learn(direct, "advance");
    assert.equal((await getManagedCourse(direct, ids[1])).continueId, (await lesson("2.0")).id);
    assert.equal((await lesson("1.1", 0)).questions instanceof Array, true);
    assert.equal(await db.academyLesson.count({ where: { courseId: { in: ids }, published: true } }), 15);
    await browserCheck();
    console.log(
      "Package, drafts, publication, rollback, concurrent edits, pinned attempts, access, processing, exemptions and course transition passed",
    );
  } finally {
    await db.academyActivity.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.academyPlacementRevision.deleteMany({ where: { actor: admin } });
    await db.academyVideoVersion.deleteMany({ where: { uploadedBy: admin } });
    await db.academyLesson.deleteMany({ where: { courseId: { in: ids } } });
    await db.academyCourse.deleteMany({ where: { id: { in: ids } } });
  }
}
main()
  .catch((e) => {
    console.error(
      e instanceof AcademyError ? e.code : e.name,
      e.stack
        ?.split("\n")
        .filter((s: string) => s.includes("placement-bank-test.ts"))
        .slice(-2),
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
