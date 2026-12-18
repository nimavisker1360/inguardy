import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { validMediaKey } from "@/lib/academy/content";

export const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

const mimeTypes: Record<string, string> = {
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".vtt": "text/vtt; charset=utf-8",
  ".ts": "video/mp2t",
  ".key": "application/octet-stream",
};

export async function resolveMedia(key: string | null) {
  const directory = process.env.ACADEMY_MEDIA_DIR;
  if (!directory || !isAbsolute(directory) || !key || !validMediaKey(key)) return null;
  const mime = mimeTypes[extname(key).toLowerCase()];
  if (!mime) return null;

  try {
    const root = await realpath(directory);
    const path = await realpath(resolve(root, key));
    const withinRoot = relative(root, path);
    if (!withinRoot || isAbsolute(withinRoot) || withinRoot === ".." || withinRoot.startsWith(`..${sep}`)) return null;
    const file = await stat(path);
    return file.isFile() && file.size > 0 ? { path, size: file.size, mime } : null;
  } catch {
    return null;
  }
}

export function parseMediaRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return null;
  return { start, end };
}

export function mediaResponse(
  request: Request,
  file: NonNullable<Awaited<ReturnType<typeof resolveMedia>>>,
) {
  const { path, size, mime } = file;
  const headers = new Headers({
    ...privateHeaders,
    "Accept-Ranges": "bytes",
    "Content-Type": mime,
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  const header = request.headers.get("range");
  const range = header ? parseMediaRange(header, size) : null;
  if (header && !range) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  headers.set("Content-Length", String(range ? range.end - range.start + 1 : size));
  const stream = request.method === "HEAD" ? null : Readable.toWeb(createReadStream(path, range ?? {}));
  return new Response(stream as ReadableStream<Uint8Array> | null, { status: range ? 206 : 200, headers });
}
