export type ClockSettings = {
  mode: "auto" | "manual";
  zone: string | null;
  hourCycle: "12" | "24";
  dateFormat: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY";
  seconds: boolean;
};
export const defaults: ClockSettings = {
  mode: "auto",
  zone: null,
  hourCycle: "24",
  dateFormat: "YYYY-MM-DD",
  seconds: false,
};
export function validZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length > 80 || !/^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+)$/.test(zone))
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
export function browserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}
export function resolveZone(settings: ClockSettings, device = browserZone()) {
  if (settings.mode === "manual" && validZone(settings.zone)) return settings.zone;
  return validZone(device) ? device : "UTC";
}
export type DisplayClock = ClockSettings & { timeZone: string };
export type Instant = Date | string | number;
export type Part = "date" | "time" | "both";
const cache = new Map<string, Intl.DateTimeFormat>();
export function displayTime(value: Instant, clock: DisplayClock, part: Part = "both", fa = false) {
  const d = new Date(value);
  if (!Number.isFinite(+d)) return "—";
  const key = [clock.timeZone, clock.seconds, clock.hourCycle, fa].join("/");
  let fmt = cache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(fa ? "fa-IR-u-ca-gregory" : "en-US", {
      timeZone: clock.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      ...(clock.seconds ? { second: "2-digit" } : {}),
      hourCycle: clock.hourCycle === "12" ? "h12" : "h23",
    });
    if (cache.size > 64) cache.clear();
    cache.set(key, fmt);
  }
  const { year, month, day, hour, minute, second, dayPeriod } = Object.fromEntries(
    fmt.formatToParts(d).map((p) => [p.type, p.value]),
  );
  const date =
    clock.dateFormat === "YYYY-MM-DD"
      ? [year, month, day].join("-")
      : clock.dateFormat === "DD/MM/YYYY"
        ? [day, month, year].join("/")
        : [month, day, year].join("/");
  const time = [hour, minute, second].filter(Boolean).join(":") + (dayPeriod ? " " + dayPeriod : "");
  return part === "date" ? date : part === "time" ? time : date + " · " + time;
}
export function countdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
export type Usage = {
  weights?: Record<string,number>;
  matrix?: import("./ai-cost").CostConfig["matrix"];
  modelWeights?: import("./ai-cost").CostConfig["modelWeights"];
  localJournal?: boolean;
  disabledActions?: string[];
  blockedChatTasks?: Record<string, string[]>;
  creditRanges?: Record<string, { min: number; max: number }>;
  simulated?: boolean;
  used?:number; timezone?:string; monthlyLimit?:number|null; features?:Record<string,Usage>;
  backtest?: { limit: number; remaining: number; resetAt: string | null };
  limit: number;
  dailyLimit: number | null;
  usedToday: number;
  usedThisMonth: number;
  remaining: number;
  resetAt: string | null;
  serverTime: string;
  planName: string;
  isUnlimited: boolean;
  period: "day" | "rolling" | "monthly" | "trial";
  canUpgrade: boolean;
};
