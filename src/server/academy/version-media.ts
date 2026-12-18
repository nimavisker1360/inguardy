import sharp from "sharp";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { assetSchema, videoLibraryId } from "@/lib/academy/production";
import { AcademyError, catalogLock } from "./service";

export const maxUploadBytes = 1536 * 1024 * 1024;
export const chunkBytes = 4 * 1024 * 1024;
const maxCoverBytes = 5 * 1024 * 1024;
const maxVttBytes = 512 * 1024;
export const mediaTools = promisify(execFile);

export async function versionDirectory(id: string) {
  const directory = process.env.ACADEMY_MEDIA_DIR;
  if (!directory || !isAbsolute(directory) || !z.uuid().safeParse(id).success)
    throw new AcademyError(503, "storageUnavailable");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const root = await realpath(directory);
  const publicRoot = await realpath(resolve("public"));
  const toRoot = relative(publicRoot, root);
  const toPublic = relative(root, publicRoot);
  const outside = (path: string) => isAbsolute(path) || path === ".." || path.startsWith(".." + sep);
  if (!outside(toRoot) || !outside(toPublic)) throw new AcademyError(503, "storageUnavailable");
  const folder = resolve(root, "managed", id);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  if (relative(root, await realpath(folder)) !== relative(root, folder))
    throw new AcademyError(503, "storageUnavailable");
  return folder;
}

export async function rawBytes(request: Request, limit: number) {
  if (!request.body) throw new AcademyError(400, "invalidInput");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new AcademyError(413, "uploadTooLarge");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new AcademyError(400, "invalidInput");
  return Buffer.concat(chunks, size);
}

export async function startUpload(lessonId: string, userId: string, size: number, language = "en") {
  const lesson = await prisma.academyLesson.findFirst({
    where: { id: lessonId, courseId: { not: null } },
    select: { id: true },
  });
  if (!lesson) throw new AcademyError(404, "notFound");
  const id = randomUUID();
  const folder = await versionDirectory(id);
  await writeFile(resolve(folder, "original"), "", { flag: "wx", mode: 0o600 });
  return prisma.academyVideoVersion.create({
    data: { id, lessonId, language, uploadedBy: userId, uploadBytes: size },
  });
}

export async function startLibraryUpload(
  userId: string,
  { id, title, size }: { id: string; title: string; size: number },
) {
  const folder = await versionDirectory(id);
  const original = resolve(folder, "original");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    const existing = await tx.academyVideoVersion.findUnique({
      where: { id },
      include: { lesson: { select: { courseId: true } } },
    });
    if (existing) {
      if (
        existing.uploadedBy !== userId ||
        existing.lesson.courseId !== videoLibraryId ||
        existing.uploadBytes !== size
      ) {
        throw new AcademyError(409, "uploadOffset");
      }
      return { id, receivedBytes: existing.receivedBytes, uploadBytes: existing.uploadBytes };
    }
    await writeFile(original, "", { flag: "a", mode: 0o600 });
    await tx.academyCourse.upsert({
      where: { id: videoLibraryId },
      update: {},
      create: { id: videoLibraryId, titleEn: "Video Library", titleFa: "", policy: "VIDEO_ONLY" },
    });
    const position = (await tx.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0;
    const lesson = await tx.academyLesson.create({
      data: {
        titleEn: title,
        titleFa: "",
        courseId: videoLibraryId,
        sourceId: id,
        position: position + 1,
        watchPercent: 100,
      },
    });
    return tx.academyVideoVersion.create({
      data: { id, lessonId: lesson.id, uploadedBy: userId, uploadBytes: size },
      select: { id: true, receivedBytes: true, uploadBytes: true },
    });
  });
}

export async function uploadVersion(id: string, userId: string) {
  const item = await prisma.academyVideoVersion.findFirst({ where: { id, uploadedBy: userId } });
  if (!item) throw new AcademyError(404, "notFound");
  return item;
}

export async function addChunk(id: string, userId: string, offset: number, bytes: Buffer) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-upload'), hashtext(${id}))::text`;
      const item = await tx.academyVideoVersion.findFirst({ where: { id, uploadedBy: userId } });
      if (!item) throw new AcademyError(404, "notFound");
      const next = offset + bytes.length;
      if (offset < item.receivedBytes && next <= item.receivedBytes) {
        const original = await open(resolve(await versionDirectory(id), "original"), "r");
        try {
          const stored = Buffer.alloc(bytes.length);
          const read = await original.read(stored, 0, bytes.length, offset);
          if (read.bytesRead !== bytes.length || !stored.equals(bytes))
            throw new AcademyError(409, "The selected file differs from the uploaded prefix.");
          return { receivedBytes: item.receivedBytes, state: item.state };
        } finally {
          await original.close();
        }
      }
      if (item.state !== "UPLOADING" || offset !== item.receivedBytes || next > item.uploadBytes) {
        throw new AcademyError(409, "uploadOffset");
      }
      const folder = await versionDirectory(id);
      const file = await open(resolve(folder, "original"), "r+");
      try {
        if ((await file.stat()).size < offset) throw new AcademyError(409, "storageUnavailable");
        await file.truncate(offset);
        let written = 0;
        while (written < bytes.length) {
          const result = await file.write(bytes, written, bytes.length - written, offset + written);
          if (!result.bytesWritten) throw new AcademyError(503, "storageUnavailable");
          written += result.bytesWritten;
        }
        await file.sync();
      } finally {
        await file.close();
      }
      const state = next === item.uploadBytes ? "QUEUED" : "UPLOADING";
      await tx.academyVideoVersion.update({
        where: { id },
        data: { receivedBytes: next, state, availableAt: new Date() },
      });
      return { receivedBytes: next, state };
    },
    { timeout: 15000 },
  );
}

export async function validateCover(bytes: Buffer) {
  const [extension] = imageFormat(bytes);
  const decoder = sharp(bytes, { limitInputPixels: 12000000, failOn: "warning" });
  const { format, width, height } = await decoder.metadata();
  if (
    format !== (extension === "jpg" ? "jpeg" : extension) ||
    !width ||
    !height ||
    width > 4096 ||
    height > 4096
  )
    throw new Error("Unsupported cover dimensions or image format");
  await decoder.resize({ width: 64, withoutEnlargement: true }).raw().toBuffer();
  return extension;
}
function imageFormat(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ["png", "png_pipe"];
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ["jpg", "jpeg_pipe"];
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP")
    return ["webp", "webp_pipe"];
  throw new AcademyError(422, "invalidAsset");
}

export function convertSrt(bytes: Buffer) {
  const srt = bytes
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!/^(?:\d+\n)?\d{2}:\d{2}:\d{2},\d{3} --> /.test(srt)) throw new AcademyError(422, "invalidAsset");
  const vtt = Buffer.from(
    "WEBVTT\n\n" + srt.replace(/^(.* --> .*)$/gm, (line) => line.replace(/,(\d{3})/g, ".$1")) + "\n",
  );
  captionDuration(vtt);
  return vtt;
}

export function captionDuration(bytes: Buffer) {
  let value: string;
  try {
    value = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n/g, "\n");
  } catch {
    throw new AcademyError(422, "invalidAsset");
  }
  if (!/^WEBVTT(?:[ \t][^\n]*)?\n/.test(value) || value.includes("\0"))
    throw new AcademyError(422, "invalidAsset");
  const time = "(?:(\\d{2,}):)?([0-5]\\d):([0-5]\\d)\\.(\\d{3})";
  const timing = new RegExp("^" + time + " +--> +" + time + "(?:[ \\t].*)?$");
  const timestamp = (groups: string[]) =>
    (Number(groups[0] ?? 0) * 3600 + Number(groups[1]) * 60 + Number(groups[2])) * 1000 + Number(groups[3]);
  let lastStart = -1;
  let lastEnd = -1;
  const lines = value.split("\n");
  for (const [index, line] of lines.entries()) {
    if (!line.includes("-->")) continue;
    if (!lines[index + 1]?.trim() || lines[index + 1].includes("-->"))
      throw new AcademyError(422, "invalidAsset");
    const match = timing.exec(line);
    if (!match) throw new AcademyError(422, "invalidAsset");
    const start = timestamp(match.slice(1, 5));
    const end = timestamp(match.slice(5, 9));
    if (start < lastStart || end <= start || !Number.isSafeInteger(end))
      throw new AcademyError(422, "invalidAsset");
    lastStart = start;
    lastEnd = Math.max(lastEnd, end);
  }
  if (lastEnd < 0) throw new AcademyError(422, "invalidAsset");
  return lastEnd;
}

export async function saveAsset(id: string, kind: "cover" | "captions", request: Request) {
  const current = await prisma.academyVideoVersion.findUnique({
    where: { id },
    select: { state: true, durationMs: true, snapshot: true },
  });
  if (!current) throw new AcademyError(404, "notFound");
  if (!editableAssets(current)) throw new AcademyError(409, "reviewUnavailable");
  let bytes = await rawBytes(request, kind === "cover" ? maxCoverBytes : maxVttBytes);
  if (kind === "captions" && request.headers.get("x-subtitle") === "srt") bytes = convertSrt(bytes);
  let extension = "vtt";
  if (kind === "cover") {
    try {
      extension = await validateCover(bytes);
    } catch {
      throw new AcademyError(422, "invalidThumbnail");
    }
  }
  const subtitleEnd = kind === "captions" ? captionDuration(bytes) : null;
  if (subtitleEnd !== null && current.durationMs && subtitleEnd > current.durationMs)
    throw new AcademyError(422, "invalidAsset");
  const key = kind + "-" + randomUUID() + "." + extension;
  const path = resolve(await versionDirectory(id), key);
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-upload'), hashtext(${id}))::text`;
      const item = await tx.academyVideoVersion.findUnique({ where: { id } });
      if (!item || !editableAssets(item)) throw new AcademyError(409, "reviewUnavailable");
      if (subtitleEnd !== null && item.durationMs && subtitleEnd > item.durationMs)
        throw new AcademyError(422, "invalidAsset");
      const lang = new URL(request.url).searchParams.get("language") ?? "en";
      if (!/^[a-z]{2}$/.test(lang)) throw new AcademyError(422, "invalidAsset");
      const assets = assetSchema.parse(item.assets ?? {});
      if (kind === "captions" && lang !== "en") {
        if (item.state !== "READY") throw new AcademyError(409, "reviewUnavailable");
        if (!assets.tracks?.[lang] && Object.keys(assets.tracks ?? {}).length >= 6)
          throw new AcademyError(422, "invalidAsset");
        assets.tracks = { ...assets.tracks, [lang]: key };
      } else assets[kind] = key;
      return tx.academyVideoVersion.update({
        where: { id },
        data: {
          assets,
          review: Prisma.DbNull,
          reviewState: "NOT_REVIEWED",
          checkedAt: null,
          validatingAt: null,
          ...(item.state === "READY" && kind === "captions" ? { error: null } : {}),
        },
      });
    });
  } catch (error) {
    await unlink(path).catch(() => undefined);
    throw error;
  }
}

function editableAssets(item: { state: string; snapshot: unknown }) {
  return !item.snapshot && (item.state === "UPLOADING" || item.state === "READY");
}

export async function originalSize(id: string) {
  return (await stat(resolve(await versionDirectory(id), "original"))).size;
}
