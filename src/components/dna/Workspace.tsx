"use client";
import {assessmentLength,slots} from "@/lib/assessment-format";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Languages,
  ArrowRight,
  Clock3,
  ShieldCheck,
  ClipboardList,
  Save,
  SunMoon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InguardyBrand } from "@/components/layout/InguardyBrand";
import { PERSIAN_LANGUAGE_ENABLED, LANGUAGE_SWITCHER_ENABLED } from "@/lib/language-preferences";
import type { FormView, Question, Kind } from "@/lib/dna";
import { kindName } from "./Trend";
import { Plans } from "./Plans";
import { DnaReport } from "./Report";
import type { Report } from "@/server/dna/report";
import { Candles } from "./Candles";
export const panel =
  "rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 p-5 sm:p-8 shadow-sm";
export const muted = "text-slate-600 dark:text-slate-300 text-sm leading-7";
type Inventory = {
  options: { kind: Kind; open?: string; date: string | null; ready: boolean }[];
  rows: { id: string; kind: Kind; submittedAt: string | null }[];
  ready: boolean;
};
type Payload = {
  form?: FormView;
  id?: string;
  report?: Report;
  error?: string;
};
export function Choices({
  q,
  fa,
  answer,
  choose,
  disabled,
}: {
  q: Question;
  fa: boolean;
  answer?: string;
  choose: (o: string) => void;
  disabled?: boolean;
}) {
  const l = fa ? "fa" : "en";
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <legend className="font-bold text-lg sm:text-xl leading-8 mb-4">
        {q.prompt[l]}
      </legend>
      {q.chart && <Candles key={q.id} chart={q.chart} fa={fa} />}
      <div className="grid gap-2">
        {q.options.map((o, i) => (
          <label
            key={o.id}
            className={
              "cursor-pointer flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium leading-6 transition focus-within:ring-2 focus-within:ring-blue-500 " +
              (answer === o.id
                ? "border-blue-500 bg-blue-50 dark:bg-blue-950/50"
                : "border-slate-200 dark:border-slate-700 hover:border-blue-400")
            }
          >
            <input
              type="radio"
              className="size-4 shrink-0 accent-blue-600"
              name={q.id}
              checked={answer === o.id}
              onChange={() => choose(o.id)}
            />
            <span className={i === 4 && q.slot !== "P2" ? "font-semibold" : ""}>{o.text[l]}</span>
            {answer === o.id && (
              <Check className="ms-auto text-blue-500 shrink-0" size={18} />
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
function Helix() {
  const points = Array.from({ length: 33 }, (_, i) => ({
    x: 10 + i * 8,
    y: Math.sin(i * 0.29) * 46,
  }));
  return (
    <svg
      className="w-60 hidden sm:block shrink-0 -rotate-[26deg]"
      viewBox="0 0 280 140"
      aria-hidden
    >
      {points.map(({ x, y }) => (
        <line
          key={x}
          x1={x}
          x2={x}
          y1={70 + y}
          y2={70 - y}
          stroke="#5b90ec"
          strokeWidth="2"
        />
      ))}
      {[-1, 1].map((sign) => (
        <g key={sign} fill={sign === 1 ? "#7dd3fc" : "#bfdbfe"}>
          {points.map(({ x, y }) => (
            <circle key={x} cx={x} cy={70 + sign * y} r={3.4} />
          ))}
        </g>
      ))}
    </svg>
  );
}
export function Workspace({
  initialId,
  persian,
}: {
  initialId?: string;
  persian: boolean;
}) {
  const [fa, setFa] = useState(PERSIAN_LANGUAGE_ENABLED && persian),
    l = fa ? "fa" : "en",
    t = (en: string, ir: string) => (fa ? ir : en);
  const [data, set] = useState<Payload>({}),
    [list, update] = useState<Inventory>(),
    [busy, wait] = useState(false),
    [retry, fail] = useState<null | (() => void)>(null),
    [stale, conflict] = useState(false);
  const pending = useRef(false),
    head = useRef<HTMLHeadingElement>(null);
  const f = data.form,
    i = f?.cursor ?? 0,
    q = f?.questions[i],
    size = f?.questions.length ?? 0;
  const home = "/assessment" + (fa ? "?lang=fa" : "");
  async function run(body?: Record<string, unknown>, exit = false) {
    if (pending.current) return;
    pending.current = true;
    wait(true);
    fail(null);
    conflict(false);
    try {
      const res = await fetch("/api/assessment", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        ...(body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {}),
      });
      const v = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          conflict(true);
          return;
        }
        if (res.status === 401) {
          location.assign(
            "/login?redirect=" +
              encodeURIComponent(location.pathname + location.search),
          );
          return;
        }
        throw Error();
      }
      if (!body) update(v);
      else if (exit) location.assign(home);
      else {
        set(v);
        history.replaceState(
          null,
          "",
          "/assessment?id=" +
            encodeURIComponent(v.form?.id ?? v.id) +
            (fa ? "&lang=fa" : ""),
        );
        if (!v.form || v.form.cursor !== i)
          requestAnimationFrame(() => head.current?.focus());
      }
    } catch {
      fail(() => () => run(body, exit));
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  // The initial deep link is consumed once. Subsequent navigation stays in the saved session.
  useEffect(() => {
    void run(initialId ? { op: "read", id: initialId } : undefined);
  }, [initialId]); // eslint-disable-line react-hooks/exhaustive-deps
  function save(cursor: number, option?: string, exit = false) {
    if (!f) return;
    const item = option ? q : f.questions.find((x) => !!f.answers[x.id]);
    if (!item) {
      if (exit) location.assign(home);
      return;
    }
    void run(
      {
        op: "save",
        id: f.id,
        sequence: f.sequence,
        question: item.id,
        option: option ?? f.answers[item.id],
        cursor,
      },
      exit,
    );
  }
  const back = () => save(i - 1);
  return (
    <div
      className="min-h-screen bg-slate-50 text-slate-950 dark:bg-slate-950 dark:text-slate-50"
      dir={fa ? "rtl" : "ltr"}
      lang={l}
    >
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-5xl flex items-center gap-2 py-4 px-4">
          <a
            href={home}
            className="me-auto dark:brightness-0 dark:invert"
            aria-label="Inguardy"
          >
            <InguardyBrand />
          </a>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("Theme", "پوسته")}
            onClick={() => document.documentElement.classList.toggle("dark")}
          >
            <SunMoon size={19} />
          </Button>
          {PERSIAN_LANGUAGE_ENABLED && LANGUAGE_SWITCHER_ENABLED && <Button
            variant="outline"
            onClick={() => {
              setFa(!fa);
              const u = new URL(location.href);
              u.searchParams.set("lang", fa ? "en" : "fa");
              history.replaceState(null, "", u);
            }}
          >
            <Languages size={16} className="me-1" />
            {fa ? "English" : "فارسی"}
          </Button>}
        </div>
      </header>
      <div
        className={
          "mx-auto space-y-5 px-3 sm:px-6 py-6 sm:py-10 " +
          (f ? "max-w-3xl" : "max-w-5xl")
        }
      >
        <h1
          tabIndex={-1}
          ref={head}
          className="flex items-center gap-3 text-sm font-semibold text-blue-600 dark:text-blue-300 focus:outline-none"
        >
          <a href={home}>Trader DNA</a>
          <span aria-hidden>/</span>
          {data.report
            ? t("Report", "گزارش")
            : f
              ? t("Assessment", "ارزیابی")
              : t("Overview", "نمای کلی")}
        </h1>
        {retry && (
          <div className={panel} role="alert">
            {t(
              "Couldn’t confirm your request. Check your connection.",
              "درخواست تأیید نشد. اتصال را بررسی کن.",
            )}{" "}
            <Button onClick={retry}>{t("Retry", "تلاش دوباره")}</Button>
          </div>
        )}
        {stale && (
          <div className={panel} role="alert">
            {t(
              "This assessment changed in another tab.",
              "آزمون در تب دیگری تغییر کرده است.",
            )}{" "}
            <Button onClick={() => location.reload()}>
              {t("Reload", "بازخوانی")}
            </Button>
          </div>
        )}
        {!f && !data.report && list && (
          <>
            <section className="flex gap-5 items-center bg-gradient-to-br from-blue-950 via-blue-900 to-blue-700 text-white rounded-3xl p-6 sm:p-10 overflow-hidden">
              <div className="grow space-y-5">
                <div className="font-bold text-blue-200 text-sm">
                  {t("FREE ASSESSMENT", "ارزیابی رایگان")}
                </div>
                <h2 className="font-bold tracking-tight text-3xl sm:text-4xl leading-tight">
                  {t("Discover your Trader DNA", "شناخت سبک معامله‌گری تو")}
                </h2>
                <p className="text-blue-100 leading-7">
                  {t(
                    "Explore your knowledge, risk decisions and trading habits. Get a free report and a four-week practice plan.",
                    "دانش، تصمیم‌های ریسک و عادت‌های معاملاتی‌ات را بررسی کن و گزارش رایگان و برنامه تمرینی چهار هفته‌ای بگیر.",
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  {[
                    [ClipboardList, assessmentLength(fa)],
                    [
                      Clock3,
                      t("No timer", "بدون زمان‌سنج"),
                    ],
                    [ShieldCheck, t("No card or MT5", "بدون کارت یا MT5")],
                  ].map(
                    ([Icon, text]) =>
                      typeof Icon !== "string" && (
                        <span
                          key={String(text)}
                          className="flex gap-2 items-center"
                        >
                          <Icon size={17} />
                          {String(text)}
                        </span>
                      ),
                  )}
                </div>
                <div className="flex flex-wrap gap-3 items-center">
                  {list.ready && (
                    <Button
                      size="lg"
                      disabled={busy}
                      className="bg-white text-blue-900 hover:bg-blue-50 gap-2"
                      onClick={() =>
                        run({ op: "start", kind: "initial_assessment" })
                      }
                    >
                      {t("Start assessment", "شروع ارزیابی")}
                      <ArrowRight className="rtl:rotate-180" size={17} />
                    </Button>
                  )}
                  <Link
                    className="text-sm underline underline-offset-4"
                    href="/dashboard/academy"
                  >
                    {t("Continue learning", "ادامه مسیر یادگیری")}
                  </Link>
                </div>
              </div>
              <Helix />
            </section>
            {list.rows.length > 0 && (
              <section className={panel + " grid gap-3"}>
                {list.options.map((o) => (
                  <div
                    className="flex flex-wrap gap-2 items-center justify-between"
                    key={o.kind}
                  >
                    <b>
                      {kindName(o.kind, fa)} ·{" "}
                      {o.kind === "initial_assessment" ? slots.length : 10}
                    </b>
                    {o.open ? (
                      <Button
                        disabled={busy}
                        onClick={() => run({ op: "read", id: o.open })}
                      >
                        {t("Resume assessment", "ادامه ارزیابی")}
                      </Button>
                    ) : o.ready ? (
                      o.kind !== "initial_assessment" && (
                        <Button
                          disabled={busy}
                          onClick={() => run({ op: "start", kind: o.kind })}
                        >
                          {t("Start ", "شروع ") + kindName(o.kind, fa)}
                        </Button>
                      )
                    ) : (
                      <span>
                        {t("Available ", "در دسترس از ") +
                          new Date(o.date!).toLocaleString(l)}
                      </span>
                    )}
                  </div>
                ))}
              </section>
            )}
            {list.rows.some((x) => x.submittedAt) && (
              <section className={panel + " grid gap-3"}>
                <h2 className="font-bold">{t("Your history", "تاریخچه تو")}</h2>
                {list.rows
                  .filter((x) => x.submittedAt)
                  .map((r) => (
                    <Button
                      key={r.id}
                      variant="outline"
                      onClick={() => run({ op: "read", id: r.id })}
                    >
                      {r.submittedAt
                        ? kindName(r.kind, fa) +
                          " · " +
                          t("Report", "گزارش") +
                          " · " +
                          new Date(r.submittedAt).toLocaleDateString(l)
                        : t("Resume assessment", "ادامه ارزیابی")}
                    </Button>
                  ))}
              </section>
            )}
          </>
        )}
        {f && (
          <section className={panel + " space-y-5"}>
            <div className="flex justify-between gap-1 items-center text-sm font-semibold">
              {q
                ? t("Question ", "سؤال ") +
                  (i + 1).toLocaleString(l) +
                  t(" of ", " از ") +
                  size.toLocaleString(l)
                : t("Review answers", "مرور پاسخ‌ها")}
              <span
                className="text-xs text-emerald-700 dark:text-emerald-300"
                role="status"
              >
                {busy
                  ? t("Saving…", "در حال ذخیره…")
                  : !retry && !stale && t("Saved", "ذخیره شد")}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-500 transition-all"
                style={{
                  width: (100 * Object.keys(f.answers).length) / size + "%",
                }}
              />
            </div>
            {q ? (
              <Choices
                q={q}
                fa={fa}
                answer={f.answers[q.id]}
                choose={(o) => save(i, o)}
                disabled={busy || !!retry || stale}
              />
            ) : (
              <div className="grid gap-2">
                {f.questions.map((x, j) => (
                  <button
                    className="text-start rounded-xl p-3 text-sm border border-slate-300 dark:border-slate-700"
                    key={x.id}
                    onClick={() => save(j)}
                  >
                    {j + 1}. {x.prompt[l]}
                    <b className="block text-blue-600 dark:text-blue-300 mt-1">
                      {x.options.find((o) => o.id === f.answers[x.id])?.text[l]}
                    </b>
                  </button>
                ))}
              </div>
            )}
            {f.conflict && (
              <p role="alert" className={muted}>
                {t(
                    "You selected no experience and completed trades. Please review the first and third answers.",
                    "سابقه‌ای انتخاب نکردی ولی معامله بسته داری. لطفاً پاسخ اول و سوم را مرور کن.",
                )}
              </p>
            )}
            <div className="grid grid-cols-2 sm:flex items-center gap-2 border-t dark:border-slate-700 pt-4">
              <Button
                variant="outline"
                disabled={!i || busy || stale || !!retry}
                onClick={back}
              >
                {t("Previous", "قبلی")}
              </Button>
              <Button
                variant="ghost"
                className="sm:me-auto gap-1"
                disabled={busy || !!retry}
                onClick={() => save(i, undefined, true)}
              >
                <Save size={15} />
                {t("Save & exit", "ذخیره و خروج")}
              </Button>
              <Button
                size="lg"
                className="col-span-2 bg-blue-600 text-white hover:bg-blue-700"
                disabled={
                  busy ||
                  stale ||
                  !!retry ||
                  (q
                    ? !f.answers[q.id]
                    : Object.keys(f.answers).length !== size)
                }
                onClick={() =>
                  q
                    ? save(i + 1)
                    : run({ op: "submit", id: f.id, sequence: f.sequence })
                }
              >
                {q
                  ? i === size - 1
                    ? t("Review", "مرور")
                    : t("Next", "بعدی")
                  : t("Submit assessment", "ثبت نهایی")}
              </Button>
            </div>
          </section>
        )}
        {!!data.report && (
          <>
            <DnaReport r={data.report} fa={fa} />
            <Button asChild>
              <a href={home}>
                {t("History & reassessment", "تاریخچه و ارزیابی مجدد")}
              </a>
            </Button>
            <Plans id={data.id!} r={data.report} fa={fa} />
          </>
        )}
        {busy && !f && <p role="status">{t("Loading…", "در حال بارگذاری…")}</p>}
      </div>
    </div>
  );
}
