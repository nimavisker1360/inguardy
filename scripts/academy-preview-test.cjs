// Run only against an isolated Academy preview with the migration applied.
const assert = require("node:assert/strict");
const { createHmac, randomBytes, randomUUID } = require("node:crypto");
const { copyFile, mkdir, rmdir, unlink, writeFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { createRequire } = require("node:module");

const origin = new URL(process.env.ACADEMY_TEST_ORIGIN || "http://127.0.0.1:3087");
const root = process.cwd();
const fromApp = createRequire(join(root, "package.json"));
const mediaDir = process.env.ACADEMY_MEDIA_DIR;
const duration = Number(process.env.ACADEMY_TEST_VIDEO_MS || 4011);
const video = resolve(process.env.ACADEMY_TEST_VIDEO_FILE || "public/clips/first.mp4");
const suffix = randomUUID();
const folder = `verification-${suffix}`;
const path = "/api/dashboard/academy";
const adminPath = "/api/admin/academy";
const text = (en, fa = "") => ({ en, fa });
const password = `Preview-password-${suffix}-test`;
const userIds = [];
const lessonIds = [];

assert.equal(origin.hostname, "127.0.0.1");
assert.equal(origin.protocol, "http:");
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/inguardy_academy_(preview|test)_[a-z0-9_]+$/);
assert.ok(mediaDir && resolve(mediaDir) === mediaDir);
assert.ok(duration >= 2000 && duration < 9000);
const { PrismaClient } = fromApp("@prisma/client");
const db = new PrismaClient();

async function request(url, expected, { method = "GET", cookie, body, headers = {} } = {}) {
  const options = { method, redirect: "manual", headers: { Origin: origin.origin, ...headers } };
  if (cookie) options.headers.Cookie = cookie;
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(new URL(url, origin), options);
  const raw = await response.text();
  assert.equal(response.status, expected, `${method} ${url}: ${raw.slice(0, 350)}`);
  const json = response.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : null;
  return { response, raw, json };
}

async function signIn(email) {
  const { response } = await request("/api/auth/sign-in/email", 200, {
    method: "POST", body: { email, password },
  });
  const cookie = response.headers.getSetCookie().find((value) => value.includes("better-auth.session_token="));
  assert.ok(cookie, "Better Auth issued a session cookie");
  return cookie.split(";", 1)[0];
}

async function fixture(role, name, planId, hashed, exerciseLogin = false) {
  const id = randomUUID();
  const email = `academy-${name}-${suffix}@example.invalid`;
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.user.create({ data: {
    id, name: `Academy ${name}`, email, role, emailVerified: true,
    accountSetupPromptHandledAt: new Date(),
    accounts: { create: { accountId: id, providerId: "credential", password: hashed } },
    subscriptions: { create: { planId, status: "TRIAL", startedAt: new Date(), expiresAt } },
  } });
  userIds.push(id);
  if (exerciseLogin) return { id, email, cookie: await signIn(email) };
  const token = randomBytes(32).toString("hex");
  const signature = createHmac("sha256", process.env.BETTER_AUTH_SECRET).update(token).digest("base64");
  await db.session.create({ data: { userId: id, token, expiresAt } });
  return { id, email, cookie: `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}` };
}

function lessonInput(position, title, extras = {}) {
  return {
    position, published: true, title: text(title, "آموزش آزمایشی"), description: text("Preview-only description."),
    videoKey: `${folder}/lesson.mp4`, durationMs: duration, coverKey: null,
    captionsEnKey: `${folder}/en.vtt`, captionsFaKey: null, watchPercent: 90, passPercent: 80,
    questions: [0, 1].map((index) => ({
      prompt: text(`Preview question ${index + 1}`, `سؤال آزمایشی ${index + 1}`),
      options: [0, 1, 2, 3].map((option) => text(`Choice ${option + 1}`, `گزینه ${option + 1}`)),
      correctIndex: index, explanation: text("PRIVATE_FEEDBACK_ONLY_AFTER_SUBMIT", "توضیح پس از ارسال"),
    })),
    ...extras,
  };
}

async function save(cookie, body, status = 200) {
  return (await request(adminPath, status, { cookie, body, method: "PUT" })).json;
}

function report(lesson, cookie, playbackId, sequence, kind, positionMs, expected = 200) {
  return request(`${path}/${lesson.id}/playback`, expected, {
    method: "POST", cookie, body: { playbackId, sequence, kind, positionMs, revision: lesson.revision },
  });
}

function quiz(lesson, cookie, answers, requestId = randomUUID(), expected = 200) {
  return request(`${path}/${lesson.id}/quiz`, expected, {
    method: "POST", cookie, body: { answers, requestId, revision: lesson.revision },
  });
}

async function run() {
  const { hashPassword } = await fromApp("better-auth/crypto");
  const hashed = await hashPassword(password);
  await mkdir(join(mediaDir, folder));
  await copyFile(video, join(mediaDir, folder, "lesson.mp4"));
  await writeFile(join(mediaDir, folder, "en.vtt"), "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nPreview caption\n");
  const plan = await db.plan.findFirstOrThrow({ where: { isActive: true, isTrial: true } });
  const learner = await fixture("USER", "learner", plan.id, hashed, true);
  const other = await fixture("USER", "other", plan.id, hashed);
  const admin = await fixture("ADMIN", "admin", plan.id, hashed);
  const browser = await fixture("USER", "browser", plan.id, hashed);
  let cookie = learner.cookie;
  await request(path, 401);
  await request(adminPath, 401);
  await request(adminPath, 403, { cookie });
  await save(cookie, lessonInput(10, "Permission check"), 403);
  let first = await save(admin.cookie, lessonInput(10, "Academy Preview One"));
  const second = await save(admin.cookie, lessonInput(20, "LOCKED_LESSON_TITLE", { watchPercent: 100, passPercent: 50 }));
  lessonIds.push(first.id, second.id);
  assert.ok(first.ready && second.ready);
  await save(admin.cookie, lessonInput(20, "Duplicate position"), 409);
  await save(admin.cookie, { ...first, revision: first.revision + 10 }, 409);

  const dashboard = await request("/dashboard/academy", 200, { cookie });
  const courseBefore = await request(path, 200, { cookie });
  assert.deepEqual(courseBefore.json.lessons[1], { number: 2, status: "locked" });
  for (const raw of [dashboard.raw, courseBefore.raw]) {
    assert.doesNotMatch(raw, /correctIndex|PRIVATE_FEEDBACK_ONLY_AFTER_SUBMIT|LOCKED_LESSON_TITLE/);
    assert.ok(!raw.includes(second.id));
  }
  const detail = await request(`${path}/${first.id}`, 200, { cookie });
  assert.equal(detail.json.questions, null);
  assert.ok(!detail.raw.includes(folder));
  assert.equal(detail.response.headers.get("cache-control"), "private, no-store");
  await request(`${path}/${second.id}`, 403, { cookie });
  await request(`${path}/${second.id}/media/video?v=known-but-locked`, 403, { cookie });
  await request(`${path}/${second.id}/media/captions-en`, 403, { cookie });
  await report(second, cookie, randomUUID(), 0, "start", 0, 403);
  await quiz(second, cookie, [0, 1], randomUUID(), 403);
  const range = await request(detail.json.media.video, 206, { cookie, headers: { Range: "bytes=0-7" } });
  assert.match(range.response.headers.get("content-range"), /^bytes 0-7\/\d+$/);
  assert.equal(range.response.headers.get("content-length"), "8");
  assert.equal((await request(detail.json.media.video, 200, { cookie, method: "HEAD" })).raw, "");
  await request(detail.json.media.video, 416, { cookie, headers: { Range: "bytes=99999999999-" } });
  assert.match((await request(detail.json.media.captionsEn, 200, { cookie })).raw, /Preview caption/);
  await request(`/_next/image?url=${encodeURIComponent(detail.json.media.video)}&w=640&q=75`, 404, { cookie });
  console.log("Authenticated dashboard, private media ranges and locked API, media and metadata passed");

  const jump = randomUUID();
  await report(first, cookie, jump, 0, "start", 0);
  assert.equal((await report(first, cookie, jump, 1, "end", duration)).json.watchedPercent, 0);
  await quiz(first, cookie, [0, 1], randomUUID(), 403);
  const playback = randomUUID();
  await report(first, cookie, playback, 0, "start", 0);
  const half = Math.floor(duration / 2);
  await wait(half);
  await report(first, cookie, playback, 1, "pause", half);
  await request("/api/auth/sign-out", 200, { method: "POST", cookie, body: {} });
  await request(path, 401, { cookie });
  cookie = await signIn(learner.email);
  assert.equal((await request(`${path}/${first.id}`, 200, { cookie })).json.resumeMs, half);
  const resumed = randomUUID();
  await report(first, cookie, resumed, 0, "start", half);
  await wait(duration - half);
  assert.equal((await report(first, cookie, resumed, 1, "end", duration)).json.watchedPercent, 100);
  const ready = await request(`${path}/${first.id}`, 200, { cookie });
  assert.deepEqual(Object.keys(ready.json.questions[0]).sort(), ["options", "prompt"]);
  assert.doesNotMatch(ready.raw, /correctIndex|PRIVATE_FEEDBACK_ONLY_AFTER_SUBMIT/);
  await quiz(first, cookie, [0], randomUUID(), 400);
  console.log("Seek rejection, server playback coverage, sign-out/sign-in resume and answer redaction passed");

  const failed = await quiz(first, cookie, [3, 3]);
  assert.equal(failed.json.passed, false);
  assert.equal(failed.json.number, 1);
  assert.equal(failed.json.score, 0);
  assert.match(failed.raw, /PRIVATE_FEEDBACK_ONLY_AFTER_SUBMIT/);
  await request(`${path}/${second.id}`, 403, { cookie });
  const repeat = randomUUID();
  const [a, b] = await Promise.all([quiz(first, cookie, [0, 1], repeat), quiz(first, cookie, [0, 1], repeat)]);
  assert.deepEqual(a.json, b.json);
  assert.equal(a.json.passed, true);
  assert.equal(a.json.number, 2);
  await request(`${path}/${second.id}`, 200, { cookie });
  await request(`${path}/${second.id}`, 403, { cookie: other.cookie });
  assert.equal((await quiz(first, cookie, [3, 3], repeat)).json.passed, true);
  assert.equal((await quiz(first, cookie, [3, 3])).json.number, 3);
  const progress = await db.academyProgress.findUniqueOrThrow({ where: { userId_lessonId: { userId: learner.id, lessonId: first.id } } });
  assert.ok(progress.passedAt);
  assert.equal(progress.lastAttemptPassed, false);
  assert.equal(await db.academyAttempt.count({ where: { userId: learner.id, lessonId: first.id } }), 3);
  console.log("Failure, unlimited retry path, concurrent duplicate pass and independent learner access passed");

  const finalPlayback = randomUUID();
  await report(second, cookie, finalPlayback, 0, "start", 0);
  await wait(duration);
  await report(second, cookie, finalPlayback, 1, "end", duration);
  const final = (await quiz(second, cookie, [0, 3])).json;
  assert.equal(final.passed, true);
  assert.equal(final.score, 50);
  await request("/api/auth/sign-out", 200, { method: "POST", cookie, body: {} });
  cookie = await signIn(learner.email);
  const courseAfter = (await request(path, 200, { cookie })).json;
  assert.equal(courseAfter.completed, true);
  assert.equal(courseAfter.percent, 100);
  assert.equal(courseAfter.lessons[0].status, "completed");
  first = await save(admin.cookie, { ...first, published: false });
  await request(`${path}/${first.id}`, 404, { cookie: other.cookie });
  await request(`${path}/${first.id}`, 200, { cookie });
  first = await save(admin.cookie, { ...first, published: true });
  const pending = await save(admin.cookie, lessonInput(30, "Preparing preview", { videoKey: null, questions: [] }));
  lessonIds.push(pending.id);
  const preparing = await request(`${path}/${pending.id}`, 200, { cookie });
  assert.equal(preparing.json.status, "preparing");
  assert.equal(preparing.json.media, null);
  await quiz(pending, cookie, [0, 1], randomUUID(), 409);
  console.log("Course completion, retained review, draft visibility and unready lessons passed");

  if (process.env.ACADEMY_TEST_BROWSER_FIXTURE) {
    await writeFile(process.env.ACADEMY_TEST_BROWSER_FIXTURE, JSON.stringify({
      learner: browser, admin, first, second, pending, password,
    }), { mode: 0o600 });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (process.exitCode || !process.env.ACADEMY_TEST_BROWSER_FIXTURE) {
    await db.academyLesson.deleteMany({ where: { id: { in: lessonIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    for (const file of ["lesson.mp4", "en.vtt"]) {
      await unlink(join(mediaDir, folder, file)).catch((error) => { if (error.code !== "ENOENT") throw error; });
    }
    await rmdir(join(mediaDir, folder)).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
  await db.$disconnect();
});
