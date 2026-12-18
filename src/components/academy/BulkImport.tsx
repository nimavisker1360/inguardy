"use client";
import { useRef, useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { packageFile, normalizeQuiz, keys, privateAnswers, matchAnswers } from "@/lib/academy/package";
import { academyRequest, uploadAcademyAsset } from "./managed-client";
import type { Catalog } from "./LearningManagement";

type Item = {
  id: string;
  title: string;
  lang: string;
  info: string;
  files: Partial<Record<ReturnType<typeof packageFile>["kind"], File>>;
  selected: boolean;
};
const root = "/api/admin/academy/managed/";
async function expand(files: File[]) {
  const list: File[] = [];
  let total = 0;
  const check = (name: string, size: number) => {
    total += size;
    if (total > 2048 * 1048576 || list.length >= 200)
      throw Error("Select at most 200 files and 2 GiB per batch.");
    packageFile(name, size);
  };
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      check(file.name, file.size);
      list.push(file);
      continue;
    }
    if (file.size > 2048 * 1048576) throw Error("Archive too large.");
    const { ZipReader, BlobReader, BlobWriter } = await import("@zip.js/zip.js");
    const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false });
    try {
      let count = 0;
      for await (const entry of zip.getEntriesGenerator()) {
        if (++count > 250 || entry.encrypted || /\.\.|[:\\]|^\//.test(entry.filename))
          throw Error("Invalid ZIP entry.");
        if (entry.directory) continue;
        check(entry.filename, entry.uncompressedSize);
        if (entry.uncompressedSize > Math.max(1048576, entry.compressedSize * 150))
          throw Error("Excessive compression ratio.");
        const value = await entry.getData(new BlobWriter(), {
          checkSignature: true,
          onprogress: (n) => {
            if (n > entry.uncompressedSize) throw Error("Invalid size.");
          },
        });
        if (value.size !== entry.uncompressedSize) throw Error("ZIP size mismatch.");
        list.push(new File([value], entry.filename.split("/").at(-1)!));
      }
    } finally {
      await zip.close();
    }
  }
  return list;
}
async function inspect(file: File): Promise<string> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (s: string) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(s);
    };
    const timer = setTimeout(() => done("Worker will inspect"), 5000);
    v.onloadedmetadata = () =>
      done(v.videoWidth + "×" + v.videoHeight + " · " + Math.round(v.duration) + "s");
    v.onerror = () => done("Worker will inspect");
    v.preload = "metadata";
    v.src = url;
  });
}
export function BulkImport({ course, reload }: { course: Catalog; reload: () => Promise<void> }) {
  const [rows, set] = useState<Item[]>([]),
    [status, note] = useState(""),
    [busy, wait] = useState(false);
  const stop = useRef(false);
  async function preview(files: File[]) {
    wait(true);
    note("");
    set([]);
    let filename = "";
    try {
      const map = new Map<string, Item>();
      function row(id: string) {
        if (!/^\d+\.\d+$/.test(id)) throw Error("Lesson IDs must be strings such as 3.1");
        if (!map.has(id))
          map.set(id, {
            id,
            title: course.lessons.find((l) => l.sourceId === id)?.titleEn ?? "",
            lang: "en",
            files: {},
            info: "",
            selected: true,
          });
        return map.get(id)!;
      }
      for (const file of await expand(files)) {
        filename = file.name;
        const { id, title, kind, lang } = packageFile(file.name, file.size);
        if (kind === "index") {
          const doc = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
          const seen = new Set<string>();
          for (const x of doc.lessons ?? doc.rows ?? doc) {
            const key = x.lessonId ?? x.id;
            if (typeof key !== "string" || !key.startsWith(id + ".") || seen.has(key))
              throw Error("Invalid or duplicate lesson " + String(key) + " in module " + id);
            seen.add(key);
            row(key).title = x.title?.en ?? x.title ?? row(key).title;
          }
          continue;
        }
        const item = row(id);
        if (kind === "quiz" && course.lessons.some((l) => l.sourceId === id)) item.selected = false;
        if (item.files[kind]) throw Error("Duplicate " + kind + " · " + id);
        item.files[kind] = file;
        if (kind === "video") {
          item.lang = lang;
          item.title ||= title;
          item.info = await inspect(file);
          if (course.lessons.some((l) => l.sourceId === id && l.versions.length)) item.selected = false;
        }
      }
      set([...map.values()]);
    } catch (e) {
      note(filename + " · " + (e instanceof Error ? e.message : "Invalid package."));
    } finally {
      wait(false);
    }
  }
  async function save() {
    wait(true);
    stop.current = false;
    let context = "";
    let revision = course.revision;
    try {
      for (const r of rows.filter((x) => x.selected)) {
        context = r.id + " · ";
        const moduleNumber = Number(r.id.split(".")[0]);
        const { video, cover, captions, transcript, quiz, key } = r.files;
        if (!course.modules.some((m) => m.number === moduleNumber))
          throw Error("Create module " + moduleNumber + " first.");
        const read = async (file: File) => {
          context = file.name + " · " + r.id + " · ";
          const value = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
          if (value.lessonId !== undefined && value.lessonId !== r.id) throw Error("Lesson ID mismatch.");
          return value;
        };
        const q = quiz && (await read(quiz));
        const questions = q ? normalizeQuiz(q.questions ?? q) : undefined;
        const k = key && (await read(key));
        const answers = k?.answers ? privateAnswers.parse(k.answers) : undefined;
        const answerKey = k && !answers ? keys.parse(k.answerKey ?? k) : undefined;
        if (questions && k) matchAnswers(questions, answers ?? answerKey);
        let id = course.lessons.find((l) => l.sourceId === r.id)?.id;
        if (!id) {
          const created = await academyRequest<{ lessonId: string }>(root + "catalog", "POST", {
            kind: "lesson",
            courseId: course.id,
            revision: revision++,
            moduleNumber,
            sourceId: r.id,
            titleEn: r.title,
            titleFa: "",
            descriptionEn: "",
            descriptionFa: "",
            objectives: "",
            resources: "",
            sort: 99999,
            passPercent: 80,
            quizSize: questions?.length ?? 5,
            retryLimit: 0,
            completion: null,
          });
          id = created.lessonId;
        }
        const path = root + "lesson/" + id;
        let draft = await academyRequest<{ revision: number; versions: { id: string; frozen: boolean }[] }>(
          path,
        );
        if (transcript || questions)
          draft = {
            ...draft,
            ...(await academyRequest<{ revision: number }>(path + "/files", "POST", {
              revision: draft.revision,
              transcript: await transcript?.text(),
              questions,
              lessonId: r.id,
              filename: quiz?.name ?? transcript?.name,
            })),
          };
        if (answerKey || answers) {
          context = key?.name + " · " + r.id + " · ";
          await academyRequest(path + "/answer-key", "POST", {
            revision: draft.revision,
            answerKey,
            answers,
            filename: key?.name,
            lessonId: r.id,
          });
        }
        const session = video
          ? await academyRequest<{ id: string }>(path + "/upload", "POST", {
              size: video.size,
              language: r.lang,
            })
          : draft.versions.find((v) => !v.frozen);
        if ((cover || captions) && !session) throw Error("Select a video for " + r.id);
        if (cover) {
          context = cover.name + " · " + r.id + " · ";
          await uploadAcademyAsset(session!.id, "cover", cover);
        }
        if (captions) {
          context = captions.name + " · " + r.id + " · ";
          await uploadAcademyAsset(session!.id, "captions", captions);
        }
        if (video) context = video.name + " · " + r.id + " · ";
        if (video)
          for (let offset = 0; offset < video.size;) {
            const res = await fetch(root + "upload/" + session!.id, {
              method: "PUT",
              headers: { "Upload-Offset": String(offset), "Content-Type": "application/octet-stream" },
              body: video.slice(offset, offset + 4194304),
            });
            if (!res.ok) throw Error("Upload failed for " + r.id);
            offset = (await res.json()).receivedBytes;
            note(r.id + " · " + Math.floor((offset * 100) / video.size) + "%");
          }
        set((list) => list.filter((x) => x.id !== r.id));
        if (stop.current) break;
      }
      note("Drafts saved. Check validation in Video Manager.");
    } catch (e) {
      note(context + (e instanceof Error ? e.message.slice(0, 450) : "Invalid package."));
    } finally {
      wait(false);
      await reload();
    }
  }
  return (
    <AdminCard className="space-y-4">
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!busy) void preview(Array.from(e.dataTransfer.files));
        }}
        className="grid cursor-pointer gap-2 rounded-xl border border-dashed p-6 text-sm"
      >
        Drop a module ZIP or select files named Inguardy-Lesson-3-1-… . Import private keys separately with
        the Answer-Key suffix.
        <input
          type="file"
          multiple
          disabled={busy}
          onChange={(e) => {
            if (e.target.files) void preview(Array.from(e.target.files));
          }}
        />
      </label>
      {rows.map((r, i) => (
        <div key={r.id} className="grid gap-2 border-b pb-3 text-sm dark:border-slate-800">
          <label>
            <input
              type="checkbox"
              checked={r.selected}
              onChange={() => set(rows.map((v, j) => (j === i ? { ...v, selected: !v.selected } : v)))}
            />{" "}
            {r.id} · {course.lessons.some((l) => l.sourceId === r.id) ? "Existing lesson" : "New draft"} ·{" "}
            {r.info}
          </label>
          <div className="flex gap-2">
            <input
              aria-label="Draft title"
              className={inputClass}
              disabled={course.lessons.some((l) => l.sourceId === r.id)}
              value={r.title}
              onChange={(e) => set(rows.map((v, j) => (j === i ? { ...v, title: e.target.value } : v)))}
            />
            <input
              aria-label="Language"
              maxLength={2}
              className={inputClass + " max-w-20"}
              value={r.lang}
              onChange={(e) => set(rows.map((v, j) => (j === i ? { ...v, lang: e.target.value } : v)))}
            />
          </div>
          <p>
            {Object.keys(r.files).join(" · ")} | Missing{" "}
            {["video", "cover", "captions", "transcript", "quiz", "key"]
              .filter((k) => !(k in r.files))
              .join(", ") || "none"}
          </p>
        </div>
      ))}
      {status && <p role="status">{status}</p>}
      {rows.length > 0 &&
        (busy ? (
          <Button
            onClick={() => {
              stop.current = true;
            }}
          >
            Stop after this lesson
          </Button>
        ) : (
          <Button disabled={!rows.some((r) => r.selected)} onClick={() => void save()}>
            Import selected drafts
          </Button>
        ))}
    </AdminCard>
  );
}
