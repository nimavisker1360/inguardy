import { createDecipheriv } from "node:crypto";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { readFile, stat } from "node:fs/promises";
import type { AcademyVideoVersion, AcademyLesson, AcademyModule, AcademyCourse } from "@prisma/client";
import { questionsSchema } from "@/lib/academy/content";
import {
  assetSchema,
  finalSchema,
  policies,
  productionSchema,
  reviewSchema,
  snapshotSchema,
  videoLibraryId,
} from "@/lib/academy/production";
import { reviewRequired, type Settings } from "@/lib/academy/publication";
import { parseVariant, hlsSchema, type Hls } from "./hls";
import { objectResponse } from "./storage";
import { captionDuration, validateCover, versionDirectory } from "./version-media";

export type Candidate = AcademyVideoVersion & {
  lesson: AcademyLesson & { course: AcademyCourse | null; module: AcademyModule | null };
};
export function reviewStatus(v: Pick<Candidate, "review" | "reviewState">, rules: Settings) {
  if (v.reviewState === "MANUALLY_REJECTED") return "MANUALLY_REJECTED";
  const r = reviewSchema.safeParse(v.review).data;
  if (r?.picture && r.sound && r.captions && r.charts) return "MANUALLY_APPROVED";
  return reviewRequired(rules) ? "NOT_REVIEWED" : "MANUAL_REVIEW_NOT_REQUIRED";
}
export function validateLesson(v: Candidate, r: Settings) {
  const errors: string[] = [];
  const l = v.lesson,
    c = l.course;
  if (!c || !l.sourceId || c.id !== l.courseId || c.status === "ARCHIVED")
    errors.push("Course is missing or archived.");
  if (c?.id !== videoLibraryId && (!l.module || l.module.courseId !== l.courseId))
    errors.push("Missing course module.");
  if (!process.env.BETTER_AUTH_SECRET?.trim() || !(c?.access.length || c?.grants.length))
    errors.push("Playback authorization or course access is missing.");
  const policy = l.completion ?? c?.policy;
  if (!policies.some((x) => x === policy)) errors.push("Invalid completion policy.");
  if (policy === "VIDEO_AND_MODULE_EXAM" && !finalSchema.safeParse(l.module?.exam).success)
    errors.push("Module exam is missing or invalid.");
  const frozen = snapshotSchema.safeParse(v.snapshot).data;
  if (v.snapshot && !frozen) errors.push("Invalid video snapshot.");
  const prod = productionSchema.safeParse(l.production).data;
  const title = frozen?.title ?? { en: l.titleEn, fa: l.titleFa };
  if (!(title.en.trim() || title.fa.trim())) errors.push("Missing lesson title.");
  const transcript = frozen?.transcript ?? prod?.transcript ?? "";
  if (r.transcript && !transcript.trim()) errors.push("Missing transcript.");
  const raw: unknown = frozen?.questions ?? l.questions;
  const parsed = questionsSchema.safeParse(raw);
  const questions = parsed.data ?? [];
  const mustQuiz = policy === "VIDEO_AND_QUIZ" || r.quiz || r.key;
  if (!frozen && l.production && !prod) errors.push("Invalid lesson production metadata.");
  if (!frozen && prod?.pendingQuiz) errors.push("Missing answer key for imported questions.");
  if (!parsed.success || (mustQuiz && !questions.length)) {
    if (
      !Array.isArray(raw) ||
      !raw.length ||
      (Array.isArray(raw) &&
        raw.some(
          (q) =>
            !Number.isInteger(q?.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options?.length,
        ))
    )
      errors.push("Missing answer key or invalid correct choice.");
    errors.push("Invalid quiz. Check the questions and server-side answers.");
  } else if (mustQuiz) {
    if (questions.length !== l.quizSize) errors.push("Invalid quiz. Expected " + l.quizSize + " questions.");
    if (questions.some((q) => q.options.length !== r.choices))
      errors.push("Invalid quiz. Expected " + r.choices + " choices per question.");
    if (l.passPercent < r.minimumScore || l.passPercent > 100)
      errors.push("Invalid quiz. Passing score must be at least " + r.minimumScore + "%.");
  }
  const assets = assetSchema.safeParse(frozen?.assets ?? v.assets ?? {}).data;
  if (!assets) errors.push("Invalid video asset references.");
  const reviewState = reviewStatus(v, r);
  if (reviewState === "MANUALLY_REJECTED") errors.push("Manual review rejected.");
  if (
    (l.moduleNumber === 11 || l.sourceStatus === "RECORDING_REQUIRED") &&
    !reviewSchema.safeParse(v.review).data?.recordingEvidence
  )
    errors.push("Recording evidence required.");
  return { errors, reviewState, snapshot: { title, transcript, questions, assets: assets ?? {} } };
}

// Decode one encrypted segment per rendition. No plaintext file or user-supplied playlist is opened by FFmpeg.
async function sample(key: Buffer, bytes: Buffer) {
  const cipher = createDecipheriv("aes-128-cbc", key, Buffer.alloc(16));
  const plain = Buffer.concat([cipher.update(bytes), cipher.final()]);
  await new Promise<void>((resolve, reject) => {
    const child = execFile(
      process.env.ACADEMY_FFMPEG || "ffmpeg",
      [
        "-v",
        "error",
        "-xerror",
        "-threads",
        "1",
        "-protocol_whitelist",
        "pipe",
        "-f",
        "mpegts",
        "-i",
        "pipe:0",
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-t",
        "0.3",
        "-f",
        "null",
        "-",
      ],
      { timeout: 15000, windowsHide: true },
      (err, _, stderr) => {
        if (err)
          reject(Error(stderr.includes("0:a:0") ? "Missing audio stream." : "Video sample is not playable."));
        else resolve();
      },
    );
    child.stdin
      ?.on("error", (e) => {
        if ((e as NodeJS.ErrnoException).code !== "EPIPE") reject(e);
      })
      .end(plain);
  });
}
async function inspectHls(v: Candidate, h: Hls, folder: string) {
  const dir = join(folder, h.directory);
  const request = async (name: string, method: string) =>
    objectResponse(new Request("https://localhost/", { method }), v.id + "/" + h.directory + "/" + name);
  const bytes = async (name: string) =>
    h.storage === "object"
      ? Buffer.from(await (await request(name, "GET")).arrayBuffer())
      : readFile(join(dir, name));
  for (const [n, variant] of h.variants.entries()) {
    const base = "v" + n;
    const playlist = await readFile(join(dir, base + ".m3u8"), "utf8").catch(() => "");
    if (!playlist.includes('URI="' + base + '.key"'))
      throw Error("Missing or invalid HLS playlist " + base + ".");
    const list = parseVariant(playlist, n);
    if (
      JSON.stringify(list) !== JSON.stringify(variant.segments) ||
      Math.abs(list.reduce((a, b) => a + b, 0) * 1000 - v.durationMs!) > 1000
    )
      throw Error("HLS playlist timing mismatch.");
    const key = await bytes(base + ".key").catch(() => null);
    if (key?.length !== 16) throw Error("Missing or invalid HLS key.");
    for (const i of list.keys()) {
      const name = base + "-" + String(i).padStart(5, "0") + ".ts";
      const size =
        h.storage === "object"
          ? Number((await request(name, "HEAD")).headers.get("content-length"))
          : (await stat(join(dir, name)).catch(() => null))?.size;
      if (!size || size % 16) throw Error("Missing or invalid HLS segment " + name + ".");
      if (!i) await sample(key, await bytes(name));
    }
  }
}
export async function validateVersion(v: Candidate, r: Settings) {
  const result = validateLesson(v, r);
  const {
    errors,
    snapshot: { assets },
  } = result;
  if (v.state !== "READY" || !v.durationMs || v.durationMs < 2000 || v.durationMs > 14401000)
    errors.push("Processing incomplete or invalid duration.");
  const folder = await versionDirectory(v.id).catch(() => null);
  if (!folder) {
    errors.push("Private media storage is unavailable.");
    return result;
  }
  const file = await stat(join(folder, "original")).catch(() => null);
  if (!file?.isFile() || !file.size || file.size !== v.uploadBytes || v.receivedBytes !== v.uploadBytes)
    errors.push("Missing video or incomplete original.");
  if (!assets.cover && r.thumbnail) errors.push("Missing thumbnail.");
  if (assets.cover)
    try {
      await validateCover(await readFile(join(folder, assets.cover)));
    } catch {
      errors.push("Missing thumbnail or invalid image.");
    }
  if (!assets.captions && r.subtitles) errors.push("Missing subtitles.");
  for (const [lang, name] of Object.entries({ en: assets.captions, ...assets.tracks })) {
    if (!name) continue;
    try {
      if (captionDuration(await readFile(join(folder, name))) > (v.durationMs ?? 0))
        errors.push("Subtitles exceed video duration (" + lang + ").");
    } catch {
      errors.push("Missing subtitles or invalid WebVTT (" + lang + ").");
    }
  }
  const h = hlsSchema.safeParse(v.hls).data;
  if (!h) errors.push("Missing or invalid HLS metadata.");
  else
    try {
      await inspectHls(v, h, folder);
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      errors.push(
        /^(Missing|Invalid HLS|HLS playlist|Video sample|Expected a complete|No HLS)/.test(message)
          ? message
          : "Encrypted video could not be read or decoded.",
      );
    }
  return result;
}
