import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Prisma } from "@prisma/client";
import prisma from "../src/lib/prisma";
import { defaults } from "../src/lib/academy/publication";
import { emptyProduction } from "../src/lib/academy/production";
import { batch, manageVersion, pipeline, savePublishing } from "../src/server/academy/pipeline";
import { processNextVideo } from "../src/server/academy/video-worker";
import { processValidation, evaluate } from "../src/server/academy/publication";
import { startUpload, addChunk, mediaTools } from "../src/server/academy/version-media";
import { getManagedCourse, getManagedLesson } from "../src/server/academy/managed";

const db = new URL(process.env.DATABASE_URL!);
assert.equal(db.hostname, "127.0.0.1");
assert.match(db.pathname, /^\/inguardy_academy_test_[a-z0-9_]+$/);
assert.equal(process.env.DATABASE_URL, process.env.DIRECT_URL);
const id = randomUUID(),
  user = randomUUID();
const text = (en: string) => ({ en, fa: "" });
const question = {
  prompt: text("Test"),
  options: ["A", "B", "C", "D"].map(text),
  explanation: text("secret"),
  correctIndex: 1,
};
async function test() {
  const dir = await mkdtemp(join(tmpdir(), "academy-release-"));
  const file = join(dir, "test.mp4");
  await mediaTools(process.env.ACADEMY_FFMPEG || "ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x240:rate=24",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=400",
    "-t",
    "3",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    file,
  ]);
  const bytes = await readFile(file);
  await prisma.user.create({
    data: { id: user, email: user + "@example.invalid", name: "Isolated publication test" },
  });
  await prisma.academyCourse.create({
    data: {
      id,
      titleEn: "Test",
      titleFa: "",
      access: ["FREE"],
      status: "DRAFT",
      modules: { create: { number: 1, sort: 1, title: "One", published: false } },
    },
  });
  const start = (await prisma.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0;
  const ids: string[] = [];
  for (let i = 1; i <= 4; i++) {
    const l = await prisma.academyLesson.create({
      data: {
        courseId: id,
        sourceId: "1." + i,
        moduleNumber: 1,
        titleEn: "Test " + i,
        titleFa: "",
        position: start + i,
        questions: Array(5).fill(question),
        production: emptyProduction,
      },
    });
    ids.push(l.id);
  }
  const upload = async (index: number) => {
    const v = await startUpload(ids[index], user, bytes.length);
    await addChunk(v.id, user, 0, bytes);
    return v.id;
  };
  const first = await upload(0);
  const abandoned = await startUpload(ids[0], user, bytes.length);
  await manageVersion(abandoned.id, { action: "cancel", receivedBytes: 0 }, user);
  await manageVersion(abandoned.id, { action: "archive", receivedBytes: 0 }, user);
  await processNextVideo();
  const version = (id: string) => prisma.academyVideoVersion.findUniqueOrThrow({ where: { id } });
  const processed = await version(first);
  assert.equal(processed.state, "READY", processed.error ?? "");
  assert.deepEqual(processed.validationErrors, ["Missing subtitles."]);
  await prisma.academyVideoVersion.update({ where: { id: first }, data: { assets: Prisma.DbNull } });
  assert.match((await evaluate(first, "validate")).errors.join(), /Missing thumbnail/);
  await prisma.academyVideoVersion.update({ where: { id: first }, data: { assets: processed.assets! } });
  const rules = {
    ...defaults,
    mode: "AUTOMATIC_AFTER_VALIDATION" as const,
    manual: false,
    enabled: true,
    subtitles: false,
  };
  await savePublishing(
    id,
    {
      global: defaults,
      globalRevision: 0,
      revision: 1,
      override: rules,
      selected: true,
      placementPolicy: "OPTIONAL",
      showFuture: true,
    },
    user,
  );
  await processValidation(first);
  assert.equal((await version(first)).review, null);
  assert.equal((await version(first)).reviewState, "MANUAL_REVIEW_NOT_REQUIRED");
  assert.equal((await version(first)).active, true);
  assert.equal((await pipeline(id)).status, "PUBLISHED");
  await prisma.academyCourse.update({ where: { id }, data: { placementPolicy: "REQUIRED" } });
  await assert.rejects(getManagedCourse(user, id, false, true));
  assert.equal((await getManagedCourse(user, id)).phase, "CONFIGURING");
  await prisma.academyCourse.update({ where: { id }, data: { placementPolicy: "FIRST_ELIGIBLE" } });
  assert.equal((await getManagedCourse(user, id)).canStart, true);
  await prisma.academyCourse.update({ where: { id }, data: { placementPolicy: "OPTIONAL" } });
  const startCourse = await getManagedCourse(user, id, false, true);
  assert.equal(startCourse.continueId, ids[0]);
  assert.equal(startCourse.lessons[1].access, "LOCKED");
  assert.equal(startCourse.lessons[0].completed, false);
  assert.equal((await getManagedLesson(user, ids[0])).quiz, null);
  const second = await upload(1);
  await processNextVideo();
  assert.equal((await version(second)).automatic, true);
  await assert.rejects(getManagedLesson(user, ids[1]));
  await prisma.academyCourse.update({ where: { id }, data: { autoSelected: false } });
  const third = await upload(2);
  await processNextVideo();
  assert.equal((await version(third)).active, false);
  const fourth = await upload(3);
  await prisma.academyVideoVersion.update({ where: { id: fourth }, data: { state: "FAILED", attempts: 3 } });
  await batch(id, { ids, action: "retry" }, user);
  const preview = await batch(id, { ids, action: "validate" }, user);
  assert.equal(preview.summary["Already published"], 2);
  assert.equal(preview.summary["Ready to publish"], 1);
  assert.equal(preview.summary["Waiting in queue"], 1);
  const command = { action: "publish" as const, ids, remaining: true, confirmation: preview.confirmation };
  assert.deepEqual((await batch(id, command, user)).issues, []);
  await assert.rejects(batch(id, command, user));
  assert.equal((await version(fourth)).publishPending, true);
  await prisma.academyVideoVersion.update({
    where: { id: fourth },
    data: { state: "PROCESSING", claimId: randomUUID(), availableAt: new Date(0), attempts: 1 },
  });
  await prisma.$disconnect();
  await processNextVideo();
  assert.equal((await version(fourth)).active, true);
  assert.equal((await version(fourth)).attempts, 2);
  assert.equal((await version(first)).attempts, 1);
  const other = await startUpload(ids[0], user, bytes.length);
  await addChunk(other.id, user, 0, bytes.subarray(0, 64));
  await assert.rejects(addChunk(other.id, user, 0, Buffer.alloc(64)));
  await assert.rejects(manageVersion(other.id, { action: "archive", receivedBytes: 64 }, user));
  await manageVersion(other.id, { action: "cancel", receivedBytes: 64 }, user);
  await manageVersion(other.id, { action: "resume", receivedBytes: 64 }, user);
  await addChunk(other.id, user, 0, bytes.subarray(0, 64));
  assert.equal((await version(other.id)).receivedBytes, 64);
  assert.equal((await version(abandoned.id)).state, "ABANDONED");
  assert.equal(await prisma.academyLesson.count({ where: { courseId: id, published: true } }), 4);
  console.log(
    "Passed · validation, archive, automatic and bulk publishing, duplicate confirmation, expired lease recovery, enrollment and locked access",
  );
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.academyActivity.deleteMany({ where: { courseId: id } });
    await prisma.user.deleteMany({ where: { id: user } });
    await prisma.academyVideoVersion.deleteMany({ where: { lesson: { courseId: id } } });
    await prisma.academyLesson.deleteMany({ where: { courseId: id } });
    await prisma.academyCourse.deleteMany({ where: { id } });
    await prisma.$disconnect();
  });
