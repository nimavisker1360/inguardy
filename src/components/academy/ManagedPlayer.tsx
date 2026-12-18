"use client";

import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import type { PlaybackLease } from "@/lib/academy/learner";
import { academyRequest } from "./managed-client";

type Session = PlaybackLease & { sequence: number; active: boolean };
type ReportKind = "playing" | "sample" | "pause" | "buffer" | "end";
const root = "/api/dashboard/academy/managed";

export function ManagedPlayer({
  tracks,
  review = false,
  durationMs,
  lessonId,
  versionId,
  previewUrl,
  cover,
  captions,
  watched,
  onProgress,
  onRefresh,
}: {
  tracks?: Record<string, string>;
  review?: boolean;
  durationMs?: number | null;
  lessonId: string;
  versionId: string;
  previewUrl?: string;
  cover?: string | null;
  captions?: string | null;
  watched?: number;
  onProgress?: (watched: number, viewed: boolean) => void;
  onRefresh?: () => void;
}) {
  const { language, t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const session = useRef<Session | null>(null);
  const pending = useRef(Promise.resolve());
  const validPosition = useRef(0);
  const internalSeek = useRef(false);
  const starting = useRef(false);
  const resumeGesture = useRef(false);
  const lifecycle = useRef({ generation: 0 });
  const callbacks = useRef({ onProgress, onRefresh });
  const [time, setTime] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [mark, setMark] = useState("");
  const format = (n: number) => Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    callbacks.current = { onProgress, onRefresh };
  }, [onProgress, onRefresh]);

  function stop(code: string) {
    resumeGesture.current = false;
    session.current = null;
    videoRef.current?.pause();
    setPlaying(false);
    setError(code);
    if (code === "contentChanged") callbacks.current.onRefresh?.();
  }

  function report(kind: ReportKind, video: HTMLVideoElement) {
    const current = session.current;
    if (!current) return;
    // HLS may advance to the first decodable audio/video timestamp before
    // firing playing. Start the clock at the lease position with zero credit.
    // The server still checks all elapsed time and the actual next position.
    const observed = Math.round(video.currentTime * 1000);
    const positionMs = kind === "playing" && current.sequence === 0 &&
      observed >= current.resumeMs && observed - current.resumeMs <= 250
      ? current.resumeMs : observed;
    pending.current = pending.current.then(async () => {
      if (current !== session.current) return;
      try {
        const result = await academyRequest<{ positionMs: number; watched: number; viewed: boolean }>(
          root + "/stream/" + current.token + "/report",
          "POST",
          { sequence: ++current.sequence, kind, positionMs },
          kind !== "sample" && kind !== "playing",
        );
        if (current !== session.current) return;
        validPosition.current = result.positionMs / 1000;
        callbacks.current.onProgress?.(result.watched, kind === "end" && result.viewed);
      } catch (failure) {
        if (current === session.current) stop(failure instanceof Error ? failure.message : "requestFailed");
      }
    });
  }
  const reporter = useRef(report);
  useEffect(() => {
    reporter.current = report;
  });

  useEffect(() => {
    const video = videoRef.current;
    const lifetime = lifecycle.current;
    const timer = window.setInterval(() => {
      if (video && session.current?.active && !video.paused && !video.seeking && video.readyState >= 2)
        reporter.current("sample", video);
    }, 5000);
    const save = () => {
      if (video && session.current?.active && !video.seeking) {
        session.current.active = false;
        reporter.current("pause", video);
      }
    };
    function disconnected() {
      video?.pause();
      setError("offline");
    }
    const visibility = () => {
      if (document.hidden) video?.pause();
    };
    const online = () => {
      session.current = null;
      setError("playbackRestart");
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", online);
    window.addEventListener("pagehide", save);
    window.addEventListener("offline", disconnected);
    return () => {
      lifetime.generation++;
      session.current = null;
      clearInterval(timer);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("offline", disconnected);
      hls.current?.destroy();
    };
  }, []);

  async function toggle() {
    const video = videoRef.current;
    if (!video || starting.current) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    if (resumeGesture.current || (previewUrl && !video.ended && video.readyState >= 2)) {
      resumeGesture.current = false;
      setError("");
      try {
        await video.play();
      } catch {
        stop("mediaError");
      }
      return;
    }
    starting.current = true;
    setBusy(true);
    setError("");
    const attempt = ++lifecycle.current.generation;
    try {
      await pending.current;
      const lease = previewUrl
        ? { token: "", playlist: previewUrl, resumeMs: 0 }
        : await academyRequest<PlaybackLease>(root + "/lesson/" + lessonId + "/play", "POST", { versionId });
      if (lifecycle.current.generation !== attempt) return;
      hls.current?.destroy();
      hls.current = null;
      setMark("watermark" in lease ? (lease.watermark ?? "") : "");
      if (!previewUrl) session.current = { ...lease, sequence: 0, active: false };
      validPosition.current = lease.resumeMs / 1000;
      internalSeek.current = true;
      const { default: HlsClient } = await import("hls.js");
      if (lifecycle.current.generation !== attempt) return;
      const useNative =
        Boolean(video.canPlayType("application/vnd.apple.mpegurl")) && !HlsClient.isSupported();
      if (useNative) {
        video.src = lease.playlist;
        video.load();
      } else if (HlsClient.isSupported()) {
        const controller = new HlsClient({
          maxBufferLength: 12,
          maxMaxBufferLength: 16,
          backBufferLength: 8,
          startPosition: validPosition.current,
          lowLatencyMode: false,
          maxBufferHole: 0,
        });
        hls.current = controller;
        controller.on(HlsClient.Events.ERROR, (_, result) => {
          if (result.fatal && lifecycle.current.generation === attempt) stop("mediaError");
        });
        controller.loadSource(lease.playlist);
        controller.attachMedia(video);
      } else {
        throw new Error("mediaError");
      }
      await video.play();
    } catch (failure) {
      if (lifecycle.current.generation === attempt) {
        if (failure instanceof DOMException && failure.name === "NotAllowedError") {
          resumeGesture.current = true;
          setError("playbackRestart");
        } else {
          stop(
            failure instanceof Error && !(failure instanceof DOMException) ? failure.message : "mediaError",
          );
        }
      }
    } finally {
      starting.current = false;
      if (lifecycle.current.generation === attempt) setBusy(false);
    }
  }

  // AES HLS with B-frames can have an initial gap (typically 2 frames).
  // hls.js can align to the first buffer before or after the playing event.
  // Only recognize that exact initial alignment. Never grant credit for it.
  function initialAlignment(video: HTMLVideoElement) {
    if (validPosition.current !== 0 || !video.buffered.length) return false;
    const first = video.buffered.start(0);
    if (first <= 0 || first > 0.15) return false;
    return Math.abs(video.currentTime - first) < 0.002 ||
      Math.abs(video.currentTime - first - 0.1) < 0.002;
  }

  function suspend(kind: "pause" | "buffer" | "end", video: HTMLVideoElement) {
    const current = session.current;
    if (current?.active) {
      current.active = false;
      if (!video.seeking) report(kind, video);
    }
    if (kind !== "buffer") setPlaying(false);
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl bg-black">
        <video
          ref={videoRef}
          controls={review && !!session.current}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          className={
            (review ? "" : "pointer-events-none ") + "aspect-video w-full rounded-xl bg-black touch-none"
          }
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload noplaybackrate noremoteplayback nofullscreen"
          preload="none"
          tabIndex={-1}
          poster={cover ?? undefined}
          aria-label={t("academy.video")}
          onContextMenu={(event) => event.preventDefault()}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            if (validPosition.current === 0 && video.buffered.length && video.currentTime === 0) {
              const first = video.buffered.start(0);
              if (first > 0 && first <= 0.15) video.currentTime = first;
            }
            if (
              validPosition.current > 0 &&
              Math.abs(event.currentTarget.currentTime - validPosition.current) > 0.02
            ) {
              event.currentTarget.currentTime = validPosition.current;
            }
          }}
          onPlaying={(event) => {
            setBuffering(false);
            const current = session.current;
            const video = event.currentTarget;
            if (
              internalSeek.current &&
              !initialAlignment(video) &&
              Math.abs(video.currentTime - validPosition.current) > 0.05 &&
              !video.seeking
            ) {
              video.currentTime = validPosition.current;
              return;
            }
            if (video.seeking) return;
            internalSeek.current = false;
            setPlaying(true);
            if (current && !current.active) {
              current.active = true;
              report("playing", video);
            }
          }}
          onSeeking={(event) => {
            const video = event.currentTarget;
            if (
              review ||
              previewUrl ||
              initialAlignment(video) ||
              internalSeek.current ||
              Math.abs(video.currentTime - validPosition.current) <= 0.05
            )
              return;
            internalSeek.current = true;
            stop("playbackRestart");
            video.currentTime = validPosition.current;
          }}
          onSeeked={(event) => {
            const video = event.currentTarget;
            if (internalSeek.current) internalSeek.current = false;
            const current = session.current;
            if (current && !current.active && !video.paused && video.readyState >= 3) {
              current.active = true;
              setPlaying(true);
              report("playing", video);
            }
          }}
          onRateChange={(event) => {
            if (event.currentTarget.playbackRate === 1) return;
            event.currentTarget.playbackRate = 1;
            stop("playbackRestart");
          }}
          onPause={(event) => {
            if (!event.currentTarget.ended) suspend("pause", event.currentTarget);
          }}
          onWaiting={(event) => {
            if (event.currentTarget.seeking && initialAlignment(event.currentTarget)) return;
            setBuffering(true);
            suspend("buffer", event.currentTarget);
          }}
          onEnded={(event) => suspend("end", event.currentTarget)}
          onError={() => stop("mediaError")}
        >
          {captions && (
            <track
              kind="captions"
              src={captions}
              srcLang="en"
              label="English"
              default={!tracks?.[language]}
            />
          )}
          {Object.entries(tracks ?? {}).map(([code, url]) => (
            <track
              key={code}
              kind="captions"
              src={url}
              srcLang={code}
              label={code.toUpperCase()}
              default={code === language}
            />
          ))}
        </video>
        {mark && (
          <span
            aria-hidden
            className={
              "pointer-events-none absolute top-2 rounded bg-black/30 px-2 text-xs text-white/70 " +
              (Math.floor(time / 17) % 2 ? "right-2" : "left-2")
            }
          >
            {mark}
          </span>
        )}
        {(busy || (buffering && playing)) && (
          <div
            role="status"
            className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-white"
          >
            {t("academy.loading")}
          </div>
        )}
      </div>
      <div className="flex items-center gap-4">
        <Button
          type="button"
          disabled={busy}
          aria-label={t("academy.managed." + (playing ? "pause" : "play"))}
          onClick={() => {
            void toggle();
          }}
        >
          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          {t("academy.managed." + (playing ? "pause" : "play"))}
        </Button>
        {watched !== undefined && (
          <div className="flex flex-1 items-center gap-2">
            <progress className="h-2 w-full" max={100} value={watched} aria-label={t("academy.progress")} />
            <span className="text-sm tabular-nums">{watched}%</span>
          </div>
        )}
      </div>
      {durationMs && (
        <div dir="ltr" className="text-xs tabular-nums text-slate-500">
          {format(time)} / {format(durationMs / 1000)}
        </div>
      )}
      {error && (
        <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
          {t("academy.managed.errors." + error)}
        </p>
      )}
    </div>
  );
}
