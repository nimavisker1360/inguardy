"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/lib/language-context";
import type { LessonDetail } from "@/lib/academy/types";

type PlaybackKind = "start" | "sample" | "pause" | "seek" | "end";
type PlaybackUpdate = { status: LessonDetail["status"]; watchedPercent: number; quizAvailable: boolean };

export function AcademyPlayer({ lesson, onProgress, onContentChanged }: {
  lesson: LessonDetail;
  onProgress: (update: PlaybackUpdate) => void;
  onContentChanged: () => void;
}) {
  const { language, t } = useLanguage();
  const player = useRef<HTMLVideoElement>(null);
  const initialResume = useRef(lesson.resumeMs);
  const cursor = useRef<{ id: string; sequence: number } | null>(null);
  const queue = useRef(Promise.resolve());
  const invalid = useRef(new WeakSet<object>());
  const callbacks = useRef({ onProgress, onContentChanged });
  const active = useRef(false);
  const ready = useRef(false);
  const seeking = useRef(false);
  const playing = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [resumeAvailable, setResumeAvailable] = useState(initialResume.current > 0);
  useEffect(() => { callbacks.current = { onProgress, onContentChanged }; }, [onProgress, onContentChanged]);

  const report = useCallback((kind: PlaybackKind, video: HTMLVideoElement) => {
    const positionMs = Math.round(video.currentTime * 1000);
    if (kind === "start") cursor.current = { id: crypto.randomUUID(), sequence: -1 };
    const playback = cursor.current;
    if (!playback) return;
    const sequence = ++playback.sequence;
    queue.current = queue.current.then(async () => {
      if (invalid.current.has(playback)) return;
      try {
        const response = await fetch(`/api/dashboard/academy/${lesson.id}/playback`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, playbackId: playback.id, sequence, positionMs, revision: lesson.revision }),
          keepalive: true,
          signal: AbortSignal.timeout(7000),
        });
        const data = await response.json();
        if (!response.ok) {
          if (data.code === "contentChanged" && active.current) callbacks.current.onContentChanged();
          throw new Error(data.code);
        }
        if (active.current) {
          setSaveError(false);
          callbacks.current.onProgress(data as PlaybackUpdate);
        }
      } catch {
        invalid.current.add(playback);
        if (cursor.current === playback) cursor.current = null;
        if (active.current) setSaveError(true);
      }
    });
  }, [lesson.id, lesson.revision]);

  useEffect(() => {
    active.current = true;
    const video = player.current;
    function checkpoint() {
      if (video && !video.paused && !video.ended && !video.seeking && !seeking.current && video.readyState >= 2) {
        report(cursor.current ? "sample" : "start", video);
      }
    }
    const timer = window.setInterval(checkpoint, 2200);
    window.addEventListener("pagehide", checkpoint);
    return () => {
      active.current = false;
      clearInterval(timer);
      window.removeEventListener("pagehide", checkpoint);
      checkpoint();
    };
  }, [report]);

  function restorePosition(video: HTMLVideoElement) {
    if (ready.current) return;
    ready.current = true;
    const seconds = initialResume.current / 1000;
    if (seconds > 0 && seconds < video.duration - 0.25) {
      video.currentTime = seconds;
    } else {
      setResumeAvailable(false);
    }
  }

  const media = lesson.media;
  if (!media) return null;
  return (
    <div className="space-y-3">
      <video
        className="aspect-video w-full rounded-xl bg-black"
        ref={player}
        src={media.video}
        poster={media.cover}
        controls
        controlsList="nodownload noplaybackrate"
        playsInline
        preload="metadata"
        aria-label={t("academy.video")}
        onLoadedMetadata={(event) => restorePosition(event.currentTarget)}
        onRateChange={(event) => {
          if (event.currentTarget.playbackRate !== 1) event.currentTarget.playbackRate = 1;
        }}
        onPlaying={(event) => {
          if (!playing.current && !event.currentTarget.seeking) {
            playing.current = true;
            setResumeAvailable(false);
            report("start", event.currentTarget);
          }
        }}
        onSeeking={() => {
          seeking.current = true;
          playing.current = false;
        }}
        onSeeked={(event) => {
          seeking.current = false;
          const video = event.currentTarget;
          report("seek", video);
          if (!video.paused && !video.ended) {
            playing.current = true;
            report("start", video);
          }
        }}
        onPause={(event) => {
          const video = event.currentTarget;
          if (playing.current && !video.ended && !video.seeking && !seeking.current && video.currentTime < video.duration) {
            report("pause", video);
          }
          playing.current = false;
        }}
        onWaiting={(event) => {
          if (playing.current && !seeking.current && !event.currentTarget.seeking) {
            playing.current = false;
            report("pause", event.currentTarget);
          }
        }}
        onEnded={(event) => {
          playing.current = false;
          if (!seeking.current && !event.currentTarget.seeking) report("end", event.currentTarget);
        }}
        onError={() => setMediaError(true)}
      >
        {media.captionsFa && <track kind="captions" src={media.captionsFa} srcLang="fa" label="فارسی" default={language === "fa"} />}
        {media.captionsEn && <track kind="captions" src={media.captionsEn} srcLang="en" label="English" default={language === "en"} />}
      </video>
      {resumeAvailable && <p className="text-sm text-slate-600 dark:text-slate-400">{t("academy.positionRestored")}</p>}
      {saveError && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">{t("academy.saveError")}</p>}
      {mediaError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{t("academy.mediaError")}</p>}
    </div>
  );
}
