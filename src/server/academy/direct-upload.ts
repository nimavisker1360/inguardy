import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, open, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { AcademyError, catalogLock } from "./service";

const runTool = promisify(execFile);
const maxVideo = 1536 * 1024 * 1024;
export const uploadChunkBytes = 1024 * 1024;
export const directKinds = ["video", "cover", "captions"] as const;
type Kind = typeof directKinds[number];

const sizesSchema = z.object({
  video: z.number().int().min(0).max(maxVideo),
  cover: z.number().int().min(0).max(5 * 1024 * 1024),
  captions: z.number().int().min(0).max(512 * 1024),
});
export const directUploadInput = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(160),
  lesson: z.object({ id: z.string().min(1).max(100), revision: z.number().int().positive() }).optional(),
  sizes: sizesSchema,
}).refine(({ lesson, sizes }) => lesson ? directKinds.some((kind) => sizes[kind] > 0) : sizes.video > 0);
type UploadInput = z.infer<typeof directUploadInput>;
type Upload = UploadInput & { owner: string; offsets: z.infer<typeof sizesSchema> };

const privateNames: Record<Kind, string> = { video: "video.mp4", cover: "cover-input", captions: "captions.vtt" };
const settingsFile = "upload.json";

function outside(root: string, path: string) {
  const rel = relative(root, path);
  return isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep);
}

async function uploadFolder(id: string, create = false) {
  const path = process.env.ACADEMY_MEDIA_DIR;
  if (!path || !isAbsolute(path) || !z.uuid().safeParse(id).success) throw new AcademyError(503, "storageUnavailable");
  try {
    const root = await realpath(path);
    const publicRoot = await realpath(resolve("public"));
    if (!outside(root, publicRoot) || !outside(publicRoot, root)) throw new AcademyError(503, "storageUnavailable");
    const directory = resolve(root, "direct-uploads", id);
    if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
    if (relative(root, await realpath(directory)) !== relative(root, directory)) throw new AcademyError(503, "storageUnavailable");
    return directory;
  } catch (error) {
    if (error instanceof AcademyError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    throw new AcademyError(!create && code === "ENOENT" ? 404 : 503, !create && code === "ENOENT" ? "notFound" : "storageUnavailable");
  }
}

async function readUpload(directory: string) {
  try { return JSON.parse(await readFile(resolve(directory, settingsFile), "utf8")) as Upload; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function forOwner(upload: Upload | null, owner: string) {
  if (!upload || upload.owner !== owner) throw new AcademyError(404, "notFound");
  return upload;
}

async function writeUpload(directory: string, upload: Upload) {
  const temp = resolve(directory, randomUUID() + ".tmp");
  try {
    await writeFile(temp, JSON.stringify(upload), { mode: 0o600, flag: "wx", flush: true });
    await rename(temp, resolve(directory, settingsFile));
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

function lockUpload<T>(id: string, action: (tx: Prisma.TransactionClient) => Promise<T>, timeout = 15000) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('academy-direct-upload'), hashtext(${id}))::text`;
    return action(tx);
  }, { timeout });
}

export async function beginDirectUpload(input: UploadInput, owner: string) {
  return lockUpload(input.id, async (tx) => {
    const directory = await uploadFolder(input.id, true);
    const prior = await readUpload(directory);
    if (prior) {
      forOwner(prior, owner);
      if (JSON.stringify(prior.sizes) !== JSON.stringify(input.sizes) || prior.lesson?.id !== input.lesson?.id) {
        throw new AcademyError(409, "uploadOffset");
      }
      return { offsets: prior.offsets };
    }
    if (input.lesson) {
      const existing = await tx.academyLesson.findUnique({ where: { id: input.lesson.id } });
      if (!existing || ("courseId" in existing && existing.courseId)) throw new AcademyError(404, "notFound");
      if (existing.revision !== input.lesson.revision) throw new AcademyError(409, "contentChanged");
    }
    const offsets = { video: 0, cover: 0, captions: 0 };
    await writeUpload(directory, { ...input, owner, offsets });
    return { offsets };
  });
}

export async function readUploadChunk(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new AcademyError(400, "invalidInput");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > uploadChunkBytes) {
        await reader.cancel();
        throw new AcademyError(413, "uploadTooLarge");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new AcademyError(400, "invalidInput");
  return Buffer.concat(chunks, size);
}

export async function saveDirectChunk(id: string, owner: string, kind: Kind, offset: number, bytes: Buffer) {
  return lockUpload(id, async () => {
    const directory = await uploadFolder(id);
    const upload = forOwner(await readUpload(directory), owner);
    const received = upload.offsets[kind];
    if (offset < received && offset + bytes.length <= received) return { received };
    if (offset !== received || offset + bytes.length > upload.sizes[kind]) throw new AcademyError(409, "uploadOffset");
    const path = resolve(directory, privateNames[kind]);
    const file = await open(path, received ? "r+" : "w", 0o600);
    try {
      if ((await file.stat()).size < received) throw new AcademyError(409, "storageUnavailable");
      await file.truncate(received);
      let written = 0;
      while (written < bytes.length) {
        const result = await file.write(bytes, written, bytes.length - written, received + written);
        if (!result.bytesWritten) throw new AcademyError(503, "storageUnavailable");
        written += result.bytesWritten;
      }
      await file.sync();
    } finally { await file.close(); }
    upload.offsets[kind] += bytes.length;
    await writeUpload(directory, upload);
    return { received: upload.offsets[kind] };
  });
}

async function probeDuration(path: string) {
  try {
    const { stdout } = await runTool(process.env.ACADEMY_FFPROBE || "ffprobe", [
      "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "mov",
      "-show_entries", "format=duration:format_tags=major_brand:stream=codec_type,width,height:stream_disposition=attached_pic",
      "-of", "json", path,
    ], { timeout: 15000, maxBuffer: 256 * 1024 });
    const info = z.object({
      format: z.object({ duration: z.coerce.number().positive().max(14400), tags: z.object({ major_brand: z.string() }) }),
      streams: z.array(z.object({ codec_type: z.string(), width: z.number().optional(), height: z.number().optional(),
        disposition: z.object({ attached_pic: z.number() }).optional() })),
    }).parse(JSON.parse(stdout));
    if (!/^(?:iso[0-9a-z]|mp4[1-9]|avc1|M4V |dash|cmfc|cmfs|MSNV)$/i.test(info.format.tags.major_brand) ||
      !info.streams.some(({ codec_type, width, height, disposition }) => codec_type === "video" &&
        Boolean(width && height) && disposition?.attached_pic !== 1)) throw new Error("Invalid MP4");
    return Math.max(1, Math.round(info.format.duration * 1000));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AcademyError(503, "storageUnavailable");
    throw new AcademyError(422, "invalidVideo");
  }
}

async function prepareCover(directory: string) {
  const path = resolve(directory, privateNames.cover);
  const bytes = await readFile(path);
  let extension = "";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) extension = "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) extension = "jpg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") extension = "webp";
  if (!extension) throw new AcademyError(422, "invalidCover");
  const format = { png: "png_pipe", jpg: "jpeg_pipe", webp: "webp_pipe" }[extension]!;
  try {
    const { stdout } = await runTool(process.env.ACADEMY_FFPROBE || "ffprobe", [
      "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", format,
      "-show_entries", "stream=width,height", "-of", "json", path,
    ], { timeout: 10000, maxBuffer: 32768 });
    const { streams: [{ width, height }] } = z.object({ streams: z.array(z.object({
      width: z.number().int().min(1).max(4096), height: z.number().int().min(1).max(4096),
    })).length(1) }).parse(JSON.parse(stdout));
    if (width * height > 12000000) throw new Error("Cover is too large.");
    await runTool(process.env.ACADEMY_FFMPEG || "ffmpeg", [
      "-v", "error", "-nostdin", "-xerror", "-protocol_whitelist", "file", "-format_whitelist", format,
      "-i", path, "-frames:v", "1", "-f", "null", "-",
    ], { timeout: 10000, maxBuffer: 32768 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AcademyError(503, "storageUnavailable");
    throw new AcademyError(422, "invalidCover");
  }
  const filename = "cover." + extension;
  await copyFile(path, resolve(directory, filename));
  return filename;
}

async function validateCaptions(path: string, durationMs: number | null) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)).replace(/\r\n?/g, "\n");
    if (!/^WEBVTT(?:[ \t][^\n]*)?\n/.test(text) || text.includes("\0")) throw new Error("Invalid header");
    const stamp = "(?:(\\d{2,}):)?([0-5]\\d):([0-5]\\d)\\.(\\d{3})";
    const pattern = new RegExp("^" + stamp + "[ \\t]+-->[ \\t]+" + stamp + "(?:[ \\t].*)?$");
    const milliseconds = (groups: string[]) => (Number(groups[0] ?? 0) * 3600 + Number(groups[1]) * 60 + Number(groups[2])) * 1000 + Number(groups[3]);
    const lines = text.split("\n").filter((line) => line.includes("-->"));
    if (!lines.length) throw new Error("No cues");
    let previousStart = 0;
    for (const line of lines) {
      const match = pattern.exec(line);
      if (!match) throw new Error("Invalid timing");
      const start = milliseconds(match.slice(1, 5));
      const end = milliseconds(match.slice(5, 9));
      if (start < previousStart || end <= start || !Number.isSafeInteger(end) || (durationMs && end > durationMs + 200)) {
        throw new Error("Invalid duration");
      }
      previousStart = start;
    }
  } catch {
    throw new AcademyError(422, "invalidCaptions");
  }
}

export async function finishDirectUpload(id: string, owner: string) {
  return lockUpload(id, async (tx) => {
    const directory = await uploadFolder(id);
    const upload = forOwner(await readUpload(directory), owner);
    if (directKinds.some((kind) => upload.offsets[kind] !== upload.sizes[kind])) throw new AcademyError(409, "uploadOffset");

    const lessonId = upload.lesson?.id ?? id;
    const previous = await tx.academyLesson.findUnique({ where: { id: lessonId } });
    if (previous && ("courseId" in previous && previous.courseId)) throw new AcademyError(404, "notFound");
    if (upload.lesson && !previous) throw new AcademyError(404, "notFound");

    const prefix = "direct-uploads/" + id + "/";
    const assetKeys = {
      ...(upload.sizes.video ? { videoKey: prefix + privateNames.video } : {}),
      ...(upload.sizes.cover && previous?.coverKey?.startsWith(prefix) ? { coverKey: previous.coverKey } : {}),
      ...(upload.sizes.captions ? { captionsEnKey: prefix + privateNames.captions } : {}),
    };
    if (previous && (!upload.sizes.cover || assetKeys.coverKey) &&
      Object.entries(assetKeys).every(([field, key]) => previous[field as keyof typeof assetKeys] === key)) return { id: lessonId };
    if (previous && (!upload.lesson || previous.revision !== upload.lesson.revision)) throw new AcademyError(409, "contentChanged");

    const durationMs = upload.sizes.video ? await probeDuration(resolve(directory, privateNames.video)) : previous?.durationMs ?? null;
    if (upload.sizes.captions) await validateCaptions(resolve(directory, privateNames.captions), durationMs);
    const coverKey = upload.sizes.cover ? prefix + await prepareCover(directory) : undefined;
    const data = { ...assetKeys, ...(coverKey ? { coverKey } : {}), ...(upload.sizes.video ? { durationMs } : {}) };

    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${catalogLock}::bigint)::text`;
    if (upload.lesson) {
      const updated = await tx.academyLesson.updateMany({
        where: { id: lessonId, revision: upload.lesson.revision },
        data: { ...data, revision: { increment: 1 } },
      });
      if (!updated.count) throw new AcademyError(409, "contentChanged");
    } else {
      const position = (await tx.academyLesson.aggregate({ _max: { position: true } }))._max.position ?? 0;
      await tx.academyLesson.create({ data: { id, position: position + 1, titleEn: upload.title, titleFa: "", ...data } });
    }
    return { id: lessonId };
  }, 60000);
}

