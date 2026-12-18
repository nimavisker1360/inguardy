import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { hashPassword } from "better-auth/crypto";
import { chromium, devices } from "playwright-core";
import { PrismaClient } from "@prisma/client";
import { assetSchema, sourceFiles, emptyProduction, videoLibraryId } from "../src/lib/academy/production";
import type { ManagedCourse, ManagedLesson, PlaybackLease } from "../src/lib/academy/learner";
import { processNextVideo } from "../src/server/academy/video-worker";
import { mediaTools } from "../src/server/academy/version-media";

const origin = new URL(process.env.ACADEMY_TEST_ORIGIN ?? "http://127.0.0.1:3087");
const database = new URL(process.env.DATABASE_URL ?? "");
assert.equal(origin.hostname, "127.0.0.1");
assert.equal(origin.protocol, "http:");
for (const target of [database, new URL(process.env.DIRECT_URL ?? database.href)]) {
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.href, database.href);
  assert.match(target.pathname, /^\/inguardy_academy_test_[a-z0-9_]+$/);
}
assert.ok(process.env.ACADEMY_MEDIA_DIR && isAbsolute(process.env.ACADEMY_MEDIA_DIR));

const db = new PrismaClient();
const admin = "/api/admin/academy/managed";
const learner = "/api/dashboard/academy/managed";
const courseUrl = learner + "/course/technical";
const fixture = randomUUID();
const password = "Academy-test-" + fixture;
const users: string[] = [];
const courses = ["integration-path", "technical", "introductory", videoLibraryId];
const localized = (en: string) => ({ en, fa: "" });
const publicQuestion = {
  prompt: localized("Fixture question"),
  options: ["A", "B", "C", "D"].map(localized),
};
const privateQuestion = { ...publicQuestion, correctIndex: 0, explanation: localized("FIXTURE_PRIVATE_KEY") };
const quiz = Array.from({ length: 5 }, () => publicQuestion);
const answers = Array(5).fill(0) as number[];

type RequestOptions = {
  cookie?: string;
  method?: string;
  body?: unknown;
  bytes?: Uint8Array;
  offset?: number;
};
async function request<T = unknown>(path: string, status: number, options: RequestOptions = {}) {
  const headers = new Headers({ Origin: origin.origin });
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.bytes) headers.set("Content-Type", "application/octet-stream");
  if (options.offset !== undefined) headers.set("Upload-Offset", String(options.offset));
  const response = await fetch(new URL(path, origin), {
    headers,
    method: options.method ?? "GET",
    redirect: "manual",
    body: options.bytes
      ? new Uint8Array(options.bytes)
      : options.body === undefined
        ? undefined
        : JSON.stringify(options.body),
  });
  const raw = Buffer.from(await response.arrayBuffer());
  assert.equal(
    response.status,
    status,
    (options.method ?? "GET") + " " + path + " " + raw.toString("utf8").slice(0, 400),
  );
  return {
    response,
    raw,
    data: (response.headers.get("content-type")?.includes("application/json")
      ? JSON.parse(raw.toString())
      : null) as T,
  };
}

async function login(email: string) {
  const { response } = await request("/api/auth/sign-in/email", 200, {
    method: "POST",
    body: { email, password },
  });
  const cookie = response.headers
    .getSetCookie()
    .find((line) => /^better-auth\.session_token=/.test(line))
    ?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function createUser(role: "ADMIN" | "USER", name: string, planId: string, hash: string) {
  const id = randomUUID();
  const email = name + "-" + fixture + "@example.invalid";
  await db.user.create({
    data: {
      email,
      id,
      name,
      role,
      emailVerified: true,
      accountSetupPromptHandledAt: new Date(),
      accounts: { create: { accountId: id, providerId: "credential", password: hash } },
      subscriptions: {
        create: { planId, status: "TRIAL", startedAt: new Date(), expiresAt: new Date(Date.now() + 3600000) },
      },
    },
  });
  users.push(id);
  return { id, email, cookie: await login(email) };
}

function documents() {
  const widths = [4, 7, 4, 4, 4, 4, 4, 4, 3, 5];
  const ids = widths.flatMap((width, index) =>
    Array.from({ length: width }, (_, i) => index + 2 + "." + (i + 1)),
  );
  const articles = Array.from({ length: 10 }, (_, index) => "Part " + (index + 1));
  const rows = [
    { lessonId: "1.1", title: "Intro fixture", nextLessonId: null },
    ...ids.map((lessonId, index) => ({
      lessonId,
      title: "Fixture " + lessonId,
      nextLessonId: ids[index + 1] ?? null,
      sourceStatus: index < 12 ? "READY" : index < 38 ? "PLANNED" : "RECORDING_REQUIRED",
    })),
  ];
  return {
    [sourceFiles[0]]: JSON.stringify({ rows }),
    [sourceFiles[1]]: "# Synthetic order for integration test",
    [sourceFiles[2]]: JSON.stringify({ rows: rows.filter(({ lessonId }) => lessonId.startsWith("3.")) }),
    [sourceFiles[3]]: "<article><h2>Intro</h2><p>Scene narration</p><script>ignored()</script></article>",
    [sourceFiles[4]]: articles
      .map((title) => "<article><h2>" + title + "</h2><p>Lesson narration</p></article>")
      .join(""),
    [sourceFiles[5]]:
      "# Transcript\n\n" + articles.map((title) => "## " + title + "\n\nLesson narration").join("\n"),
  };
}

async function makeVideo(folder: string, seconds: number) {
  const path = join(folder, "test-" + seconds + ".mp4");
  await mediaTools(process.env.ACADEMY_FFMPEG || "ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=640x540:rate=24",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=44100",
    "-t",
    String(seconds),
    "-c:v",
    "libx264",
    "-threads",
    "2",
    "-preset",
    "ultrafast",
    "-b:v",
    "700k",
    "-pix_fmt",
    "yuv420p",
    "-y",
    path,
  ]);
  return readFile(path);
}

async function upload(id: string, cookie: string, bytes: Buffer) {
  const { data } = await request<{ id: string }>(admin + "/lesson/" + id + "/upload", 200, {
    cookie,
    method: "POST",
    body: { size: bytes.length },
  });
  const path = admin + "/upload/" + data.id;
  const first = Math.min(512 * 1024, Math.floor(bytes.length / 2));
  const head = { cookie, method: "PUT", bytes: bytes.subarray(0, first), offset: 0 };
  await request(path, 200, head);
  await request(path, 200, head);
  assert.equal((await request<{ receivedBytes: number }>(path, 200, { cookie })).data.receivedBytes, first);
  await request(path, 409, { ...head, offset: first + 1 });
  for (let offset = first; offset < bytes.length; offset += 1024 * 1024) {
    await request(path, 200, {
      cookie,
      method: "PUT",
      bytes: bytes.subarray(offset, offset + 1024 * 1024),
      offset,
    });
  }
  return data.id;
}

const quality = { picture: true, sound: true, captions: true, charts: true, recordingEvidence: "" };
const captions = Buffer.from("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nEnglish test subtitle\n");
async function decorate(id: string, versionId: string, cookie: string, revision: number, evidence = "") {
  const endpoint = admin + "/version/" + versionId;
  await request(endpoint + "/captions", 422, { cookie, method: "PUT", bytes: Buffer.from("bad caption") });
  await request(endpoint + "/captions", 200, { cookie, method: "PUT", bytes: captions });
  await request(endpoint + "/review", 200, {
    cookie,
    method: "PUT",
    body: { revision, review: { ...quality, recordingEvidence: evidence } },
  });
  await request(admin + "/preview/" + versionId + "/master.m3u8", 200, { cookie });
  assert.equal((await db.academyVideoVersion.findUniqueOrThrow({ where: { id: versionId } })).lessonId, id);
}

const publish = (id: string, versionId: string, revision: number, cookie: string, status = 200) =>
  request<{ revision: number }>(admin + "/lesson/" + id + "/publish", status, {
    cookie,
    method: "POST",
    body: { versionId, revision },
  });
const play = (id: string, versionId: string, cookie: string, status = 200) =>
  request<PlaybackLease>(learner + "/lesson/" + id + "/play", status, {
    cookie,
    method: "POST",
    body: { versionId },
  });
const lesson = (id: string, cookie: string, status = 200) =>
  request<ManagedLesson>(learner + "/lesson/" + id, status, { cookie });
function report(
  lease: PlaybackLease,
  cookie: string,
  sequence: number,
  kind: string,
  positionMs: number,
  status = 200,
) {
  return request<{ watched: number; positionMs: number; viewed: boolean }>(
    learner + "/stream/" + lease.token + "/report",
    status,
    { cookie, method: "POST", body: { sequence, kind, positionMs } },
  );
}
function quizAttempt(
  id: string,
  revision: number,
  cookie: string,
  selected: number[],
  status = 200,
  requestId = randomUUID(),
) {
  return request<{ score: number; passed: boolean }>(learner + "/lesson/" + id + "/quiz", status, {
    cookie,
    method: "POST",
    body: { revision, requestId, answers: selected },
  });
}

async function watchAndEnd(id: string, versionId: string, cookie: string, durationMs: number, pauseAt = 0) {
  let { data: lease } = await play(id, versionId, cookie);
  let sequence = 1;
  if (pauseAt) {
    await report(lease, cookie, sequence++, "playing", lease.resumeMs);
    await wait(pauseAt);
    await report(lease, cookie, sequence, "pause", pauseAt);
    await report(lease, cookie, sequence + 1, "sample", pauseAt + 500, 409);
    const previous = lease;
    ({ data: lease } = await play(id, versionId, cookie));
    assert.equal(lease.resumeMs, pauseAt);
    await report(previous, cookie, sequence + 1, "playing", pauseAt, 409);
    sequence = 1;
  }
  await report(lease, cookie, sequence++, "playing", lease.resumeMs);
  let position = lease.resumeMs;
  while (position + 1800 < durationMs) {
    await wait(1800);
    position += 1800;
    await report(lease, cookie, sequence++, "sample", position);
  }
  await wait(durationMs - position);
  assert.equal((await report(lease, cookie, sequence, "end", durationMs)).data.watched, 100);
}

async function standaloneUpload(
  adminCookie: string,
  learnerCookie: string,
  videoBytes: Buffer,
  cover: Buffer,
) {
  const path = admin + "/videos";
  const title = "English upload fixture";
  await request(path, 403, {
    cookie: learnerCookie,
    method: "POST",
    body: { id: randomUUID(), title, size: videoBytes.length },
  });
  const executablePath = process.env.ACADEMY_TEST_CHROMIUM;
  if (executablePath) {
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
      const name = adminCookie.slice(0, adminCookie.indexOf("="));
      const value = adminCookie.slice(adminCookie.indexOf("=") + 1);
      const context = await browser.newContext();
      await context.addCookies([{ name, value, url: origin.origin }]);
      const page = await context.newPage();
      await page.goto(origin.origin + "/admin/academy");
      await page.getByText("Total students", { exact: true }).waitFor();
      for (const title of [
        "Courses & Modules",
        "Video Manager",
        "Placement Tests",
        "Quiz Manager",
        "Student Progress",
        "Video Security",
        "Learning Settings",
      ]) {
        await page.getByRole("button", { name: title, exact: true }).click();
        await page.getByRole("heading", { name: title, exact: true }).waitFor();
      }
      await page.getByRole("heading", { name: "Automatic Publishing" }).waitFor();
      await page.getByText(/Placement blocks new students/).waitFor();
      await page.getByRole("button", { name: "Video Manager", exact: true }).click();
      await page.getByRole("button", { name: "Validate & Publish All Ready Lessons" }).click();
      await page.getByRole("button", { name: "Confirm eligible batch" }).waitFor();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("button", { name: "Bulk module import" }).click();
      await page.locator("input[multiple]").setInputFiles([
        {
          name: "Inguardy-Module-3-Index.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify({ lessons: [{ lessonId: "3.11", title: "Index test" }] })),
        },
        {
          name: "Inguardy-Lesson-3-11-Transcript.md",
          mimeType: "text/markdown",
          buffer: Buffer.from("Test text"),
        },
      ]);
      await page.getByRole("button", { name: "Import selected drafts" }).click();
      await page.getByText(/Drafts saved/).waitFor();
      await page.goto(origin.origin + "/admin/academy/managed");
      await page.getByText("No videos yet.").waitFor();
      assert.equal(await page.getByText("Import production files", { exact: true }).count(), 0);
      const form = page.locator('div[lang="en"]').locator("form");
      await form
        .getByLabel("Video", { exact: true })
        .setInputFiles({ name: title + ".mp4", mimeType: "video/mp4", buffer: videoBytes });
      await form
        .getByLabel("Cover image")
        .setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: cover });
      await form
        .getByLabel("English subtitles")
        .setInputFiles({ name: "captions.vtt", mimeType: "text/vtt", buffer: captions });
      await form.getByRole("button", { name: "Upload video", exact: true }).click();
      await page.getByText("Upload complete. The video is queued for processing.").waitFor();
      await page.getByText(title, { exact: true }).waitFor();
      assert.ok(await processNextVideo());
      await page.getByText(/Video ready.*Cover added.*Subtitles added/).waitFor();
      await page.getByRole("button", { name: "Edit cover or subtitles" }).click();
      await page
        .locator("li")
        .getByLabel("English subtitles")
        .setInputFiles({ name: "updated.vtt", mimeType: "text/vtt", buffer: captions });
      await page.getByText("Subtitles saved.").waitFor();
    } finally {
      await browser.close();
    }
  } else {
    const id = randomUUID();
    const options = { cookie: adminCookie, method: "POST", body: { id, title, size: videoBytes.length } };
    await request(path, 200, options);
    await request(path, 200, options);
    await request(admin + "/version/" + id + "/cover", 200, {
      cookie: adminCookie,
      method: "PUT",
      bytes: cover,
    });
    await request(admin + "/version/" + id + "/captions", 200, {
      cookie: adminCookie,
      method: "PUT",
      bytes: captions,
    });
    await request(admin + "/upload/" + id, 200, {
      cookie: adminCookie,
      method: "PUT",
      bytes: videoBytes,
      offset: 0,
    });
    assert.ok(await processNextVideo());
  }
  const item = await db.academyLesson.findFirstOrThrow({
    where: { courseId: videoLibraryId },
    include: { versions: true },
  });
  assert.equal(await db.academyLesson.count({ where: { courseId: videoLibraryId } }), 1);
  assert.equal(item.titleEn, title);
  assert.equal(item.published, false);
  assert.equal(item.versions[0].state, "READY");
  const assets = assetSchema.parse(item.versions[0].assets);
  assert.ok(assets.cover && assets.captions);
  await lesson(item.id, learnerCookie, 403);
  console.log("English standalone upload with cover and WebVTT passed before any course import");
}

async function browserFlow(cookie: string, startId: string) {
  const executablePath = process.env.ACADEMY_TEST_CHROMIUM;
  if (!executablePath) {
    console.log("Browser flow skipped: ACADEMY_TEST_CHROMIUM is unset");
    return;
  }
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    async function pageFor(mobile = false) {
      const name = cookie.slice(0, cookie.indexOf("="));
      const value = cookie.slice(cookie.indexOf("=") + 1);
      const context = await browser.newContext(mobile ? devices["Pixel 7"] : {});
      await context.addCookies([{ name, value, url: origin.origin }]);
      const page = await context.newPage();
      await page.goto(origin.origin + "/dashboard/academy");
      return { context, page };
    }

    const { page, context } = await pageFor();
    page.on("response", (response) => {
      if (response.url().endsWith("/report") && response.status() === 409) {
        console.log("Browser playback rejected report", response.request().postDataJSON());
      }
    });
    await page.getByRole("button", { name: "Start placement assessment" }).click();
    await page.getByRole("radio", { name: "A", exact: true }).check();
    await page.getByRole("button", { name: "Submit answers" }).click();
    await page.getByRole("button", { name: "Start Learning" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return video && !video.paused && video.currentTime > 2.3;
    });
    const video = page.locator("video");
    assert.ok(
      await video.evaluate((element) => {
        const media = element as HTMLVideoElement;
        return (
          !media.controls && media.playsInline && media.disablePictureInPicture && media.playbackRate === 1
        );
      }),
    );
    await video.evaluate((element) => {
      (element as HTMLVideoElement).currentTime = 6;
    });
    await page.getByRole("button", { name: "Play", exact: true }).waitFor();
    await page.waitForFunction(() => (document.querySelector("video")?.currentTime ?? 10) < 5);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return video && !video.paused && video.currentTime > 3;
    });
    await context.setOffline(true);
    await page.getByRole("button", { name: "Play", exact: true }).waitFor();
    await context.setOffline(false);
    await page.reload();
    await page.getByRole("button", { name: "Open lesson" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Submit answers" }).waitFor({ timeout: 30000 });
    const radios = page.getByRole("radio", { name: "A", exact: true });
    for (const control of await radios.all()) await control.check();
    await page.getByRole("button", { name: "Submit answers" }).click();
    await page.getByText(/Great work! You passed/).waitFor();
    assert.equal((await lesson(startId, cookie)).data.completed, true);
    await context.close();

    const android = await pageFor(true);
    const section = android.page
      .locator("details")
      .filter({ has: android.page.locator("summary").filter({ hasText: "Retail Liquidity" }) });
    if (!(await section.evaluate((el) => (el as HTMLDetailsElement).open)))
      await section.locator("summary").click();
    assert.ok(await android.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    await android.page.getByRole("button", { name: /3\.7.*Fixture/ }).click();
    await android.page.getByRole("button", { name: "Play", exact: true }).click();
    await android.page.waitForFunction(() => {
      const element = document.querySelector("video");
      return element && element.playsInline && !element.paused && element.currentTime > 0.5;
    });
    await android.page.getByRole("button", { name: "Pause", exact: true }).click();
    await android.context.close();

    console.log(
      "Browser: Chrome desktop playback, keyboard, seek, offline, quiz; Pixel 7 emulated inline play/pause",
    );
  } finally {
    await browser.close();
  }
}

async function run() {
  assert.equal(
    await db.academyLesson.count({ where: { courseId: { in: courses } } }),
    0,
    "Use an empty, isolated Academy database",
  );
  const directory = await mkdtemp(join(tmpdir(), "inguardy-academy-fixtures-"));
  const plan = await db.plan.create({
    data: {
      slug: "managed-test-" + fixture,
      name: "Academy trial",
      priceUSDT: 0,
      durationDays: 7,
      isTrial: true,
    },
  });
  try {
    const hash = await hashPassword(password);
    const operator = await createUser("ADMIN", "operator", plan.id, hash);
    const student = await createUser("USER", "student", plan.id, hash);
    const outsider = await createUser("USER", "outsider", plan.id, hash);
    const { cookie } = student;
    const adminCookie = operator.cookie;
    await request(admin, 401);
    await request(admin, 403, { cookie });
    await request(courseUrl, 401);
    const catalog = (body: object, status = 200) =>
      request<{ id: string; lessonId: string }>(admin + "/catalog", status, {
        method: "POST",
        cookie: adminCookie,
        body,
      });
    const courseId = "integration-path";
    const config = {
      kind: "course",
      slug: courseId,
      titleEn: "Integration path",
      titleFa: "",
      description: "",
      cover: "",
      difficulty: "",
      language: "en",
      minutes: 0,
      sort: 99,
      status: "DRAFT",
      access: ["ACTIVE"],
      grants: [],
      watermark: false,
      allowReview: false,
    };
    await catalog(config);
    await catalog(config, 409);
    await request(learner + "/course/" + courseId, 403, { cookie });
    const moduleInput = {
      kind: "module",
      courseId,
      number: 3,
      title: "Module",
      description: "",
      objectives: "",
      difficulty: "",
      prerequisite: null,
      sort: 1,
      published: true,
    };
    await catalog({ ...moduleInput, revision: 1 });
    await catalog({ ...moduleInput, revision: 2, number: 5, sort: 2 });
    await catalog({ kind: "move", courseId, revision: 3, module: 5, before: 3 });
    const lessonInput = {
      kind: "lesson",
      courseId,
      revision: 4,
      moduleNumber: 3,
      sourceId: "3.10",
      titleEn: "Fixture",
      titleFa: "",
      descriptionEn: "",
      descriptionFa: "",
      objectives: "",
      resources: "",
      passPercent: 80,
      quizSize: 5,
      completion: null,
      retryLimit: 2,
      sort: 1,
    };
    const item = await catalog(lessonInput);
    await catalog({ ...lessonInput, revision: 5 }, 409);
    const fileUrl = admin + "/lesson/" + item.data.lessonId;
    await request(admin + "/publishing/" + courseId, 403, { cookie });
    await request(admin + "/pipeline/" + courseId, 403, { cookie });
    const settingsResponse = await request<{ selected: boolean }>(admin + "/publishing/" + courseId, 200, {
      cookie: adminCookie,
    });
    assert.equal(settingsResponse.data.selected, false);
    await request(admin + "/pipeline/" + courseId, 409, {
      cookie: adminCookie,
      method: "POST",
      body: { action: "publish", ids: [item.data.lessonId] },
    });
    await request(fileUrl + "/files", 200, {
      cookie: adminCookie,
      method: "POST",
      body: { revision: 1, questions: quiz, transcript: "Fixture" },
    });
    await request(fileUrl + "/answer-key", 403, {
      cookie,
      method: "POST",
      body: { revision: 2, answerKey: answers },
    });
    await request(fileUrl + "/answer-key", 200, {
      cookie: adminCookie,
      method: "POST",
      body: { revision: 2, answerKey: answers },
    });
    const idQuiz = quiz.map((_, n) => ({
      id: "q" + n,
      prompt: "Test " + n,
      options: ["a", "b", "c", "d"].map((id) => ({ id, text: id })),
    }));
    await request(fileUrl + "/files", 200, {
      cookie: adminCookie,
      method: "POST",
      body: { revision: 3, lessonId: "3.10", questions: idQuiz },
    });
    await request(fileUrl + "/answer-key", 200, {
      cookie: adminCookie,
      method: "POST",
      body: {
        revision: 4,
        lessonId: "3.10",
        answers: idQuiz
          .map((q, n) => ({ questionId: q.id, correctOptionId: n ? "a" : "b", explanation: "secret" + n }))
          .reverse(),
      },
    });
    const imported = (
      await request<{ answerKey: number[]; questions: { explanation: { en: string } }[] }>(fileUrl, 200, {
        cookie: adminCookie,
      })
    ).data;
    assert.deepEqual(imported.answerKey, [1, 0, 0, 0, 0]);
    assert.equal(imported.questions[0].explanation.en, "secret0");
    await request(admin + "/overview?from=2026-12-01&to=2026-12-31", 200, { cookie: adminCookie });
    await request(admin + "/students", 200, { cookie: adminCookie });
    console.log("Admin catalog, reordering, duplicates, quiz file and private key separation passed");
    const short = await makeVideo(directory, 8);
    const coverPath = join(directory, "cover.png");
    await mediaTools(process.env.ACADEMY_FFMPEG || "ffmpeg", [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "color=navy:size=128x72",
      "-frames:v",
      "1",
      "-threads",
      "1",
      "-y",
      coverPath,
    ]);
    await standaloneUpload(adminCookie, cookie, short, await readFile(coverPath));
    const docs = documents();
    const previewUrl = admin + "/import";
    const settingsUrl = admin + "/course/technical";
    const preview = await request<{ digest: string; differences: string[]; missing: string[] }>(
      previewUrl,
      200,
      { cookie: adminCookie, method: "POST", body: { documents: docs } },
    );
    assert.deepEqual(preview.data.differences, []);
    assert.deepEqual(preview.data.missing, []);
    const importer = {
      cookie: adminCookie,
      method: "POST",
      body: { documents: docs, digest: preview.data.digest },
    };
    assert.equal(
      (await request<{ result: { created: number } }>(previewUrl, 200, importer)).data.result.created,
      44,
    );
    const items = await db.academyLesson.findMany({
      where: { courseId: "technical" },
      orderBy: { position: "asc" },
    });
    const first = items.find(({ sourceId }) => sourceId === "3.7")!;
    const next = items.find(({ sourceId }) => sourceId === "4.1")!;
    const last = items.find(({ sourceId }) => sourceId === "11.5")!;
    assert.equal(first.nextLessonId, "4.1");
    assert.equal(last.nextLessonId, null);
    assert.equal(items.length, 43);
    assert.equal(
      items.some(({ published }) => published),
      false,
    );

    assert.equal((await request<ManagedCourse>(courseUrl, 200, { cookie })).data.phase, "CONFIGURING");
    const settings = {
      revision: 1,
      policy: "VIDEO_AND_QUIZ",
      placement: {
        questions: [privateQuestion],
        ranges: [
          { min: 0, max: 0, lessonId: "11.5" },
          { min: 1, max: 100, lessonId: "3.7" },
        ],
      },
      finalExam: { questions: [privateQuestion], passPercent: 100, retry: true },
    };
    await request(settingsUrl, 422, {
      cookie: adminCookie,
      method: "PUT",
      body: {
        ...settings,
        placement: {
          ...settings.placement,
          ranges: [{ min: 0, max: 100, lessonId: "1.1" }],
        },
      },
    });
    await request(settingsUrl, 200, { cookie: adminCookie, method: "PUT", body: settings });
    const unplaced = await request<ManagedCourse>(courseUrl, 200, { cookie });
    assert.equal(unplaced.data.phase, "PLACEMENT");
    assert.equal(unplaced.data.lessons.length, 0);
    assert.doesNotMatch(unplaced.raw.toString(), /correctIndex|FIXTURE_PRIVATE_KEY/);
    await lesson(first.id, cookie, 403);
    const placement = (value: number, cookie: string) =>
      request(courseUrl + "/placement", 200, {
        cookie,
        method: "POST",
        body: { revision: 2, requestId: randomUUID(), answers: [value] },
      });
    await placement(0, cookie);
    await placement(1, cookie);
    const started = (await request<ManagedCourse>(courseUrl, 200, { cookie })).data;
    assert.equal(started.continueId, first.id);
    assert.equal(started.lessons.find(({ id }) => id === first.id)?.ready, false);
    assert.equal(started.lessons[0].access, "EXEMPT");
    assert.equal(started.lessons[0].completed, false);
    assert.equal(
      (await db.academyEnrollment.findFirstOrThrow({ where: { userId: student.id } })).placementScore,
      100,
    );
    await lesson(next.id, cookie, 403);

    const saveDraft = (id: string, title: string) =>
      request<{ revision: number }>(admin + "/lesson/" + id, 200, {
        cookie: adminCookie,
        method: "PUT",
        body: {
          revision: 1,
          title: localized(title),
          production: { ...emptyProduction, transcript: "Manually edited transcript." },
          questions: quiz,
          answerKey: answers,
        },
      });
    const { data: edited } = await saveDraft(first.id, "Fixture edited 3.7");
    assert.equal(
      (await request<{ result: { created: number } }>(previewUrl, 200, importer)).data.result.created,
      0,
    );
    assert.equal(
      (await db.academyLesson.findUniqueOrThrow({ where: { id: first.id } })).titleEn,
      "Fixture edited 3.7",
    );

    const long = await makeVideo(directory, 36);
    const version = await upload(first.id, adminCookie, short);
    await publish(first.id, version, edited.revision, adminCookie, 409);
    await processNextVideo();
    const processed = await db.academyVideoVersion.findUniqueOrThrow({ where: { id: version } });
    assert.equal(processed.state, "READY", processed.error ?? "");
    assert.ok(processed.durationMs);
    await publish(first.id, version, edited.revision, adminCookie, 409);
    await request(admin + "/version/" + version + "/cover", 200, {
      cookie: adminCookie,
      method: "PUT",
      bytes: await readFile(coverPath),
    });
    await decorate(first.id, version, adminCookie, edited.revision);
    const { data: originalPublication } = await publish(first.id, version, edited.revision, adminCookie);

    const openOriginal = (await play(first.id, version, cookie)).data;
    assert.equal(
      (await request(learner + "/lesson/" + first.id + "/cover", 200, { cookie })).response.headers.get(
        "content-type",
      ),
      "image/png",
    );
    await request(openOriginal.playlist, 403, { cookie: outsider.cookie });
    await request(openOriginal.playlist, 403, { cookie: await login(student.email) });
    assert.match((await request(openOriginal.playlist, 200, { cookie })).raw.toString(), /v1\.m3u8/);
    await lesson(first.id, outsider.cookie, 403);
    assert.equal((await lesson(first.id, cookie)).data.quiz, null);
    await quizAttempt(first.id, originalPublication.revision, cookie, answers, 403);

    const replacement = await upload(first.id, adminCookie, long);
    assert.equal((await lesson(first.id, cookie)).data.versionId, version);
    await request(openOriginal.playlist, 200, { cookie });
    await processNextVideo();
    await decorate(first.id, replacement, adminCookie, originalPublication.revision);
    const { data: replaced } = await publish(
      first.id,
      replacement,
      originalPublication.revision,
      adminCookie,
    );
    await request(openOriginal.playlist, 403, { cookie });
    const replacementLease = (await play(first.id, replacement, cookie)).data;
    const streamPath = replacementLease.playlist.replace("master.m3u8", "");
    await request(streamPath + "v0-00008.ts", 425, { cookie });
    await request(streamPath + "v0-00000.ts", 200, { cookie });
    assert.equal((await request(streamPath + "v0.key", 200, { cookie })).raw.length, 16);
    await request(streamPath + "v0.key", 401);
    await request(streamPath + "original.mp4", 404, { cookie });
    await report(replacementLease, cookie, 1, "end", 36000, 409);
    await report(replacementLease, cookie, 1, "playing", 0);
    await report(replacementLease, cookie, 2, "end", 36000, 409);
    await report(replacementLease, cookie, 1, "sample", 0, 409);
    await db.academyPlayback.update({
      where: { token: replacementLease.token },
      data: { expiresAt: new Date(0) },
    });
    await request(streamPath + "v0.m3u8", 403, { cookie });
    const { data: restored } = await publish(first.id, version, replaced.revision, adminCookie);
    await watchAndEnd(first.id, version, cookie, processed.durationMs, 900);
    const quizDetail = await lesson(first.id, cookie);
    assert.equal(quizDetail.data.quiz?.questions.length, 5);
    assert.doesNotMatch(quizDetail.raw.toString(), /correctIndex|FIXTURE_PRIVATE_KEY/);
    assert.deepEqual((await quizAttempt(first.id, restored.revision, cookie, [0, 0, 0, 1, 1])).data, {
      score: 60,
      passed: false,
    });
    await lesson(next.id, cookie, 403);
    const duplicate = randomUUID();
    const results = await Promise.all(
      [0, 1].map(() => quizAttempt(first.id, restored.revision, cookie, [0, 0, 0, 0, 1], 200, duplicate)),
    );
    assert.deepEqual(
      results.map(({ data }) => data),
      [
        { score: 80, passed: true },
        { score: 80, passed: true },
      ],
    );
    assert.equal(await db.academyAttempt.count({ where: { userId: student.id, lessonId: first.id } }), 2);
    await lesson(next.id, cookie, 403);
    assert.equal((await lesson(first.id, cookie)).data.next, null);
    assert.equal((await play(first.id, version, cookie)).data.resumeMs, 0);
    assert.ok(
      (await db.academyProgress.findFirstOrThrow({ where: { userId: student.id, lessonId: first.id } }))
        .passedAt,
    );

    await placement(1, outsider.cookie);
    const lastDraft = (await saveDraft(last.id, "Terminal fixture")).data;
    const terminalVersion = await upload(last.id, adminCookie, short);
    await processNextVideo();
    await decorate(last.id, terminalVersion, adminCookie, lastDraft.revision);
    await publish(last.id, terminalVersion, lastDraft.revision, adminCookie, 409);
    await decorate(
      last.id,
      terminalVersion,
      adminCookie,
      lastDraft.revision,
      "Fixture only: owner's recording at 00:00",
    );
    const terminal = (await publish(last.id, terminalVersion, lastDraft.revision, adminCookie)).data;
    const examBody = { revision: 2, requestId: randomUUID(), answers: [0] };
    await request(courseUrl + "/final", 403, { cookie: outsider.cookie, method: "POST", body: examBody });
    await watchAndEnd(last.id, terminalVersion, outsider.cookie, processed.durationMs);
    assert.deepEqual((await quizAttempt(last.id, terminal.revision, outsider.cookie, answers)).data, {
      score: 100,
      passed: true,
    });
    const terminalLesson = (await lesson(last.id, outsider.cookie)).data;
    assert.equal(terminalLesson.next, null);
    assert.ok((await request<ManagedCourse>(courseUrl, 200, { cookie: outsider.cookie })).data.final);
    await request(courseUrl + "/final", 200, {
      cookie: outsider.cookie,
      method: "POST",
      body: { ...examBody, requestId: randomUUID(), answers: [1] },
    });
    await request(courseUrl + "/final", 200, { cookie: outsider.cookie, method: "POST", body: examBody });
    const final = (await request<ManagedCourse>(courseUrl, 200, { cookie: outsider.cookie })).data;
    assert.deepEqual(final.finalResult, { score: 100, passed: true });
    assert.equal(final.final, null);
    console.log(
      "HTTP and worker: import, placement, resumed upload, encrypted ABR, access/expiry/buffer, quiz boundaries, replacement, 3.7 → 4.1, and 11.5 → final passed",
    );

    if (process.env.ACADEMY_TEST_CHROMIUM) {
      const browser = await createUser("USER", "browser", plan.id, hash);
      await browserFlow(browser.cookie, first.id);
    }

    const videoOnly = await createUser("USER", "video-only", plan.id, hash);
    await placement(0, videoOnly.cookie);
    await request(settingsUrl, 200, {
      cookie: adminCookie,
      method: "PUT",
      body: { ...settings, revision: 2, policy: "VIDEO_ONLY" },
    });
    await watchAndEnd(first.id, version, videoOnly.cookie, processed.durationMs);
    const completed = (await lesson(first.id, videoOnly.cookie)).data;
    assert.equal(completed.completed, true);
    assert.equal(completed.quiz, null);
    assert.equal(completed.next?.id, last.id);
    assert.equal(await db.academyAttempt.count({ where: { userId: videoOnly.id } }), 0);
    console.log("Video-only policy unlocks the next lesson with no quiz attempt");
    await catalog({
      kind: "exam",
      courseId: "technical",
      revision: 3,
      number: 3,
      exam: { questions: [privateQuestion], passPercent: 100, retry: true },
    });
    const moduleStudent = await createUser("USER", "module-exam", plan.id, hash);
    await request(courseUrl + "/placement", 200, {
      cookie: moduleStudent.cookie,
      method: "POST",
      body: { revision: 4, requestId: randomUUID(), answers: [0] },
    });
    await watchAndEnd(first.id, version, moduleStudent.cookie, processed.durationMs);
    const moduleTask = (await lesson(first.id, moduleStudent.cookie)).data;
    assert.equal(moduleTask.quiz?.kind, "module");
    await lesson(last.id, moduleStudent.cookie, 403);
    await quizAttempt(first.id, moduleTask.quiz!.revision, moduleStudent.cookie, [0]);
    assert.equal((await lesson(first.id, moduleStudent.cookie)).data.next?.id, last.id);
    await db.subscription.updateMany({
      where: { userId: moduleStudent.id },
      data: { expiresAt: new Date(0) },
    });
    await lesson(first.id, moduleStudent.cookie, 403);
    assert.ok(
      (await db.academyProgress.findFirstOrThrow({ where: { userId: moduleStudent.id, lessonId: first.id } }))
        .completedAt,
    );
    const change = {
      kind: "student",
      courseId: "technical",
      revision: 4,
      userId: moduleStudent.id,
      lessonId: first.id,
      action: "reset-progress",
    };
    await catalog(change, 422);
    await catalog({ ...change, confirm: true });
    assert.equal(
      (await db.academyProgress.findFirstOrThrow({ where: { userId: moduleStudent.id, lessonId: first.id } }))
        .completedAt,
      null,
    );
    console.log("Module exam, subscription expiry, preserved progress and confirmed reset passed");
  } finally {
    await db.academyActivity.deleteMany({ where: { courseId: { in: courses }, userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.academyVideoVersion.deleteMany({ where: { lesson: { courseId: { in: courses } } } });
    await db.academyLesson.deleteMany({ where: { courseId: { in: courses } } });
    await db.academyCourse.deleteMany({ where: { id: { in: courses } } });
    await db.plan.delete({ where: { id: plan.id } });
  }
}

run()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
