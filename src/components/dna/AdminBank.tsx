"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { axes, type Question } from "@/lib/dna";
import type { AdminData } from "@/server/dna/admin";
import type { Item, Bank } from "@/server/dna/model";
import type { Report } from "@/server/dna/report";
import type { Guidance } from "@/server/dna/path";
import { Choices } from "./Workspace";
import { DnaReport } from "./Report";
import { Plans } from "./Plans";
import {
  RecommendationSettings,
  ConversionAnalytics,
} from "./RecommendationSettings";
import { additionalGoals } from "@/lib/dna-recommendation";

const root = "/api/admin/assessment";
const slots = "P1 P2 P3 K1 K2 T1 T2 T3 T4 R1 R2 E1 E2 D1 D2".split(" ");
const field = inputClass + " w-full min-w-0";
export function AdminBank() {
  const [fa, language] = useState(false),
    t = (en: string, ir: string) => (fa ? ir : en);
  const [d, set] = useState<AdminData>(),
    [form, change] = useState<Bank>(),
    [at, select] = useState(0),
    [busy, wait] = useState(false),
    [message, note] = useState("");
  const [term, search] = useState(""),
    [filters, filter] = useState(["", "", "", "", ""]),
    [tab, show] = useState(0),
    [mobile, size] = useState(false),
    [days, range] = useState(30);
  const [sample, ask] = useState<Question[]>([]),
    [answers, answer] = useState<Record<string, string>>({}),
    [result, grade] = useState<{ report: Report; preview: Guidance }>();
  const [pending, stage] = useState<{
    form: Bank;
    delta: {
      added: string[];
      missing: string[];
      changed: string[];
      rules: boolean;
    };
  }>();
  async function call(body?: unknown, id = 0, period = days) {
    wait(true);
    note("");
    try {
      const res = await fetch(
        root + "?id=" + id + "&days=" + period,
        body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : { cache: "no-store" },
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      return data;
    } catch (e) {
      note(
        t(
          "Request failed. Check the revision and required fields.",
          "درخواست ناموفق بود. نسخه و فیلدها را بررسی کن.",
        ) +
          " " +
          String(e),
      );
      return null;
    } finally {
      wait(false);
    }
  }
  async function load(id = 0, period = days) {
    const v = await call(undefined, id, period);
    if (v) {
      set(v);
      change(v.form);
      select(0);
      stage(undefined);
      grade(undefined);
      ask([]);
    }
  }
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form || !d) return <AdminCard>{message || "Loading…"}</AdminCard>;
  const q = form.items[at],
    base = d.versions[0].id,
    m = d.metrics;
  const count = (s: string) =>
    form.items.filter((x) => x.active && x.slot === s).length;
  const patch = (v: Partial<Item>) =>
    change({
      ...form,
      items: form.items.map((x, i) => (i === at ? { ...x, ...v } : x)),
    });
  const setRules = (v: Partial<Bank["rules"]>) =>
    change({ ...form, rules: { ...form.rules, ...v } });
  const list = form.items
    .map((x, i) => ({ x, i }))
    .filter(
      ({ x }) =>
        [x.id, x.prompt.en, x.prompt.fa]
          .join(" ")
          .toLowerCase()
          .includes(term.toLowerCase()) &&
        filters.every(
          (value, j) =>
            !value ||
            (j === 3
              ? !!x.prompt[value as "en" | "fa"]
              : [
                  x.slot[0],
                  x.slot,
                  x.difficulty,
                  "",
                  x.active ? "active" : "archived",
                ][j] === value),
        ),
    );
  const create = (copy: boolean) => {
    const id = q.slot[0] + crypto.randomUUID().slice(0, 8);
    const item = {
      ...q,
      id,
      ...(copy
        ? {}
        : {
            prompt: { en: "", fa: "" },
            ...(q.correct ? { correct: "", reason: { en: "", fa: "" } } : {}),
            options: q.options.map((o) => ({
              ...o,
              text:
                q.correct && o.id !== "unknown" ? { en: "", fa: "" } : o.text,
            })),
          }),
    };
    change({ ...form, items: [...form.items, item] });
    select(form.items.length);
    search("");
    filter(["", "", "", "", ""]);
  };
  const save = async (op: string, source?: number) => {
    if (
      op !== "save" &&
      !confirm(
        t(
          "Publish this revision for new attempts?",
          "این نسخه برای تلاش‌های جدید منتشر شود؟",
        ),
      )
    )
      return;
    const v = await call(
      op === "rollback" ? { op, source, base } : { op, form, base },
    );
    if (v) {
      await load();
      note(t("Saved revision ", "نسخه ذخیره شد ") + v.id);
    }
  };
  const exportFile = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(form, null, 2)], { type: "application/json" }),
    );
    a.download = "PRIVATE-initial-v1-" + d.selected + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const number = (label: string, v: number, on: (n: number) => void) => (
    <label key={label} className="text-xs">
      {label}
      <input
        className={field}
        type="number"
        min="0"
        max="100"
        value={v}
        onChange={(e) => on(+e.target.value)}
      />
    </label>
  );
  const progress = sample.find((x) => !answers[x.id]);
  return (
    <div dir={fa ? "rtl" : "ltr"} className="space-y-4 min-w-0 text-sm">
      <div className="flex flex-wrap gap-3 items-center">
        <div className="grow">
          <p className="text-blue-700 dark:text-blue-300">
            {t(
              "Trader DNA / Subscription recommendations",
              "ارزیابی معامله‌گر / پیشنهاد اشتراک",
            )}
          </p>
          <h1 className="text-2xl font-bold">
            {t("Trader DNA · Question bank", "بانک سؤالات Trader DNA")}
          </h1>
        </div>
        <Button variant="outline" onClick={() => language(!fa)}>
          {fa ? "English" : "فارسی"}
        </Button>
        <Button
          disabled={busy || d.selected !== base}
          onClick={() => save("save")}
        >
          {t("Save draft", "ذخیره پیش‌نویس")}
        </Button>
        <Button
          disabled={busy || d.selected !== base || slots.some((s) => !count(s))}
          onClick={() => save("publish")}
        >
          {t("Publish version", "انتشار نسخه")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {[
          t("Questions", "سؤالات"),
          t("Rules & import", "قواعد و ورود"),
          t("Practice test", "آزمون نمونه"),
          t("Results", "نتایج"),
          t("Version log", "تاریخچه نسخه"),
          t("Recommendations", "پیشنهاد پلن"),
        ].map((s, i) => (
          <Button
            key={s}
            variant={tab === i ? "default" : "outline"}
            onClick={() => show(i)}
          >
            {s}
          </Button>
        ))}
      </div>
      {!d.available && (
        <p role="alert">
          {t(
            "Assessment unavailable. Check all 15 slots and publish a valid revision.",
            "آزمون در دسترس نیست. هر ۱۵ گروه را بررسی و یک نسخه معتبر منتشر کن.",
          )}
        </p>
      )}
      {message && (
        <p role="status" className="p-3 bg-blue-900 text-white rounded-md">
          {message}
        </p>
      )}
      <AdminCard>
        <div className="flex gap-2 flex-wrap items-center">
          <b>
            v{d.selected} · {form.items.length} ·{" "}
            {d.versions.find((x) => x.id === d.selected)?.published
              ? t("Published", "منتشرشده")
              : t("Draft", "پیش‌نویس")}
          </b>
          {slots.map((s) => (
            <span
              key={s}
              className={
                "rounded-lg p-2 text-xs " +
                (count(s) < 3
                  ? "bg-orange-900 text-white"
                  : "bg-blue-500/10 text-blue-700 dark:text-blue-300")
              }
            >
              {s} × {count(s)}
            </span>
          ))}
        </div>
        {slots.some((s) => count(s) < 3) && (
          <p role="alert">
            {t(
              "Reduced variety. Empty groups block publication.",
              "تنوع کم است. گروه خالی مانع انتشار می‌شود.",
            )}
          </p>
        )}
      </AdminCard>
      {tab === 0 && q && (
        <>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <input
              className={field}
              value={term}
              placeholder={t("Search questions", "جستجو")}
              onChange={(e) => search(e.target.value)}
            />
            {[
              ["P", "K", "T", "R", "E", "D"],
              slots,
              [...new Set(form.items.map((x) => x.difficulty))],
              ["en", "fa"],
              ["active", "archived"],
            ].map((values, j) => (
              <select
                className={field}
                key={j}
                aria-label={
                  [
                    t("Category", "دسته"),
                    t("Slot", "گروه"),
                    t("Difficulty", "سطح"),
                    t("Language", "زبان"),
                    t("Status", "وضعیت"),
                  ][j]
                }
                value={filters[j]}
                onChange={(e) =>
                  filter(filters.map((x, i) => (i === j ? e.target.value : x)))
                }
              >
                <option value="">
                  {
                    [
                      t("Category", "دسته"),
                      t("Slot", "گروه"),
                      t("Difficulty", "سطح"),
                      t("Language", "زبان"),
                      t("Status", "وضعیت"),
                    ][j]
                  }
                </option>
                {values.map((x) => (
                  <option key={x} value={x}>
                    {fa
                      ? ((
                          {
                            active: "فعال",
                            archived: "بایگانی",
                            basic: "پایه",
                            applied: "کاربردی",
                            self: "خودارزیابی",
                            fa: "فارسی",
                            en: "انگلیسی",
                          } as Record<string, string>
                        )[x] ?? x)
                      : x}
                  </option>
                ))}
              </select>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(210px,1fr)_minmax(0,2fr)]">
            <div className="overflow-auto max-h-72 lg:max-h-[780px] space-y-1">
              {list.map(({ x, i }) => (
                <button
                  key={x.id}
                  className={
                    "w-full block text-start rounded-xl p-3 " +
                    (i === at ? "bg-blue-600 text-white" : "bg-slate-500/10")
                  }
                  onClick={() => select(i)}
                >
                  <b>
                    {x.id} · {x.slot}{" "}
                    {!x.active ? " · " + t("Archived", "بایگانی") : ""}
                  </b>
                  <p className="mt-1">
                    {
                      x.prompt[
                        filters[3] === "fa" || (!filters[3] && fa) ? "fa" : "en"
                      ]
                    }
                  </p>
                </button>
              ))}
            </div>
            <AdminCard className="space-y-4 min-w-0">
              <div className="flex gap-2 flex-wrap items-center">
                <b className="me-auto">{q.id}</b>
                <Button variant="outline" onClick={() => create(false)}>
                  {t("New in group", "جدید در گروه")}
                </Button>
                <Button variant="outline" onClick={() => create(true)}>
                  {t("Copy", "کپی")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => patch({ active: !q.active })}
                >
                  {q.active ? t("Archive", "بایگانی") : t("Restore", "بازیابی")}
                </Button>
              </div>
              <label>
                {t("Difficulty", "سطح")}
                <input
                  className={field}
                  value={q.difficulty}
                  onChange={(e) => patch({ difficulty: e.target.value })}
                />
              </label>
              {(["en", "fa"] as const).map((l) => (
                <label key={l} className="block">
                  {t("Prompt", "پرسش")} · {l}
                  <textarea
                    dir={l === "fa" ? "rtl" : "ltr"}
                    className={field + " min-h-16 py-2"}
                    value={q.prompt[l]}
                    onChange={(e) =>
                      patch({ prompt: { ...q.prompt, [l]: e.target.value } })
                    }
                  />
                </label>
              ))}
              <details>
                <summary className="cursor-pointer font-bold py-2">
                  {t(
                    "Private options, key and reasoning",
                    "گزینه‌ها، کلید و دلیل خصوصی",
                  )}
                </summary>
                {q.options.map((o, j) => (
                  <div
                    key={o.id}
                    className="grid grid-cols-[64px_1fr_1fr] items-center gap-2 my-2"
                  >
                    <label>
                      {q.correct !== undefined && j < 4 && (
                        <input
                          aria-label={o.id}
                          type="radio"
                          name="key"
                          checked={o.id === q.correct}
                          onChange={() => patch({ correct: o.id })}
                        />
                      )}{" "}
                      {q.points
                        ? j < 4
                          ? number(o.id, q.points[j]!, (n) =>
                              patch({
                                points: q.points!.map((v, i) =>
                                  i === j ? n : v,
                                ),
                              }),
                            )
                          : "N/A"
                        : o.id}
                    </label>
                    {(["en", "fa"] as const).map((l) => (
                      <input
                        className={field}
                        key={l}
                        dir={l === "fa" ? "rtl" : "ltr"}
                        value={o.text[l]}
                        onChange={(e) =>
                          patch({
                            options: q.options.map((x, i) =>
                              i === j
                                ? {
                                    ...o,
                                    text: { ...o.text, [l]: e.target.value },
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                    ))}
                  </div>
                ))}
                {q.reason &&
                  (["en", "fa"] as const).map((l) => (
                    <label key={l}>
                      {t("Reason", "دلیل")} · {l}
                      <input
                        className={field}
                        value={q.reason![l]}
                        onChange={(e) =>
                          patch({
                            reason: { ...q.reason!, [l]: e.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
              </details>
              {q.chart && (
                <>
                  <label>
                    {t("Lesson reference", "شناسه درس")}
                    <input
                      value={q.lesson}
                      className={field}
                      onChange={(e) => patch({ lesson: e.target.value })}
                    />
                  </label>
                  {!d.lessons.some(
                    (x) => x.sourceId === q.lesson && x.published,
                  ) && (
                    <p>
                      {t(
                        "Lesson missing or unpublished. No direct link.",
                        "درس یافت نشد یا منتشر نشده است. لینک مستقیم ندارد.",
                      )}
                    </p>
                  )}
                  <details>
                    <summary>
                      {t("Replace OHLC · JSON only", "جایگزینی نمودار با JSON")}
                    </summary>
                    <textarea
                      key={q.id}
                      className={field + " min-h-32"}
                      defaultValue={JSON.stringify(q.chart)}
                      onBlur={async (e) => {
                        try {
                          const chart = JSON.parse(e.target.value);
                          if (
                            await call({
                              op: "diff",
                              base,
                              form: {
                                ...form,
                                items: form.items.map((x) =>
                                  x === q ? { ...x, chart } : x,
                                ),
                              },
                            })
                          )
                            patch({ chart });
                        } catch {
                          note("Invalid JSON");
                        }
                      }}
                    />
                  </details>
                </>
              )}
              <Button variant="outline" onClick={() => size(!mobile)}>
                {mobile
                  ? t("Desktop preview", "پیش‌نمایش دسکتاپ")
                  : t("Mobile preview", "پیش‌نمایش موبایل")}
              </Button>
              <div className={mobile ? "max-w-[360px]" : ""}>
                <Choices key={q.id} q={q} fa={fa} choose={() => {}} disabled />
              </div>
            </AdminCard>
          </div>
        </>
      )}
      {tab === 1 && (
        <AdminCard className="space-y-4">
          <h2>
            {t(
              "Axis weights · total must be 100",
              "وزن محورها · جمع باید ۱۰۰ باشد",
            )}
          </h2>
          <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
            {axes.map((k) =>
              number(k, form.rules.weights[k], (v) =>
                setRules({ weights: { ...form.rules.weights, [k]: v } }),
              ),
            )}
            {number(t("Strength", "قوت"), form.rules.strength, (v) =>
              setRules({ strength: v }),
            )}
            {number(t("Practice", "تمرین"), form.rules.weak, (v) =>
              setRules({ weak: v }),
            )}
            {form.rules.levels.map((v, i) =>
              number(t("Level ", "سطح ") + (i + 2), v, (n) =>
                setRules({
                  levels: form.rules.levels.map((x, j) => (i === j ? n : x)),
                }),
              ),
            )}
          </div>
          <Button onClick={exportFile}>
            {t("Export private JSON", "خروجی خصوصی JSON")}
          </Button>
          <label className="block">
            {t("Import private JSON", "ورود خصوصی JSON")}{" "}
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                stage(undefined);
                try {
                  const file = e.target.files?.[0];
                  if (!file || file.size > 1500000) throw Error();
                  const b = JSON.parse(await file.text()),
                    v = await call({ op: "diff", base, form: b });
                  if (v) stage({ form: b, delta: v.delta });
                } catch {
                  note("Invalid JSON");
                }
              }}
            />
          </label>
          {pending && (
            <>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(pending.delta, null, 2)}
              </pre>
              <Button
                disabled={!!pending.delta.missing.length}
                onClick={async () => {
                  if (await call({ op: "save", form: pending.form, base }))
                    await load();
                }}
              >
                {t("Import as draft", "ورود پیش‌نویس")}
              </Button>
            </>
          )}
        </AdminCard>
      )}
      {tab === 2 && (
        <AdminCard className="space-y-4">
          <Button
            onClick={async () => {
              const v = await call({ op: "sample", form });
              if (v) {
                ask(v.questions);
                answer({});
                grade(undefined);
              }
            }}
          >
            {t("Start private simulation", "شروع شبیه‌سازی خصوصی")}
          </Button>
          {progress && (
            <Choices
              key={progress.id}
              q={progress}
              fa={fa}
              choose={(o) => answer({ ...answers, [progress.id]: o })}
            />
          )}
          {!progress && sample.length > 0 && !result && (
            <Button
              onClick={async () => {
                const v = await call({
                  op: "grade",
                  form,
                  ids: sample.map((x) => x.id),
                  answers,
                });
                if (v) grade(v);
              }}
            >
              {t("Preview report", "پیش‌نمایش گزارش")}
            </Button>
          )}
          {result && (
            <>
              <DnaReport fa={fa} r={result.report} />
              <Plans fa={fa} id="" r={result.report} preview={result.preview} />
            </>
          )}
        </AdminCard>
      )}
      {tab === 5 && (
        <RecommendationSettings
          fa={fa}
          version={d.selected}
          live={d.versions.find((v) => v.published)?.id}
          value={form.rules.recommendation}
          change={(recommendation) => setRules({ recommendation })}
          questions={["P1", "P2", "P3"].flatMap((slot) => {
            const item = form.items.find((x) => x.slot === slot && x.active);
            return item
              ? [
                  slot === "P2"
                    ? {
                        ...item,
                        options: [...item.options, ...additionalGoals],
                      }
                    : item,
                ]
              : [];
          })}
        />
      )}
      {tab === 3 && (
        <AdminCard className="space-y-4">
          <label>
            {t("Cohort by start date · days", "بازه شروع · روز")}{" "}
            <select
              className={inputClass}
              value={days}
              onChange={(e) => {
                range(+e.target.value);
                void load(0, +e.target.value);
              }}
            >
              {[7, 30, 90, 365, 3650].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <ConversionAnalytics data={m.conversion} fa={fa} />
          <h2 className="font-bold">
            {t(
              "All assessments including follow-ups",
              "همه ارزیابی‌ها شامل پیگیری‌ها",
            )}
          </h2>
          <div className="grid gap-2 grid-cols-2 md:grid-cols-4">
            {[
              t("Starts", "شروع"),
              t("Completions", "تکمیل"),
              t("Completion %", "درصد تکمیل"),
              t("Median seconds", "میانه ثانیه"),
              t("Don’t know", "نمی‌دانم"),
              t("Incomplete data", "داده ناکافی"),
              t("Unique clicks", "کلیک یکتا"),
              t("Confirmed purchases", "خرید تأییدشده"),
            ].map((x, i) => (
              <div key={x} className="p-3 rounded-xl bg-blue-500/10">
                {x}
                <b className="block text-xl">
                  {
                    [
                      m.started,
                      m.completed,
                      m.percent,
                      m.median,
                      m.unknown,
                      m.partial,
                      m.clicks,
                      m.purchases,
                    ][i]
                  }
                </b>
              </div>
            ))}
          </div>
          <h3>
            {t(
              "Open attempts by last step",
              "تلاش‌های باز به تفکیک آخرین مرحله",
            )}
          </h3>
          <p>{m.drop.map((n, i) => i + 1 + " → " + n).join(" · ")}</p>
          <h3>{t("Recommendations", "پیشنهادها")}</h3>
          <p>
            {Object.entries(m.recommendations)
              .map(([s, n]) => s + " × " + n)
              .join(" · ")}
          </p>
          <h3>{t("Correct answers by item", "پاسخ صحیح هر سؤال")}</h3>
          {Object.entries(m.accuracy).map(([k, x]) => (
            <p key={k}>
              {k} · {Math.round((x.right * 100) / x.n)}% ({x.right}/{x.n})
            </p>
          ))}
        </AdminCard>
      )}
      {tab === 4 && (
        <AdminCard>
          {d.versions.map((v) => (
            <div
              key={v.id}
              className="flex flex-wrap items-center gap-3 py-2 border-b dark:border-slate-700"
            >
              <b>
                v{v.id} · {v.action} ← {v.source ?? "—"}
              </b>
              <span className="grow break-all">
                {v.actor} · {new Date(v.createdAt).toLocaleString()}
              </span>
              <Button onClick={() => load(v.id)}>
                {t("Inspect", "بازبینی")}
              </Button>
              {v.published && (
                <Button onClick={() => save("rollback", v.id)}>
                  {t("Roll back", "بازگردانی")}
                </Button>
              )}
            </div>
          ))}
        </AdminCard>
      )}
    </div>
  );
}
