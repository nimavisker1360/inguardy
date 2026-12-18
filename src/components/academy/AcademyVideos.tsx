"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { AcademyUpload } from "./AcademyUpload";
import { ManagedAdmin } from "./ManagedAdmin";
import { academyRequest, uploadAcademyAsset } from "./managed-client";

type LibraryVideo = {
  id: string;
  title: string;
  versionId: string;
  state: string;
  error: string | null;
  assets: { cover?: string; captions?: string };
  published: boolean;
  editable: boolean;
};

function VideoRow({ video, reload }: { video: LibraryVideo; reload: () => Promise<void> }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function replace(kind: "cover" | "captions", file: File) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await uploadAcademyAsset(video.versionId, kind, file);
      await reload();
      setMessage(kind === "cover" ? "Cover saved." : "Subtitles saved.");
    } catch (failure) {
      setError(t("academy.managed.errors." + (failure instanceof Error ? failure.message : "requestFailed")));
    } finally { setBusy(false); }
  }

  return <li className="space-y-2 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="break-words font-medium">{video.title}</p>
        <p className="text-sm text-slate-500">
          {video.published ? "Published" : video.state === "UPLOADING" ? "Upload incomplete" : t("academy.managed.videoState." + video.state)}
          {video.assets.cover && " · Cover added"}{video.assets.captions && " · Subtitles added"}
        </p>
      </div>
      {video.editable && <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Close" : "Edit cover or subtitles"}
      </Button>}
    </div>
    {video.error && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">{video.error}</p>}
    {open && video.editable && <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1.5 text-sm font-medium">Cover image
        <input className={inputClass} type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void replace("cover", file);
        }} />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">English subtitles (.vtt)
        <input className={inputClass} type="file" disabled={busy} accept=".vtt,text/vtt" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void replace("captions", file);
        }} />
      </label>
    </div>}
    {message && <p className="text-sm" role="status">{message}</p>}
    {error && <p className="text-sm text-red-600 dark:text-red-300" role="alert">{error}</p>}
  </li>;
}

export function AcademyVideos() {
  const [videos, setVideos] = useState<LibraryVideo[] | null>(null);
  const [error, setError] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  const reload = useCallback(async () => {
    setVideos(await academyRequest<LibraryVideo[]>("/api/admin/academy/managed/videos"));
    setError(false);
  }, []);
  const refresh = useCallback(() => { void reload().catch(() => setError(true)); }, [reload]);

  useEffect(refresh, [refresh]);
  const processing = videos?.some(({ state }) => state === "QUEUED" || state === "PROCESSING");
  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(refresh, 3500);
    return () => window.clearInterval(timer);
  }, [processing, refresh]);

  return <div className="mx-auto max-w-3xl space-y-4" dir="ltr" lang="en">
    <AdminCard className="space-y-4 p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Upload a video</h2>
      <AcademyUpload onFinish={reload} />
    </AdminCard>
    <AdminCard className="p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Videos</h2>
      {error && <div className="mt-2 flex items-center gap-3 text-sm" role="alert">
        <span>Videos could not be loaded.</span><Button size="sm" variant="outline" onClick={refresh}>Retry</Button>
      </div>}
      {!error && !videos && <p className="mt-2 text-sm text-slate-500" role="status">Loading videos…</p>}
      {!error && videos?.length === 0 && <p className="mt-2 text-sm text-slate-500">No videos yet.</p>}
      {videos && videos.length > 0 && <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-800">
        {videos.map((video) => <VideoRow key={video.versionId} video={video} reload={reload} />)}
      </ul>}
    </AdminCard>
    <details onToggle={(event) => setAdvanced(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">Advanced course settings</summary>
      {advanced && <div className="mt-3"><ManagedAdmin /></div>}
    </details>
  </div>;
}

