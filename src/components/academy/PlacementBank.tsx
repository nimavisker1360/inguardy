"use client";
import { useEffect, useState } from "react";
import { AdminCard, inputClass } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import {
  bankSchema,
  scope,
  selected,
  validateForm,
  type Bank,
  type BankView,
  type Item,
  type Locale,
  type PlacementView,
} from "@/lib/academy/placement";
import { LanguageChoice, QuestionPlayer, placementText } from "./Placement";
import type { Catalog } from "./LearningManagement";

const row = "flex flex-wrap items-center gap-2";
const field = inputClass + " min-w-0";
type T = ReturnType<typeof placementText>;
type Preview = NonNullable<PlacementView["ongoing"]>;
function empty(locale: Locale): Bank {
  return {
    locale,
    version: 1,
    bankId: "inguardy-placement-" + locale,
    mode: "OPTIONAL",
    retakes: 0,
    questionsPerCategory: 4,
    minimums: [],
    questions: [],
    ranges: [{ minCorrect: 0, maxCorrect: 0, courseSlug: scope[0], lessonId: "1.1", level: "" }],
  };
}
function blank(locale: Locale, category = ""): Item {
  return {
    id: crypto.randomUUID(),
    prompt: "",
    category,
    locale,
    correctOptionId: "",
    explanation: "",
    options: ["A", "B", "C", "D"].map((id) => ({ id, text: "" })),
    active: true,
    selected: true,
  };
}
function move<A>(list: A[], from: number, to: number) {
  const copy = list.slice();
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}
function Order({ i, length, swap, t }: { i: number; length: number; swap: (to: number) => void; t: T }) {
  return (
    <span className="flex">
      {[-1, 1].map((d) => (
        <Button
          key={d}
          variant="ghost"
          size="sm"
          disabled={i + d < 0 || i + d >= length}
          aria-label={t(d === 1 ? "down" : "up")}
          onClick={() => swap(i + d)}
        >
          {d === 1 ? "↓" : "↑"}
        </Button>
      ))}
    </span>
  );
}
function Rules({
  f,
  update,
  t,
  courses,
}: {
  f: Bank;
  update: (p: Partial<Bank>) => void;
  t: T;
  courses: Catalog[];
}) {
  const categories = [
    ...new Set(
      selected(f)
        .map((q) => q.category)
        .filter(Boolean),
    ),
  ];
  return (
    <details className="rounded-xl border p-4">
      <summary className="cursor-pointer font-semibold">
        {t("rules")} · {selected(f).length}
      </summary>
      <p className="my-3 text-sm">{t("policy")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          {t("entry")}
          <select
            className={field}
            value={f.mode}
            onChange={(e) => update({ mode: e.target.value as Bank["mode"] })}
          >
            <option value="OPTIONAL">{t("optional")}</option>
            <option value="REQUIRED">{t("required")}</option>
          </select>
        </label>
        {(["retakes", "questionsPerCategory"] as const).map((key) => (
          <label key={key}>
            {t(key === "retakes" ? key : "perCategory")}
            <input
              type="number"
              min={key === "retakes" ? 0 : 1}
              className={field}
              value={f[key]}
              onChange={(e) => update({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <p className="my-3 font-medium">{t("minimum")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {[...new Set([...categories, ...f.minimums.map((m) => m.category)])].map((category) => (
          <label key={category}>
            {t(category)} · {selected(f).filter((q) => q.category === category).length}/
            {f.questionsPerCategory}
            <input
              type="number"
              className={field}
              min="0"
              max={f.questionsPerCategory}
              value={f.minimums.find((m) => m.category === category)?.min ?? 0}
              onChange={(e) => {
                const min = Number(e.target.value);
                update({
                  minimums: [
                    ...f.minimums.filter((m) => m.category !== category),
                    ...(min ? [{ category, min }] : []),
                  ],
                });
              }}
            />
          </label>
        ))}
      </div>
      {f.ranges.map((r, i) => {
        const set = (patch: Partial<typeof r>) =>
          update({ ranges: f.ranges.map((x, j) => (i === j ? { ...x, ...patch } : x)) });
        return (
          <div
            key={i}
            className="my-3 grid items-end gap-2 border-t pt-3 sm:grid-cols-2 xl:grid-cols-[5rem_5rem_1fr_2fr_7rem_auto]"
          >
            {(["minCorrect", "maxCorrect"] as const).map((k) => (
              <label key={k}>
                {t(k === "minCorrect" ? "from" : "to")}
                <input
                  className={field}
                  type="number"
                  min={0}
                  value={r[k]}
                  onChange={(e) => set({ [k]: Number(e.target.value) })}
                />
              </label>
            ))}
            <label>
              {t("level")}
              <input className={field} value={r.level} onChange={(e) => set({ level: e.target.value })} />
            </label>
            <label>
              {t("course")}
              <select
                dir="ltr"
                className={field}
                value={r.courseSlug}
                onChange={(e) => set({ courseSlug: e.target.value as typeof r.courseSlug })}
              >
                {scope.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              {t("lesson")}
              <input
                dir="ltr"
                className={field}
                value={r.lessonId}
                list={"targets-" + i}
                onChange={(e) => set({ lessonId: e.target.value })}
              />
              <datalist id={"targets-" + i}>
                {courses
                  .find((c) => c.slug === r.courseSlug)
                  ?.lessons.map((l) => (
                    <option key={l.id} value={l.sourceId ?? ""}>
                      {l.titleEn}
                    </option>
                  ))}
              </datalist>
            </label>
            <Button
              variant="outline"
              disabled={f.ranges.length === 1}
              onClick={() => update({ ranges: f.ranges.filter((_, j) => i !== j) })}
            >
              {t("remove")}
            </Button>
          </div>
        );
      })}
      <Button
        variant="outline"
        onClick={() => {
          const n = f.ranges.at(-1)!.maxCorrect + 1;
          update({ ranges: [...f.ranges, { ...f.ranges.at(-1)!, minCorrect: n, maxCorrect: n }] });
        }}
      >
        {t("addRange")}
      </Button>
    </details>
  );
}

async function request(data: unknown) {
  const response = await fetch("/api/admin/academy/placement", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.fields?.join("\n") || result.code || "requestFailed");
  return result;
}
async function packageData(files: File[]) {
  if (files.length === 1 && files[0].name.toLowerCase().endsWith(".zip") && files[0].size <= 1500000) {
    const reader = new FileReader();
    const zip = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("requestFailed"));
      reader.readAsDataURL(files[0]);
    });
    return { zip };
  }
  async function read(name: string) {
    const matches = files.filter((f) => f.name === name);
    if (matches.length !== 1 || matches[0].size > 1024 * 1024) throw new Error(name + " • invalid");
    try {
      return JSON.parse(await matches[0].text());
    } catch {
      throw new Error(name + " • invalid");
    }
  }
  return {
    files: {
      questions: await read("Questions.json"),
      keys: await read("Answer-Key-SERVER-ONLY.json"),
      rules: await read("Rules-SERVER-ONLY.json"),
    },
  };
}

export function PlacementBank({ courses }: { courses: Catalog[] }) {
  const { language: initial } = useLanguage();
  const [language, setLanguage] = useState(initial),
    [locale, setLocale] = useState<Locale>("en");
  const t = placementText(language);
  const [dirty, mark] = useState(false),
    [busy, wait] = useState(false),
    [notes, note] = useState<string[]>([]);
  return (
    <AdminCard className="space-y-4">
      <div dir={language === "fa" ? "rtl" : "ltr"} className={row + " justify-between"}>
        <h3 className="text-lg font-bold">{t("bank")}</h3>
        <LanguageChoice value={language} set={setLanguage} />
        <label>
          {t("bankLanguage")}{" "}
          <select
            className={inputClass + " max-w-36"}
            value={locale}
            disabled={busy}
            onChange={(e) => {
              if (dirty && !window.confirm(t("discard"))) return;
              mark(false);
              note([]);
              setLocale(e.target.value as Locale);
            }}
          >
            <option value="en">English</option>
            <option value="fa">فارسی</option>
          </select>
        </label>
      </div>
      <BankEditor key={locale} {...{ courses, language, locale, dirty, mark, busy, wait, notes, note }} />
    </AdminCard>
  );
}

function BankEditor({
  courses,
  language,
  locale,
  dirty,
  mark,
  busy,
  wait,
  notes,
  note,
}: {
  courses: Catalog[];
  language: Locale;
  locale: Locale;
  dirty: boolean;
  mark: (v: boolean) => void;
  busy: boolean;
  wait: (v: boolean) => void;
  notes: string[];
  note: (v: string[]) => void;
}) {
  const t = placementText(language);
  const [view, show] = useState<BankView>(),
    [revision, choose] = useState(0);
  const [f, set] = useState<Bank>(() => empty(locale)),
    [id, edit] = useState("");
  const [query, search] = useState(""),
    [status, filter] = useState("all"),
    [category, group] = useState("");
  const [preview, play] = useState<Preview>(),
    [files, upload] = useState<File[]>([]);
  const [checked, check] = useState(false);
  useEffect(() => {
    let active = true;
    request({ action: "read", locale })
      .then((v: BankView) => {
        if (!active) return;
        show(v);
        choose(v.head);
        set(v.form ?? empty(locale));
        edit(v.form?.questions[0]?.id ?? "");
      })
      .catch(() => {
        if (active) note(["requestFailed"]);
      });
    return () => {
      active = false;
    };
  }, [locale, note]);
  const q = f.questions.find((x) => x.id === id);
  const head = view?.head ?? 0,
    historical = revision !== head;
  const update = (p: Partial<Bank>) => {
    set({ ...f, ...p });
    mark(true);
    note([]);
    play(undefined);
  };
  const patch = (p: Partial<Item>) =>
    update({ questions: f.questions.map((x) => (x === q ? { ...x, ...p } : x)) });
  function add(item: Item, replace = false) {
    const list = f.questions.slice();
    if (replace && q) {
      list.splice(
        list.indexOf(q),
        1,
        { ...item, selected: q.selected },
        { ...q, active: false, selected: false },
      );
    } else list.push(item);
    update({ questions: list });
    edit(item.id);
    group("");
    filter("all");
    search("");
  }
  const parsed = bankSchema.safeParse(f);
  const invalid = parsed.success
    ? []
    : parsed.error.issues.map(
        (issue) => issue.path.join(".") + " • " + (issue.code === "custom" ? issue.message : "invalid"),
      );
  const errors = [
    ...notes,
    ...invalid,
    ...(dirty ? validateForm(f) : [...(view?.errors ?? []), ...(view?.warnings ?? [])]),
  ];
  function message(text: string) {
    const [path, code] = text.split(" • ");
    return code ? path + " · " + t(code) : t(path);
  }
  async function run(action: string, extra: Record<string, unknown> = {}) {
    if ((action === "read" || action === "rollback") && dirty && !window.confirm(t("discard"))) return;
    if ((action === "publish" || action === "rollback") && !window.confirm(t("confirmPublish"))) return;
    wait(true);
    note([]);
    try {
      const pack = action === "dryRun" || action === "import" ? await packageData(files) : {};
      const data = await request({
        action,
        locale,
        ...(action !== "read" && action !== "export" ? { head } : {}),
        ...extra,
        ...pack,
      });
      if (action === "export") {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = extra.privateKey ? "Answer-Key-SERVER-ONLY.json" : "Questions.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      if (action === "dryRun") {
        check(true);
        note([
          "v" + data.version + " · " + data.count + " " + t("questions"),
          ...data.errors,
          ...data.warnings,
        ]);
        return;
      }
      show(data);
      choose(action === "read" ? Number(extra.revision ?? data.head) : data.head);
      set(data.form ?? empty(locale));
      mark(false);
      play(undefined);
      check(false);
      edit(data.form?.questions.find((x: Item) => x.id === id)?.id ?? data.form?.questions[0]?.id ?? "");
      note([
        data.unchanged
          ? "unchanged"
          : action === "save" || action === "import"
            ? "saved"
            : action === "read"
              ? "history"
              : "live",
      ]);
    } catch (e) {
      note(e instanceof Error ? e.message.split("\n") : ["requestFailed"]);
    } finally {
      wait(false);
    }
  }
  const visible = f.questions.filter(
    (x) =>
      (!category || category === x.category) &&
      (status === "all" || x.active === (status === "active")) &&
      [x.id, x.category, x.prompt, ...x.options.map((o) => o.text)]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const current = view?.history.find((h) => h.revision === revision);
  return (
    <fieldset dir={language === "fa" ? "rtl" : "ltr"} disabled={busy} className="grid min-w-0 gap-4 text-sm">
      <div className={row}>
        <details className="w-full rounded-xl border p-3" open={!head || undefined}>
          <summary className="cursor-pointer font-medium">{t("importTitle")}</summary>
          <p className="my-2">{t("files")}</p>
          <div className={row}>
            <input
              type="file"
              multiple
              accept=".zip,.json"
              className="max-w-full"
              onChange={(e) => {
                upload(Array.from(e.target.files ?? []));
                check(false);
                note([]);
              }}
            />
            <Button variant="outline" disabled={!files.length} onClick={() => run("dryRun")}>
              {t("dryRun")}
            </Button>
            <Button disabled={!checked || dirty || !view} onClick={() => run("import")}>
              {t("import")}
            </Button>
          </div>
        </details>
        <label>
          {t("history")}{" "}
          <select
            className={field + " max-w-72"}
            value={revision}
            onChange={(e) => run("read", { revision: Number(e.target.value) })}
          >
            {view?.history.map((h) => (
              <option key={h.revision} value={h.revision}>
                v{h.version} · #{h.revision} · {t(h.revision === view.live ? "live" : h.action)} ·{" "}
                {new Date(h.createdAt).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <Button variant="outline" onClick={() => run("read")}>
          {t("reload")}
        </Button>
        {current?.published && revision !== view?.live && (
          <Button variant="outline" onClick={() => run("rollback", { revision })}>
            {t("rollback")}
          </Button>
        )}
        {current && (
          <details className="w-full">
            <summary className="cursor-pointer">
              {current.actor} · {new Date(current.createdAt).toLocaleString()}
            </summary>
            <p className="break-all" dir="ltr">
              {current.changedIds.join(", ")}
            </p>
          </details>
        )}
      </div>
      <div className={row}>
        <strong>
          {dirty
            ? t("dirty")
            : current?.published
              ? t(revision === view?.live ? "live" : "history")
              : t("draft")}
        </strong>
        <Button
          disabled={!view || historical || !dirty || !!invalid.length}
          onClick={() => run("save", { form: f })}
        >
          {t("save")}
        </Button>
        <Button
          variant="outline"
          disabled={!selected(f).length || !!invalid.length}
          onClick={() =>
            play(
              preview
                ? undefined
                : { id: "preview", sequence: 0, cursor: 0, responses: [], questions: selected(f) },
            )
          }
        >
          {t(preview ? "close" : "preview")}
        </Button>
        <Button
          disabled={!head || historical || dirty || current?.published || !!view?.errors.length}
          onClick={() => run("publish")}
        >
          {t("publish")}
        </Button>
        {[false, true].map((privateKey) => (
          <Button
            key={String(privateKey)}
            variant="outline"
            disabled={!revision || dirty}
            onClick={() => run("export", { revision, privateKey })}
          >
            {t(privateKey ? "keys" : "export")}
          </Button>
        ))}
      </div>
      {!!errors.length && (
        <div role="status" className="max-h-44 overflow-auto rounded-xl border border-amber-500 p-3">
          {[...new Set(errors)].map((s) => (
            <p key={s}>{message(s)}</p>
          ))}
        </div>
      )}
      {preview && (
        <QuestionPlayer
          attempt={preview}
          language={language}
          busy={false}
          save={(cursor, r) =>
            play({
              ...preview,
              cursor,
              responses: r
                ? [...preview.responses.filter((a) => a.questionId !== r.questionId), r]
                : preview.responses,
            })
          }
        />
      )}
      <fieldset className="grid min-w-0 gap-4" disabled={!view}>
        <fieldset disabled={historical} className="min-w-0">
          <Rules {...{ f, t, courses, update }} />
        </fieldset>
        <div className={row}>
          <input
            type="search"
            className={field + " sm:max-w-60"}
            placeholder={t("search")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label={t("category")}
            className={field + " max-w-48"}
            value={category}
            onChange={(e) => group(e.target.value)}
          >
            <option value="">
              {t("category")} · {t("all")}
            </option>
            {[...new Set(f.questions.map((x) => x.category))].map((c) => (
              <option key={c} value={c}>
                {t(c)}
              </option>
            ))}
          </select>
          <select className={field + " max-w-36"} value={status} onChange={(e) => filter(e.target.value)}>
            {["all", "active", "archived"].map((k) => (
              <option key={k} value={k}>
                {t(k)}
              </option>
            ))}
          </select>
          <Button disabled={historical} onClick={() => add(blank(locale, category))}>
            {t("add")}
          </Button>
        </div>
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="max-h-72 overflow-y-auto rounded-xl border lg:max-h-[40rem]">
            {visible.map((x) => {
              const i = f.questions.indexOf(x);
              return (
                <div
                  key={x.id}
                  className={"flex items-center border-b p-2 " + (q === x ? "bg-indigo-500/10" : "")}
                >
                  <button className="min-w-0 flex-1 text-start" onClick={() => edit(x.id)}>
                    <span className="block truncate text-xs text-slate-500">
                      {i + 1} · {x.id} · {t(x.category)} ·{" "}
                      {x.active ? (x.selected ? "✓" : t("active")) : t("archived")}
                    </span>
                    <span className="line-clamp-2" dir="auto">
                      {x.prompt || t("prompt")}
                    </span>
                  </button>
                  {!historical && (
                    <Order
                      i={i}
                      length={f.questions.length}
                      t={t}
                      swap={(to) => update({ questions: move(f.questions, i, to) })}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {q && (
            <fieldset disabled={historical} className="grid min-w-0 gap-3 rounded-xl border p-4">
              <div className={row}>
                <Button
                  variant="outline"
                  onClick={() => add({ ...q, id: crypto.randomUUID(), active: true, selected: false })}
                >
                  {t("duplicateItem")}
                </Button>
                {q.active && (
                  <Button variant="outline" onClick={() => add(blank(locale, q.category), true)}>
                    {t("replace")}
                  </Button>
                )}
                <Button variant="outline" onClick={() => patch({ active: !q.active, selected: false })}>
                  {t(q.active ? "archive" : "reactivate")}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  {t("category")}
                  <input
                    className={field}
                    value={q.category}
                    onChange={(e) => patch({ category: e.target.value })}
                  />
                </label>
                <label>
                  {t("bankLanguage")}
                  <input className={field} readOnly value={q.locale} />
                </label>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={q.selected}
                  disabled={!q.active}
                  onChange={(e) => patch({ selected: e.target.checked })}
                />{" "}
                {t("selected")}
              </label>
              <label>
                {t("prompt")}
                <textarea
                  dir="auto"
                  className={field + " min-h-20"}
                  value={q.prompt}
                  onChange={(e) => patch({ prompt: e.target.value })}
                />
              </label>
              <p>{t("choices")}</p>
              {q.options.map((o, i) => (
                <div className="flex items-center gap-2" key={o.id}>
                  <input
                    type="radio"
                    name="correctOption"
                    aria-label={o.id}
                    checked={q.correctOptionId === o.id}
                    onChange={() => patch({ correctOptionId: o.id })}
                  />
                  <input
                    className={field}
                    aria-label={t("choices") + " " + (i + 1)}
                    dir="auto"
                    value={o.text}
                    onChange={(e) =>
                      patch({ options: q.options.map((x) => (x === o ? { ...x, text: e.target.value } : x)) })
                    }
                  />
                  <Order i={i} length={4} swap={(to) => patch({ options: move(q.options, i, to) })} t={t} />
                </div>
              ))}
              <label>
                {t("explanation")}
                <textarea
                  className={field}
                  dir="auto"
                  value={q.explanation}
                  onChange={(e) => patch({ explanation: e.target.value })}
                />
              </label>
              {invalid
                .filter((s) => s.startsWith("questions." + f.questions.indexOf(q) + "."))
                .map((s) => (
                  <p role="alert" className="text-red-600" key={s}>
                    {message(s)}
                  </p>
                ))}
            </fieldset>
          )}
        </div>
      </fieldset>
    </fieldset>
  );
}
