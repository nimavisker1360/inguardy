"use client";
import { useSyncExternalStore } from "react";
import { CircleHelp } from "lucide-react";
import { displayTime, type DisplayClock, countdown, type Usage } from "@/lib/display-time";
import { useLanguage } from "@/lib/language-context";
import { useClock } from "./LocalTime";
import { classify } from "@/server/ai/classifier";
import { chatText } from "@/server/ai/journal-language";

function validUsage(d: Usage | null): d is Usage {
  return !!d && typeof d.planName === "string" && typeof d.isUnlimited === "boolean"
    && Number.isFinite(d.remaining) && Number.isFinite(d.limit)
    && typeof d.serverTime === "string" && Number.isFinite(Date.parse(d.serverTime))
    && (d.resetAt == null || (typeof d.resetAt === "string" && Number.isFinite(Date.parse(d.resetAt))));
}

const empty = { data: null as (Usage & { simulated?: boolean }) | null, checking: true, now: 0 };
let current = empty;
const watchers = new Set<() => void>();
let last = 0,
  wall = 0,
  base = 0,
  next = 0,
  interval: number | undefined;
let request: AbortController | undefined;
let channel: BroadcastChannel | undefined;
let again = false;
function publish(state: typeof empty) {
  current = state;
  watchers.forEach((f) => f());
}
async function sync() {
  if (request || !watchers.size) return;
  if (!navigator.onLine) {
    offline();
    return;
  }
  const controller = (request = new AbortController());
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch("/api/ai/usage", { cache: "no-store", signal: controller.signal });
    if (!res.ok) throw Error();
    const data: Usage = await res.json();
    if (request !== controller) return;
    if (!validUsage(data) || !Object.values(data.features ?? {}).every(validUsage)
      || (data.backtest && (!Number.isFinite(data.backtest.remaining)
        || !Number.isFinite(data.backtest.limit)
        || (data.backtest.resetAt != null && !Number.isFinite(Date.parse(data.backtest.resetAt)))))) throw Error("Invalid usage response");
    last = performance.now();
    wall = Date.now();
    base = Date.parse(data.serverTime);
    if (!Number.isFinite(base) || (data.resetAt && Date.parse(data.resetAt) <= base)) throw Error();
    next = last + 120000;
    publish({ data, now: base, checking: false });
  } catch {
    if (request === controller) {
      next = performance.now() + 15000;
      publish({ ...current, checking: true });
    }
  } finally {
    window.clearTimeout(timeout);
    if (request === controller) {
      request = undefined;
      if (again) {
        again = false;
        void sync();
      }
    }
  }
}
function resets(){return [current.data?.resetAt,current.data?.backtest?.resetAt,...Object.values(current.data?.features??{}).map(v=>v.resetAt)]}
function expired(now: number) {
  return resets().some((x) => x && now >= Date.parse(x));
}
function tick() {
  if (document.hidden || !navigator.onLine) return;
  const t = performance.now(),
    elapsed = t - last;
  const now = base + elapsed;
  if (!current.checking && (Math.abs(Date.now() - wall - elapsed) > 3000 || expired(now))) {
    publish({ ...current, checking: true, now });
    next = 0;
  }
  if (t >= next) void sync();
  if (!current.checking && resets().some(Boolean))
    publish({ ...current, now });
}
function offline() {
  request?.abort();
  publish({ ...current, checking: true });
}
function resume() {
  if (document.hidden) return;
  tick();
  if (current.checking || performance.now() - last > 3000) void sync();
}
function invalidate() {
  if (request) again = true;
  else void sync();
}
export function refreshCredits() {
  invalidate();
  if (channel) channel.postMessage("refresh");
  else if (typeof BroadcastChannel !== "undefined") {
    const sender = new BroadcastChannel("inguardy-credits");
    sender.postMessage("refresh");
    sender.close();
  }
}
function subscribe(fn: () => void) {
  watchers.add(fn);
  if (watchers.size === 1) {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("inguardy-credits");
      channel.onmessage = invalidate;
    }
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    interval = window.setInterval(tick, 1000);
    void sync();
  }
  return () => {
    watchers.delete(fn);
    if (!watchers.size) {
      window.clearInterval(interval);
      channel?.close();
      channel = undefined;
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
      request?.abort();
      request = undefined;
      again = false;
      current = empty;
    }
  };
}
const server = () => empty;
export function useAiAccess(backtest = false,feature='') {
  return useSyncExternalStore(
    subscribe,
    () =>
      !current.checking &&
      (!feature || !!current.data?.creditRanges?.[feature]) &&
      (!backtest || !current.data?.backtest || !!current.data.backtest.remaining) &&
      !!((current.data?.features?.[feature]??current.data)?.isUnlimited ||
        ((current.data?.features?.[feature]??current.data)?.remaining??0) >=
          (current.data?.creditRanges?.[feature]?.min ?? current.data?.weights?.[feature] ?? 1)),
    () => false,
  );
}
export function useChatAccess(feature: "AI Assistant" | "Trade Chat", input: string) {
  const allowed = useAiAccess(false, feature);
  const {data,checking} = useSyncExternalStore(subscribe, () => current, server);
  const blocked = data?.blockedChatTasks?.[feature];
  const canAsk = (prompt: string) => {
    const intent = classify({prompt});
    if (checking || blocked?.includes(intent.task)) return false;
    return allowed || (feature === "AI Assistant" && !!data?.localJournal && intent.level === 0);
  };
  const intent = classify({prompt:input});
  const notice = input.trim() && blocked?.includes(intent.task) ?
    <p role="status" dir="auto" className="text-xs">{chatText(intent.language, "blocked")}</p> : null;
  return {allowed,canAsk,notice};
}
export function AIUsageIndicator({
  feature="",
  manual,
  settings = false,
  showBalance = !settings,
  preview,
  backtest = false,
}: {
  feature?:string;
  backtest?: boolean;
  preview?: DisplayClock;
  manual?: string | (() => void);
  settings?: boolean;
  showBalance?: boolean;
}) {
  const { data, checking, now } = useSyncExternalStore(subscribe, () => current, server);
  const d=data?.features?.[feature]?{...data.features[feature],backtest:data.backtest}:data;
  const { format, pref } = useClock();
  const { language } = useLanguage();
  const fa = language === "fa";
  const text = (en: string, ir: string) => (fa ? ir : en);
  if (checking || !d)
    return (
      <span className="block text-xs py-1" role="status">
        {text("Checking AI credits…", "در حال بررسی اعتبار هوش مصنوعی…")}
      </span>
    );
  const ratio = d.isUnlimited ? 1 : d.limit ? d.remaining / d.limit : 0;
  const range = data?.creditRanges?.[feature];
  const charge = range ? (range.min === range.max ? range.min : range.min + "–" + range.max) : data?.weights?.[feature] ?? 1;
  const tone =
    ratio > 0.5
      ? "text-emerald-700 dark:text-emerald-400"
      : ratio >= 0.2
        ? "text-yellow-700 dark:text-yellow-300"
        : ratio
          ? "text-orange-700 dark:text-orange-300"
          : "text-red-700 dark:text-red-400";
  const explanation = data?.features?.[feature]?text("This feature has its own allowance.","این قابلیت سهمیه مستقل دارد."):text(
    "Credits are reserved during processing and released on failure. Display time zone does not change the allowance.",
    "اعتبار هنگام پردازش رزرو و در صورت خطا آزاد می‌شود. منطقهٔ زمانی نمایش، سهمیه را تغییر نمی‌دهد.",
  );
  const period =
    d.period === "trial"
      ? text("entire trial", "کل دوره آزمایشی")
      : d.period === "monthly"
        ? text("this month", "این ماه")
        : d.period === "rolling"
          ? text("rolling 24 hours", "۲۴ ساعت گذشته")
          : text("today", "امروز");
  return (
    <div
      data-ai-credits=""
      dir={fa ? "rtl" : "ltr"}
      className="min-w-0 space-y-1 py-2 text-start text-xs leading-relaxed text-slate-600 dark:text-slate-300 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap gap-2">
      <a className="font-semibold text-blue-700 underline dark:text-blue-300" href="/dashboard/ai-usage">{text("AI Usage","مصرف هوش مصنوعی")}</a>
      {feature && (range ? <span>{text("Action cost","هزینه اقدام")} · {charge} {text("credits","اعتبار")}</span>
        : <span>{text("AI action unavailable", "این قابلیت هوش مصنوعی در دسترس نیست")}</span>)}
      {feature === "AI Assistant" && data?.localJournal && <span>{text("Local statistics are free.", "آمار محلی رایگان است.")}</span>}
      </div>
      {data?.simulated && <strong className="block text-amber-700 dark:text-amber-300">
        {text("Sandbox · Simulated AI credits", "سندباکس · اعتبار شبیه‌سازی‌شده")}
      </strong>}
      {(showBalance || data?.simulated) && (
        <>
          <div className="flex items-center gap-1 flex-wrap">
            <strong>{text("AI Analysis Credits", "اعتبار تحلیل هوش مصنوعی")}</strong>
            <span tabIndex={0} className="group relative cursor-help" aria-label={explanation}>
              <CircleHelp size={14} />
              <span
                role="tooltip"
                className="absolute end-0 bottom-full z-50 hidden w-40 rounded-lg bg-slate-900 p-2 text-xs text-white shadow-md group-hover:block group-focus:block"
              >
                {explanation}
              </span>
            </span>
            <span className={"font-semibold " + tone}>
              {d.isUnlimited ? (
                text("Unlimited", "نامحدود")
              ) : (
                <>
                  <bdi dir="ltr">
                    {d.remaining} / {d.limit}
                  </bdi>{" "}
                  {text("remaining", "باقی‌مانده")} · {period}
                </>
              )}
            </span>
          </div>
          {!d.isUnlimited && (
            <div className="h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={"h-full rounded-full bg-current " + tone}
                style={{ width: ratio * 100 + "%" }}
              />
            </div>
          )}
          <div>
            {d.planName} · {text("Shared across AI features", "مشترک بین امکانات هوش مصنوعی")}
          </div>
          {!ratio && (
            <strong className={tone}>
              {!d.limit
                ? text("This plan has no AI credits.", "این پلن اعتبار هوش مصنوعی ندارد.")
                : text(
                    "You've used all your AI analyses for this period.",
                    "تمام اعتبار این دوره مصرف شده است.",
                  )}
            </strong>
          )}
        </>
      )}
      {d.resetAt ? (
        <div className="flex flex-wrap gap-x-2">
          <span>
            {settings
              ? text("AI credits reset", "تمدید اعتبار هوش مصنوعی")
              : text("Next reset", "تمدید بعدی")}{" "}
            · <bdi dir="ltr">{preview ? displayTime(d.resetAt, preview, "both", fa) : format(d.resetAt)}</bdi>{" "}
            · <bdi>{preview?.timeZone ?? pref.timeZone}</bdi>
          </span>
          <span>
            {text("Resets in", "تا تمدید")}{" "}
            <bdi dir="ltr" className="tabular-nums">
              {countdown(Date.parse(d.resetAt) - now)}
            </bdi>
          </span>
        </div>
      ) : (
        settings && (
          <span>
            {text("AI credits reset · No scheduled reset", "اعتبار هوش مصنوعی · تمدید زمان‌بندی نشده")}
          </span>
        )
      )}
      {backtest && d.backtest && (
        <div>
          {text(
            "Playbook & Backtest requests · rolling 24 hours",
            "درخواست پلی‌بوک و بک‌تست · ۲۴ ساعت گذشته",
          )}{" "}
          ·{" "}
          <bdi>
            {d.backtest.remaining} / {d.backtest.limit}
          </bdi>{" "}
          {text("remaining", "باقی‌مانده")}{" "}
          {d.backtest.resetAt && (
            <>
              {" "}
              · {text("Next credit", "اعتبار بعدی")} <bdi>{format(d.backtest.resetAt)}</bdi> ·{" "}
              <bdi>{countdown(Date.parse(d.backtest.resetAt) - now)}</bdi>
            </>
          )}
        </div>
      )}
      {(!ratio || (backtest && d.backtest && !d.backtest.remaining)) && !settings && (
        <div className="flex flex-wrap gap-3 font-semibold text-blue-700 dark:text-blue-300">
          <a href="/premium" target="_blank" rel="noopener noreferrer">
            {!ratio && d.canUpgrade
              ? text("Upgrade Plan", "ارتقای پلن")
              : text("View Plans", "مشاهده پلن‌ها")}
          </a>
          {typeof manual === "function" ? (
            <button type="button" onClick={manual}>
              {text("Continue Manually", "ادامه دستی")}
            </button>
          ) : (
            manual && (
              <a href={manual} target="_blank" rel="noopener noreferrer">
                {text("Continue Manually", "ادامه دستی")}
              </a>
            )
          )}
        </div>
      )}
    </div>
  );
}
