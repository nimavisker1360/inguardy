"use client";

import { useRef, useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";

const root = "/api/admin/academy/upload";
const chunkSize = 1024 * 1024;
const fields = [
  { kind: "video", label: "Video", accept: ".mp4,video/mp4", limit: 1536 * 1024 * 1024 },
  { kind: "cover", label: "Cover image", accept: "image/jpeg,image/png,image/webp", limit: 5 * 1024 * 1024 },
  { kind: "captions", label: "English subtitles (.vtt)", accept: ".vtt,text/vtt", limit: 512 * 1024 },
] as const;
type Kind = typeof fields[number]["kind"];
type Sizes = Record<Kind, number>;
const errors: Record<string, string> = {
  invalidInput: "Choose the files you want to upload.",
  invalidVideo: "Choose a valid MP4 video up to 4 hours long.",
  invalidCover: "Choose a valid JPEG, PNG or WebP cover image.",
  invalidCaptions: "Choose a WebVTT file with timings that fit the video.",
  uploadTooLarge: "Choose a smaller file.",
  uploadOffset: "The upload is incomplete. Try again to continue.",
  contentChanged: "This lesson changed. Reload the page and try again.",
  unauthorized: "Sign in again to upload files.",
  storageUnavailable: "Video storage is temporarily unavailable.",
};

async function uploadRequest<T>(url: string, options: RequestInit) {
  const response = await fetch(url, { ...options, cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.code ?? "requestFailed");
  return data as T;
}

export function DirectAcademyUpload({ lesson, onComplete }: {
  lesson?: { id: string; revision: number };
  onComplete: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const attempt = useRef<{ signature: string; id: string } | null>(null);
  const active = useRef(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const files = fields.flatMap((field) => {
      const file = formData.get(field.kind);
      return file instanceof File && file.size ? [{ ...field, file }] : [];
    });
    setError("");
    if (!files.length || (!lesson && !files.some(({ kind }) => kind === "video"))) {
      setError(errors.invalidInput);
      return;
    }
    const oversized = files.find(({ file, limit }) => file.size > limit);
    if (oversized) {
      setError(oversized.label + " is too large.");
      return;
    }

    active.current = true;
    setBusy(true);
    try {
      const signature = JSON.stringify([lesson, files.map(({ kind, file }) => [kind, file.name, file.size, file.lastModified])]);
      const id = attempt.current?.signature === signature ? attempt.current.id : crypto.randomUUID();
      attempt.current = { signature, id };
      const sizes: Sizes = { video: 0, cover: 0, captions: 0 };
      for (const { kind, file } of files) sizes[kind] = file.size;
      const title = files.find(({ kind }) => kind === "video")?.file.name.replace(/\.[^.]+$/, "").trim().slice(0, 160) || "Untitled video";
      const post = <T,>(data: unknown) => uploadRequest<T>(root, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      const { offsets } = await post<{ offsets: Sizes }>({ id, lesson, sizes, title });
      const total = sizes.video + sizes.cover + sizes.captions;
      const updatePercent = () => setProgress(Math.floor((offsets.video + offsets.cover + offsets.captions) * 100 / total));
      updatePercent();
      for (const { kind, file } of files) {
        while (offsets[kind] < file.size) {
          const offset = offsets[kind];
          const query = new URLSearchParams({ id, kind, offset: String(offset) });
          const { received } = await uploadRequest<{ received: number }>(root + "?" + query, {
            method: "PUT", headers: { "Content-Type": "application/octet-stream" },
            body: file.slice(offset, offset + chunkSize),
          });
          if (received <= offset) throw new Error("uploadOffset");
          offsets[kind] = received;
          updatePercent();
        }
      }
      const saved = await post<{ id: string }>({ id, finish: true });
      attempt.current = null;
      form.reset();
      await onComplete(saved.id);
    } catch (failure) {
      setError((failure instanceof Error && errors[failure.message]) || "Upload failed. Try again.");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return <form onSubmit={upload} className="space-y-4" aria-busy={busy} onChange={() => { setError(""); setProgress(0); }}>
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      {fields.map(({ kind, label, accept }) => (
        <label className={"grid min-w-0 gap-1.5 text-sm font-medium " + (kind === "video" ? "sm:col-span-2" : "")} key={kind}>
          <span>{label}{(lesson || kind !== "video") && <span className="ms-1 font-normal text-slate-500">(optional)</span>}</span>
          <input type="file" name={kind} accept={accept} required={!lesson && kind === "video"} className={inputClass + " h-auto py-2"} />
        </label>
      ))}
    </fieldset>
    <div className="flex flex-wrap items-center gap-3">
      <Button className="text-white" type="submit" disabled={busy}>
        <Upload className="me-2 size-4" aria-hidden="true" />
        {busy ? progress === 100 ? "Saving files…" : "Uploading…" : lesson ? "Upload files" : "Upload video"}
      </Button>
      {busy && <progress className="h-2 max-w-40" value={progress} max={100} aria-label="Upload progress" />}
    </div>
    {error && <p className="text-sm text-red-600 dark:text-red-300" role="alert">{error}</p>}
  </form>;
}

