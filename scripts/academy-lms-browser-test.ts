import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { chromium } from "playwright-core";
import { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from "@zip.js/zip.js";
import { PrismaClient } from "@prisma/client";
import { mediaTools } from "../src/server/academy/version-media";
import { processNextVideo } from "../src/server/academy/video-worker";
import { hlsSchema } from "../src/server/academy/hls";

const url = new URL(process.env.ACADEMY_TEST_ORIGIN!);
assert.equal(url.hostname, "127.0.0.1");
const dbUrl = new URL(process.env.DATABASE_URL!);
assert.equal(dbUrl.hostname, url.hostname);
assert.equal(process.env.DIRECT_URL, process.env.DATABASE_URL);
assert.match(dbUrl.pathname, /^\/inguardy_academy_test_[a-z0-9_]+$/);
assert.ok(process.env.ACADEMY_MEDIA_DIR);
const db = new PrismaClient();
const courseId = "qa-" + randomUUID();
const email = courseId + "@example.invalid";
const id = randomUUID(),
  password = randomUUID();
const out = resolve(".runtime/lms/smoke");
async function main() {
  await mkdir(out, { recursive: true });
  assert.equal(await db.academyVideoVersion.count(), 0);
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ACADEMY_TEST_CHROMIUM,
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  try {
    await db.user.create({
      data: {
        id,
        name: "Academy QA",
        email,
        emailVerified: true,
        role: "ADMIN",
        accounts: {
          create: { accountId: id, providerId: "credential", password: await hashPassword(password) },
        },
      },
    });
    const res = await page.request.post(url.origin + "/api/auth/sign-in/email", {
      data: { email, password },
      headers: { Origin: url.origin },
    });
    assert.equal(res.status(), 200);
    await page.goto(url.origin + "/admin/academy");
    await page.getByText("Total students", { exact: true }).waitFor();
    await page.screenshot({ path: join(out, "overview.png") });
    await click("Courses & Modules");
    await click("New course");
    await page.locator('input[name="titleEn"]').fill("Course verification");
    await page.locator('input[name="slug"]').fill(courseId);
    await click("Save course");
    await click("New module");
    await page.locator('input[name="number"]').fill("10");
    await page.locator('input[name="title"]').fill("Module verification");
    await page.locator('input[name="published"]').check();
    await click("Save module");
    await page
      .getByText(/Module verification/)
      .first()
      .waitFor();
    await click("New lesson");
    await page.locator('input[name="sourceId"]').fill("10.10");
    await page.locator('input[name="titleEn"]').fill("Lesson verification");
    await click("Save lesson");
    await page.getByText(/10\.10 · Lesson verification/).waitFor();
    await click("Video Manager");
    await click("Bulk module import");
    const source = join(out, "source.mp4");
    await mediaTools(process.env.ACADEMY_FFMPEG || "ffmpeg", [
      "-y",
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=1920x1080:rate=24",
      "-t",
      "3",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      source,
    ]);
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    const add = (name: string, content: Uint8Array) =>
      writer.add("module/Inguardy-Lesson-10-11-" + name, new Uint8ArrayReader(content));
    await add("Chart-Study-English.mp4", await readFile(source));
    await add("English.srt", Buffer.from("1\n00:00:00,100 --> 00:00:01,000\nTest\n"));
    await add("Transcript.txt", Buffer.from("Fixture transcript"));
    const file = Buffer.from(await writer.close());
    await page
      .locator("input[multiple]")
      .setInputFiles({ name: "lesson.zip", mimeType: "application/zip", buffer: file });
    await page.getByText(/1920×1080/).waitFor();
    await page.screenshot({ path: join(out, "zip.png") });
    await click("Import selected drafts");
    await page.getByText(/Drafts saved/).waitFor();
    assert.ok(await processNextVideo());
    const video = await db.academyVideoVersion.findFirstOrThrow({
      where: { lesson: { courseId, sourceId: "10.11" } },
    });
    assert.equal(video.state, "READY", video.error ?? "Job failed");
    assert.deepEqual(
      hlsSchema.parse(video.hls).variants.map((v) => v.height),
      [360, 480, 720, 1080],
    );
    assert.ok((video.assets as { cover?: string }).cover);
    assert.ok((video.assets as { captions?: string }).captions);
    await page.evaluate(() => localStorage.setItem("tradivix-dashboard-theme", "dark"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.waitForSelector("html.dark");
    await page.getByText("Total students", { exact: true }).waitFor();
    await page.screenshot({ path: join(out, "mobile-dark.png") });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    assert.deepEqual(errors, []);
    console.log(
      "Admin UI creation, ZIP preview and upload, SRT, generated cover, four renditions, desktop light and mobile dark passed",
    );
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(-600), errors);
    await page.screenshot({ path: join(out, "error.png") });
    throw e;
  } finally {
    await browser.close();
    await db.academyActivity.deleteMany({ where: { courseId, userId: id } });
    await db.academyVideoVersion.deleteMany({ where: { lesson: { courseId } } });
    await db.academyLesson.deleteMany({ where: { courseId } });
    await db.academyCourse.deleteMany({ where: { id: courseId } });
    await db.user.deleteMany({ where: { id } });
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
