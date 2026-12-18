import { spawn } from "node:child_process";
import { availableParallelism, freemem } from "node:os";
import { readFileSync } from "node:fs";
import { processValidation } from "./publication";
import { storeSegments } from "./storage";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, statfs, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { assetSchema } from "@/lib/academy/production";
import prisma from "@/lib/prisma";
import { parseVariant, type Hls } from "./hls";
import { mediaTools, originalSize, versionDirectory } from "./version-media";

const maxAttempts = 3;
const lease = 3 * 60 * 1000;
function limit(file: string, fallback: number) {
  try {
    const group =
      readFileSync("/proc/self/cgroup", "utf8")
        .split("\n")
        .find((x) => x.startsWith("0::"))
        ?.slice(3) ?? "/";
    const [amount, period] = readFileSync(join("/sys/fs/cgroup", group, file), "utf8")
      .trim()
      .split(" ")
      .map(Number);
    return amount > 0 ? amount / (period || 1) : fallback;
  } catch {
    return fallback;
  }
}
export function concurrency() {
  const requested = Number(process.env.ACADEMY_WORKER_CONCURRENCY) || 1;
  const cpu = Math.min(
    availableParallelism(),
    limit("cpu.max", Infinity),
    Number(process.env.ACADEMY_CPU_BUDGET) || 2,
  );
  const memory = Math.min(
    freemem() - 1024 ** 3,
    limit("memory.max", Infinity),
    (Number(process.env.ACADEMY_MEMORY_MB) || 2200) * 1048576,
  );
  return Math.max(1, Math.floor(Math.min(4, requested, cpu / 2, memory / (1200 * 1048576))));
}
const preset = ["fast", "faster", "veryfast"].find((x) => x === process.env.ACADEMY_PRESET) ?? "veryfast";
function encode(args: string[], cwd: string, report: (time: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.env.ACADEMY_FFMPEG || "ffmpeg",
      ["-progress", "pipe:1", "-nostats", ...args],
      { cwd, windowsHide: true, timeout: toolOptions.timeout },
    );
    let buffer = "",
      stderr = "",
      advanced = Date.now(),
      last = 0;
    const watchdog = setInterval(() => {
      if (Date.now() - advanced > 180000) child.kill();
    }, 15000);
    child.once("close", () => clearInterval(watchdog));
    child.stdout.on("data", (data) => {
      buffer += data.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines)
        if (line.startsWith("out_time_us=")) {
          const time = Number(line.slice(12));
          if (Number.isFinite(time) && time > last) {
            last = time;
            advanced = Date.now();
            report(time / 1e6);
          }
        }
    });
    child.stderr.on("data", (data) => {
      stderr = (stderr + data).slice(-1000);
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(Object.assign(Error("Encoding failed"), { stderr })),
    );
  });
}
const toolOptions = { timeout: 45 * 60 * 1000, windowsHide: true, maxBuffer: 512 * 1024 };
const videoFormat = "mov,matroska,webm";
const videoMetadata = z.object({
  format: z.object({
    duration: z.coerce
      .number()
      .min(2)
      .max(4 * 3600),
  }),
  streams: z.array(
    z.object({
      codec_type: z.string(),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      disposition: z.object({ attached_pic: z.number().optional() }).optional(),
    }),
  ),
});

async function claimJob(now: Date) {
  await prisma.academyVideoVersion.updateMany({
    where: { state: "PROCESSING", attempts: { gte: maxAttempts }, availableAt: { lte: now } },
    data: { state: "FAILED", claimId: null, error: "Worker lease expired after the last attempt." },
  });
  return prisma.$transaction(async (tx) => {
    const [candidate] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "AcademyVideoVersion"
      WHERE "state" IN ('QUEUED', 'PROCESSING') AND "availableAt" <= ${now} AND "attempts" < ${maxAttempts}
      ORDER BY "availableAt", "createdAt"
      LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!candidate) return null;
    return tx.academyVideoVersion.update({
      where: { id: candidate.id },
      data: {
        attempts: { increment: 1 },
        startedAt: now,
        finishedAt: null,
        percent: 0,
        error: null,
        processingLog: { push: now.toISOString() + " · Claimed for processing · " + preset },
        state: "PROCESSING",
        claimId: randomUUID(),
        availableAt: new Date(now.getTime() + lease),
      },
    });
  });
}

export async function processNextVideo() {
  if (freemem() < 1024 ** 3) return false;
  const job = await claimJob(new Date());
  if (!job || !job.claimId) return false;
  let progress = 0,
    lastProgress = Date.now();
  const owner = { id: job.id, claimId: job.claimId, state: "PROCESSING" };
  const beat = setInterval(() => {
    if (Date.now() - lastProgress > 45 * 60000) return;
    void prisma.academyVideoVersion
      .updateMany({ where: owner, data: { percent: progress, availableAt: new Date(Date.now() + lease) } })
      .catch((e) => console.error("Worker heartbeat", job.id, e));
  }, 5000);
  let ready = false;
  try {
    if (job.uploadBytes !== (await originalSize(job.id))) throw new Error("Stored upload is incomplete.");
    const folder = await versionDirectory(job.id);
    const original = resolve(folder, "original");
    const { stdout } = await mediaTools(
      process.env.ACADEMY_FFPROBE || "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        videoFormat,
        "-show_entries",
        "format=duration:stream=codec_type,width,height:stream_disposition=attached_pic",
        "-of",
        "json",
        original,
      ],
      { ...toolOptions, timeout: 30000 },
    );
    const info = videoMetadata.parse(JSON.parse(stdout));
    const sourceIndex = info.streams.findIndex(
      (stream) => stream.codec_type === "video" && stream.disposition?.attached_pic !== 1,
    );
    const source = info.streams[sourceIndex];
    const width = source?.width ?? 0;
    const height = source?.height ?? 0;
    if (width < 64 || height < 64 || width > 4096 || height > 4096)
      throw new Error("Video dimensions must be between 64 and 4096 pixels.");
    const renditionHeight = [360, 480, 720, 1080].filter((value) => value <= height);
    if (!renditionHeight.length) renditionHeight.push(height - (height % 2));
    const disk = await statfs(folder);
    const estimate = renditionHeight.length * info.format.duration * 650000;
    if (disk.bavail * disk.bsize < estimate * concurrency() + 3 * 1024 ** 3)
      throw new Error("Insufficient storage for encoding.");
    const weights = renditionHeight.map((h) => h * h + 120000);
    const total = weights.reduce((a, b) => a + b, 0);
    let done = 0;
    const hls: Hls = { directory: "hls-" + job.claimId, variants: [] };
    const output = resolve(folder, hls.directory);
    await mkdir(output, { mode: 0o700 });
    for (const [index, targetHeight] of renditionHeight.entries()) {
      const targetWidth = Math.max(2, Math.round((width * targetHeight) / height / 2) * 2);
      const videoRate =
        targetHeight <= 360 ? 750 : targetHeight <= 540 ? 1500 : targetHeight <= 720 ? 2800 : 4800;
      const variant = "v" + index;
      await writeFile(join(output, variant + ".key"), randomBytes(16), { mode: 0o600 });
      await writeFile(join(output, variant + ".keyinfo"), variant + ".key\n" + variant + ".key\n", {
        mode: 0o600,
      });
      await encode(
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-nostdin",
          "-xerror",
          "-threads",
          "4",
          "-filter_threads",
          "2",
          "-protocol_whitelist",
          "file",
          "-format_whitelist",
          videoFormat,
          "-noautorotate",
          "-i",
          original,
          "-map",
          "0:" + sourceIndex,
          "-map",
          "0:a:0?",
          "-sn",
          "-dn",
          "-t",
          String(info.format.duration + 0.2),
          "-vf",
          "scale=" + targetWidth + ":" + targetHeight + ",setsar=1,fps=24",
          "-c:v",
          "libx264",
          "-preset",
          preset,
          "-threads",
          "4",
          "-pix_fmt",
          "yuv420p",
          "-g",
          "96",
          "-keyint_min",
          "96",
          "-sc_threshold",
          "0",
          "-crf",
          "18",
          "-maxrate",
          videoRate + "k",
          "-bufsize",
          videoRate * 2 + "k",
          "-c:a",
          "aac",
          "-ac",
          "2",
          "-b:a",
          "96k",
          "-f",
          "hls",
          "-hls_time",
          "4",
          "-hls_playlist_type",
          "vod",
          "-hls_segment_filename",
          variant + "-%05d.ts",
          "-hls_key_info_file",
          variant + ".keyinfo",
          variant + ".m3u8",
        ],
        output,
        (time) => {
          lastProgress = Date.now();
          progress = Math.max(
            progress,
            Math.floor((95 * (done + weights[index] * Math.min(1, time / info.format.duration))) / total),
          );
        },
      );
      const segments = parseVariant(await readFile(join(output, variant + ".m3u8"), "utf8"), index);
      for (const index of segments.keys()) {
        const file = await stat(join(output, variant + "-" + String(index).padStart(5, "0") + ".ts"));
        if (file.size < 16 || file.size % 16 !== 0) throw new Error("Invalid encrypted HLS segment.");
      }
      done += weights[index];
      progress = Math.floor((done * 95) / total);
      const event = new Date().toISOString() + " · " + targetHeight + "p encoded";
      if (
        !(
          await prisma.academyVideoVersion.updateMany({
            where: owner,
            data: { percent: progress, processingLog: { push: event } },
          })
        ).count
      )
        return true;
      console.info(job.id, event);
      hls.variants.push({
        width: targetWidth,
        height: targetHeight,
        bandwidth: (videoRate + 150) * 1000,
        segments,
      });
    }
    const durationMs = Math.round(
      Math.max(...hls.variants.map(({ segments }) => segments.reduce((sum, value) => sum + value, 0))) * 1000,
    );
    if (Math.abs(durationMs - info.format.duration * 1000) > 1000)
      throw new Error("Encoded duration differs from the source.");
    lastProgress = Date.now();
    hls.storage = await storeSegments(output, job.id + "/" + hls.directory);
    const assets = assetSchema.parse(job.assets ?? {});
    if (!assets.cover) {
      const name = "cover-" + randomUUID() + ".jpg";
      await mediaTools(
        process.env.ACADEMY_FFMPEG || "ffmpeg",
        [
          "-v",
          "error",
          "-nostdin",
          "-protocol_whitelist",
          "file",
          "-format_whitelist",
          videoFormat,
          "-ss",
          "1",
          "-i",
          original,
          "-map",
          "0:" + sourceIndex,
          "-frames:v",
          "1",
          "-vf",
          "scale='min(960,iw)':-2",
          join(folder, name),
        ],
        toolOptions,
      );
      if ((await stat(join(folder, name))).size) assets.cover = name;
    }
    const result = await prisma.academyVideoVersion.updateMany({
      where: { id: job.id, claimId: job.claimId },
      data: {
        state: "READY",
        assets,
        percent: 100,
        claimId: null,
        hls,
        durationMs,
        finishedAt: new Date(),
        checkedAt: null,
        validatingAt: null,
        error: null,
        processingLog: { push: new Date().toISOString() + " · Processing complete" },
      },
    });
    ready = result.count === 1;
  } catch (error) {
    console.error("Processing failed", job.id, error);
    const message =
      error instanceof z.ZodError
        ? "Unsupported video format or duration (2 seconds to 4 hours)."
        : error instanceof Error && "stderr" in error
          ? "FFmpeg/FFprobe failed. Verify the worker installation and video format."
          : error instanceof Error &&
              /^(Insufficient storage|Stored upload|Video dimensions|Encoded duration|Invalid encrypted|Expected a complete|Invalid HLS|No HLS)/.test(
                error.message,
              )
            ? error.message
            : "Video processing failed. Verify storage access and worker configuration.";
    await prisma.academyVideoVersion.updateMany({
      where: { id: job.id, claimId: job.claimId },
      data: {
        state: job.attempts >= maxAttempts ? "FAILED" : "QUEUED",
        claimId: null,
        error: message,
        finishedAt: new Date(),
        processingLog: { push: new Date().toISOString() + " · " + message },
        availableAt: new Date(Date.now() + job.attempts * 30000),
      },
    });
  } finally {
    clearInterval(beat);
  }
  if (ready) await processValidation(job.id);
  return true;
}
