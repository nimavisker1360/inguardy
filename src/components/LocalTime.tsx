"use client";
import { useSyncExternalStore } from "react";
import { useLanguage } from "@/lib/language-context";
import {
  defaults,
  displayTime,
  resolveZone,
  type ClockSettings,
  type Instant,
  type Part,
} from "@/lib/display-time";

const initial = { ...defaults, timeZone: "UTC", ready: false };
let clock = initial;
let version = 0;
let zoneTimer: number | undefined;
let channel: BroadcastChannel | undefined;
const watchers = new Set<() => void>();
function publish(value: ClockSettings, ready = true) {
  const next = { ...value, timeZone: resolveZone(value), ready };
  if (JSON.stringify(next) === JSON.stringify(clock)) return;
  clock = next;
  watchers.forEach((update) => update());
}
export function savedClock(value: ClockSettings) {
  version++;
  publish(value);
  channel?.postMessage("refresh");
}
async function reload() {
  const request = ++version;
  try {
    const res = await fetch("/api/account/time", { cache: "no-store" });
    if (res.ok) {
      const value = await res.json();
      if (request === version) publish(value);
    } else if (request === version) publish(defaults, res.status===401||res.status===403);
  } catch {
    /* Keep last known settings while offline. */
  }
}
function detect() {
  if (clock.mode === "auto" || !clock.ready) publish(clock, clock.ready);
}
function subscribe(fn: () => void) {
  watchers.add(fn);
  if (watchers.size === 1) {
    detect();
    void reload();
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("inguardy-time");
      channel.onmessage = reload;
    }
    window.addEventListener("online", reload);
    window.addEventListener("focus", detect);
    zoneTimer = window.setInterval(detect, 30000);
    document.addEventListener("visibilitychange", detect);
  }
  return () => {
    watchers.delete(fn);
    if (!watchers.size) {
      version++;
      channel?.close();
      window.removeEventListener("online", reload);
      window.removeEventListener("focus", detect);
      window.clearInterval(zoneTimer);
      document.removeEventListener("visibilitychange", detect);
      clock = initial;
    }
  };
}
export function useClock() {
  const pref = useSyncExternalStore(
    subscribe,
    () => clock,
    () => initial,
  );
  const { language } = useLanguage();
  return { pref, format: (value: Instant, part?: Part) => pref.ready?displayTime(value, pref, part, language === "fa"):"…" };
}
export function LocalTime({ value, part }: { value: Instant; part?: Part }) {
  const { pref, format } = useClock();
  if(!pref.ready)return <span aria-busy="true">…</span>;
  return (
    <time dir="ltr" title={format(value) + " · " + pref.timeZone}>
      {format(value, part)}
    </time>
  );
}

export function UtcTime({ value }: { value: string }) {
  const { format, pref } = useClock();
  return (
    <time dir="ltr" dateTime={value} title={format(value) + " · " + pref.timeZone}>
      {value.slice(0, 16).replace("T", " ")}
    </time>
  );
}
