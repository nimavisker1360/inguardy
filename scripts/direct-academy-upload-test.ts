import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "@prisma/client";
import { chromium } from "playwright-core";

const origin = new URL(process.env.ACADEMY_TEST_ORIGIN ?? "http://127.0.0.1:3087");
const database = new URL(process.env.DATABASE_URL ?? "");
assert.equal(origin.hostname, "127.0.0.1");
assert.equal(origin.protocol, "http:");
assert.equal(database.hostname, "127.0.0.1");
assert.match(database.pathname, /^\/inguardy_academy_test_[a-z0-9_]+$/);
assert.equal(process.env.DIRECT_URL, process.env.DATABASE_URL);
const media = process.env.ACADEMY_MEDIA_DIR;
assert.ok(media && isAbsolute(media));
const executablePath = process.env.ACADEMY_TEST_CHROMIUM;
assert.ok(executablePath, "ACADEMY_TEST_CHROMIUM is required.");
const db = new PrismaClient();
const ffmpeg = promisify(execFile);

async function run() {
  const id = randomUUID();
  const email = "direct-academy-" + id + "@example.invalid";
  const password = "Academy-upload-fixture-" + id;
  const title = "Upload fixture " + id;
  const directory = await mkdtemp(join(tmpdir(), "inguardy-upload-fixture-"));
  const videoPath = join(directory, "clip.mp4");
  const coverPath = join(directory, "cover.png");
  const tool = process.env.ACADEMY_FFMPEG || "ffmpeg";
  await ffmpeg(tool, ["-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=size=640x540:rate=24",
    "-t", "8", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-b:v", "2200k", "-pix_fmt", "yuv420p", videoPath]);
  await ffmpeg(tool, ["-v", "error", "-nostdin", "-f", "lavfi", "-i", "color=navy:size=128x72",
    "-frames:v", "1", "-threads", "1", coverPath]);
  const video = await readFile(videoPath);
  const cover = await readFile(coverPath);
  assert.ok(video.length > 1024 * 1024, "Test must transfer multiple chunks.");
  const captions = Buffer.from("WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nOriginal cue\n");
  const replacement = Buffer.from("WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nReplacement cue\n");

  assert.equal((await fetch(origin.origin + "/api/admin/academy/upload", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  })).status, 401);
  await db.user.create({ data: { id, email, name: "Academy test admin", role: "ADMIN", emailVerified: true,
    accountSetupPromptHandledAt: new Date(),
    accounts: { create: { accountId: id, providerId: "credential", password: await hashPassword(password) } },
  } });

  try {
    const login = await fetch(origin.origin + "/api/auth/sign-in/email", {
      method: "POST", headers: { Origin: origin.origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().find((line) => line.startsWith("better-auth.session_token="))?.split(";")[0];
    assert.ok(cookie);
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
      const context = await browser.newContext();
      const split = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: origin.origin }]);
      const page = await context.newPage();
      await page.goto(origin.origin + (process.env.ACADEMY_TEST_ADMIN_PAGE || "/admin/academy"), { timeout: 60000 });
      await page.getByRole("heading", { name: "Upload a video" }).waitFor();
      assert.equal(await page.getByText(/MP4 video path|WebVTT path|Video duration \(milliseconds\)/).count(), 0);
      await page.getByLabel("Video", { exact: true }).setInputFiles({ name: title + ".mp4", mimeType: "video/mp4", buffer: video });
      await page.getByLabel("Cover image").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: cover });
      await page.getByLabel("English subtitles").setInputFiles({ name: "captions.vtt", mimeType: "text/vtt", buffer: captions });
      await page.getByRole("button", { name: "Upload video", exact: true }).click();
      await page.getByText("Files saved.", { exact: true }).waitFor({ timeout: 45000 });
      const lesson = await db.academyLesson.findFirstOrThrow({ where: { titleEn: title } });
      assert.equal(lesson.published, false);
      assert.equal(lesson.durationMs, 8000);
      assert.match(lesson.videoKey ?? "", /^direct-uploads\/[a-f0-9-]+\/video\.mp4$/);
      assert.deepEqual(await readFile(join(media!, lesson.videoKey!)), video);
      assert.deepEqual(await readFile(join(media!, lesson.coverKey!)), cover);
      assert.deepEqual(await readFile(join(media!, lesson.captionsEnKey!)), captions);

      await page.getByLabel("English subtitles").setInputFiles({ name: "replacement.vtt", mimeType: "text/vtt", buffer: replacement });
      const saved = page.waitForResponse((response) => response.url().endsWith("/api/admin/academy/upload") &&
        response.request().postData()?.includes('"finish":true') === true);
      await page.getByRole("button", { name: "Upload files", exact: true }).click();
      assert.equal((await saved).status(), 200);
      const updated = await db.academyLesson.findUniqueOrThrow({ where: { id: lesson.id } });
      assert.equal(updated.videoKey, lesson.videoKey);
      assert.equal(updated.coverKey, lesson.coverKey);
      assert.notEqual(updated.captionsEnKey, lesson.captionsEnKey);
      assert.deepEqual(await readFile(join(media!, updated.captionsEnKey!)), replacement);
      console.log("Chrome: no path fields; multipart-sized MP4, cover, and VTT saved privately; subtitle replacement preserved video and cover.");
    } finally { await browser.close(); }
  } finally {
    await db.academyLesson.deleteMany({ where: { titleEn: title } });
    await db.user.delete({ where: { id } });
  }
}

run().catch((error: unknown) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());

