"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { academyRequest, uploadAcademyAsset } from "./managed-client";

const root = "/api/admin/academy/managed";
const chunkSize = 4 * 1024 * 1024;
const limit = 1536 * 1024 * 1024;
const fileClass =
  inputClass +
  " h-auto py-2 file:me-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-sm dark:file:bg-slate-700 dark:file:text-slate-100";
type UploadState = { id: string; receivedBytes: number; uploadBytes: number };
type SavedUpload = { signature: string; versionId: string; registered: boolean };
type AssetKind = "cover" | "captions";
const attachments = [
  { kind: "cover", label: "Cover image", accept: "image/jpeg,image/png,image/webp" },
  { kind: "captions", label: "English subtitles (.vtt or .srt)", accept: ".srt,.vtt,text/vtt" },
] as const;

function loadUpload(key: string): SavedUpload | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function AcademyUpload({ id, onFinish }: { id?: string; onFinish: () => Promise<void> }) {
  const { t } = useLanguage();
  const copy = (key: string) => t("academy.managed." + key);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [assetError, setAssetError] = useState<AssetKind | null>(null);
  const controller = useRef<AbortController | null>(null);
  const saved = useRef<SavedUpload | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = fields.get("video");
    if (!(file instanceof File) || !file.size) return;
    if (file.size > limit) {
      setError("uploadTooLarge");
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setUploading(true);
    setMessage("");
    setError("");
    setAssetError(null);
    let currentAsset: AssetKind | null = null;
    try {
      const key = "academy-upload:" + (id ?? "library");
      const signature = JSON.stringify([file.name, file.size, file.lastModified, fields.get("language")]);
      const candidate = saved.current ?? loadUpload(key);
      const previous = candidate?.signature === signature ? candidate : null;
      let item: UploadState | undefined;
      if (previous) {
        try {
          item = await academyRequest<UploadState>(root + "/upload/" + previous.versionId);
        } catch (failure) {
          if (!(failure instanceof Error) || failure.message !== "notFound") throw failure;
        }
      }
      function remember(versionId: string, registered: boolean) {
        saved.current = { signature, versionId, registered };
        try {
          localStorage.setItem(key, JSON.stringify(saved.current));
        } catch {
          /* Upload can continue in memory. */
        }
      }
      if (!item) {
        if (abort.signal.aborted) return;
        if (id) {
          item = await academyRequest<UploadState>(root + "/lesson/" + id + "/upload", "POST", {
            size: file.size,
            language: fields.get("language"),
          });
        } else {
          const versionId = previous && !previous.registered ? previous.versionId : crypto.randomUUID();
          const title =
            file.name
              .replace(/\.[^.]+$/, "")
              .trim()
              .slice(0, 160) || "Untitled video";
          remember(versionId, false);
          item = await academyRequest<UploadState>(root + "/videos", "POST", {
            id: versionId,
            title,
            size: file.size,
          });
        }
      }
      remember(item.id, true);
      let offset = item.receivedBytes;
      setProgress(Math.floor((offset * 100) / file.size));
      if (offset < file.size) {
        for (const attachment of attachments) {
          const asset = fields.get(attachment.kind);
          if (asset instanceof File && asset.size) {
            currentAsset = attachment.kind;
            await uploadAcademyAsset(item.id, currentAsset, asset, abort.signal);
          }
        }
      }
      currentAsset = null;
      const start = performance.now(),
        base = offset;
      while (offset < file.size && !abort.signal.aborted) {
        const response = await fetch(root + "/upload/" + item.id, {
          method: "PUT",
          signal: abort.signal,
          headers: { "Upload-Offset": String(offset), "Content-Type": "application/octet-stream" },
          body: file.slice(offset, offset + chunkSize),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.code ?? "requestFailed");
        offset = data.receivedBytes;
        const rate = ((offset - base) * 1000) / Math.max(1, performance.now() - start);
        setSpeed(
          (rate / 1048576).toFixed(1) + " MB/s · " + Math.ceil((file.size - offset) / rate) + "s remaining",
        );
        setProgress(Math.floor((offset * 100) / file.size));
      }
      if (offset === file.size) {
        try {
          localStorage.removeItem(key);
        } catch {
          /* Optional persistence. */
        }
        saved.current = null;
        form.reset();
        setMessage("Upload complete. The video is queued for processing.");
        await onFinish();
      } else if (abort.signal.aborted) {
        setMessage("Upload paused. Select Upload video to continue.");
      }
    } catch (failure) {
      if (abort.signal.aborted) {
        setMessage("Upload paused. Select Upload video to continue.");
      } else {
        const code = failure instanceof Error ? failure.message : "requestFailed";
        if (currentAsset && (code === "invalidAsset" || code === "uploadTooLarge")) {
          const input = form.elements.namedItem(currentAsset);
          if (input instanceof HTMLInputElement) input.value = "";
        }
        setAssetError(currentAsset);
        const attachment = currentAsset ? fields.get(currentAsset) : null;
        setError(
          attachment instanceof File
            ? attachment.name +
                " · " +
                (id ?? "Library") +
                " · " +
                (code === "invalidThumbnail"
                  ? "Invalid image. Use a decodable JPEG, PNG or WebP up to 4096 px per side and 12 MP."
                  : code === "invalidAsset"
                    ? "Check subtitle format, cue order and end time."
                    : code)
            : code,
        );
      }
    } finally {
      controller.current = null;
      setUploading(false);
    }
  }

  return (
    <form
      className="space-y-4 rounded-xl border border-dashed p-4 dark:border-slate-700"
      onSubmit={send}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (uploading) return;
        for (const file of Array.from(e.dataTransfer.files)) {
          const key = /\.(vtt|srt)$/i.test(file.name)
            ? "captions"
            : /\.(png|jpg|jpeg|webp)$/i.test(file.name)
              ? "cover"
              : "video";
          const input = e.currentTarget.elements.namedItem(key);
          if (input instanceof HTMLInputElement) {
            const transfer = new DataTransfer();
            transfer.items.add(file);
            input.files = transfer.files;
          }
        }
      }}
    >
      <p className="text-sm text-slate-500">Drop a video, cover and subtitles here or select files below.</p>
      {id && (
        <label className="grid gap-1.5 text-sm">
          Video language (two-letter code)
          <input
            required
            name="language"
            pattern="[a-z]{2}"
            defaultValue="en"
            className={inputClass}
            disabled={uploading}
          />
        </label>
      )}
      <label className="grid gap-1.5 text-sm font-medium">
        Video
        <input
          required
          name="video"
          className={fileClass}
          type="file"
          disabled={uploading}
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mkv"
          onChange={() => {
            setProgress(0);
            setMessage("");
            setError("");
          }}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {attachments.map(({ kind, label, accept }) => (
          <label key={kind} className="grid gap-1.5 text-sm font-medium">
            <span>
              {label} <span className="font-normal text-slate-500">(optional)</span>
            </span>
            <input name={kind} className={fileClass} type="file" accept={accept} disabled={uploading} />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {uploading ? (
          <Button type="button" variant="outline" onClick={() => controller.current?.abort()}>
            {copy("pauseUpload")}
          </Button>
        ) : (
          <Button type="submit">
            <Upload className="me-2 size-4" aria-hidden="true" />
            {copy("upload")}
          </Button>
        )}
        {(uploading || progress > 0) && (
          <>
            <progress className="h-2 max-w-40" value={progress} max={100} aria-label="Upload progress" />
            <span className="text-sm tabular-nums">
              {progress}% {uploading && speed}
            </span>
          </>
        )}
      </div>
      {message && (
        <p className="text-sm" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-600 dark:text-red-300" role="alert">
          {assetError && (assetError === "cover" ? "Cover image — " : "Subtitles — ")}
          {error.includes(" · ") ? error : copy("errors." + error)}
        </p>
      )}
    </form>
  );
}
