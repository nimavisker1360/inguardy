"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, GripVertical, Pencil, Plus, Trash2, X, Eye, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { categories, sections, type Item, type Template, type Rule } from "@/lib/checklists/run";
import { Importance, Questions, level, useChecks, request, useUnsavedChanges } from "./ChecklistShared";
import { Tip } from "./PlaybookShared";

type Row = Item & { key: number; open: boolean };
export type Editor = { source?: Template; duplicate?: boolean; preview?: boolean };
export function ChecklistBuilder({
  editor,
  close,
  saved,
}: {
  editor: Editor;
  close: () => void;
  saved: (template: Template) => void;
}) {
  const { c, language } = useChecks();
  const [trigger] = useState(() => document.activeElement as HTMLElement | null);
  const { source, duplicate } = editor;
  const editing = !!source?.userId && !duplicate;
  const serial = useRef(0);
  function row(title = "", open = false): Row {
    return {
      key: ++serial.current,
      title,
      section: "Custom",
      isRequired: true,
      isCritical: false,
      allowNA: true,
      expectedAnswer: "YES",
      open,
    };
  }
  const [title, setTitle] = useState((source?.title || "") + (duplicate ? " · Copy" : ""));
  const [category, setCategory] = useState(source?.category || "Custom");
  const [description, setDescription] = useState(source?.description || "");
  const [isDefault, setDefault] = useState(editing && !!source?.isDefault);
  const [items, setItems] = useState<Row[]>(() =>
    source ? source.items.map((r) => ({ ...row(), ...r, section: r.section || "Custom" })) : [row("", true)],
  );
  const [deleted, trash] = useState<{ i: number; item: Row }[]>([]);
  const [dirty, mark] = useState(false),
    [busy, setBusy] = useState(false),
    [preview, show] = useState(!!editor.preview);
  const [bulk, setBulk] = useState(""),
    [bulkOpen, toggleBulk] = useState(false);
  const [sample, setSample] = useState<Rule[]>([]);
  const dragged = useRef<number | null>(null);
  const main = useRef<HTMLElement>(null);
  useUnsavedChanges(dirty && !busy);
  function cancel() {
    if (!busy && (!dirty || confirm(c("discard")))) close();
  }
  function update(rows: Row[]) {
    setItems(rows);
    mark(true);
    setSample([]);
  }
  function change(i: number, value: Partial<Row>) {
    update(items.map((r, n) => (n === i ? { ...r, ...value } : r)));
  }
  function move(i: number, j: number) {
    if (j < 0 || j >= items.length || j === i) return;
    const list = [...items];
    list.splice(j, 0, ...list.splice(i, 1));
    update(list);
  }
  function add(lines: string[]) {
    const next = lines.map((s) => row(s, !s));
    update([...items.filter((r) => r.title.trim() || r.description || r.helpText || r.id), ...next]);
    requestAnimationFrame(() => {
      const root = main.current;
      if (root) {
        root.scrollTop = root.scrollHeight;
        root.querySelector<HTMLInputElement>('[data-title="' + next[0]?.key + '"]')?.focus();
      }
    });
  }
  function undo() {
    const last = deleted.at(-1);
    if (!last) return;
    const list = [...items];
    list.splice(last.i, 0, last.item);
    update(list);
    trash(deleted.slice(0, -1));
  }
  const demo = sample.length
    ? sample
    : items.map<Rule>((item) => ({ ...item, note: "", answer: null, sources: [] }));
  async function save() {
    if (busy) return;
    if (!title.trim() || !items.length || items.some((r) => !r.title.trim()) || bulk.trim()) {
      toast.error(bulk.trim() ? c("bulk") : c("invalid"));
      return;
    }
    setBusy(true);
    try {
      const result = await request<{ checklist: Template }>(
        editing ? "/" + source?.id : "",
        {
          title,
          description,
          category,
          isDefault,
          version: source?.version,
          isActive: true,
          items: items.map((item, sortOrder) => ({ ...item, id: editing ? item.id : undefined, sortOrder })),
        },
        editing ? "PATCH" : "POST",
      );
      toast.success(c("SAVED"));
      saved(result.checklist);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) cancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[109] bg-slate-950/65 backdrop-blur-sm" />
        <div className="pb-ui check-ui" dir={language === "fa" ? "rtl" : "ltr"}>
          <Dialog.Content
            aria-describedby={undefined}
            className="dialog panel sheet"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              trigger?.focus();
            }}
          >
            <header className="row">
              <Dialog.Title className="min-w-0 flex-1">
                {c(preview ? "preview" : editing ? "edit" : duplicate ? "copy" : "create")}
              </Dialog.Title>
              <button
                className="btn"
                onClick={() => {
                  show(!preview);
                  if (main.current) main.current.scrollTop = 0;
                }}
              >
                {preview ? <Pencil /> : <Eye />}
                {c(preview ? "edit" : "preview")}
              </button>
              <button className="icon-btn" aria-label={c("close")} onClick={cancel}>
                <X />
              </button>
            </header>
            <main className="space-y-4" ref={main}>
              {source && !editing && <p className="inset muted">{c("personalHint")}</p>}
              {preview ? (
                <>
                  <h2>{title}</h2>
                  <p className="muted">{description}</p>
                  <Questions
                    rules={demo}
                    onChange={(i, v) => setSample(demo.map((r, n) => (i === n ? { ...r, ...v } : r)))}
                  />
                </>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2" onChange={() => mark(true)}>
                    <label className="field">
                      {c("name")}
                      <input dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />
                    </label>
                    <label className="field">
                      {c("category")}
                      <select value={category} onChange={(e) => setCategory(e.target.value)}>
                        {categories.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field sm:col-span-2">
                      {c("description")}
                      <input
                        dir="auto"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                      />
                    </label>
                    <label className="toolbar sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={isDefault}
                        onChange={(e) => setDefault(e.target.checked)}
                      />
                      {c("default")}
                    </label>
                  </div>
                  <div className="row divider">
                    <h3>
                      {c("items")} · {items.length}
                    </h3>
                    <div className="toolbar">
                      <button
                        className="chip"
                        onClick={() => setItems(items.map((r) => ({ ...r, open: true })))}
                      >
                        {c("expand")}
                      </button>
                      <button
                        className="chip"
                        onClick={() => setItems(items.map((r) => ({ ...r, open: false })))}
                      >
                        {c("collapse")}
                      </button>
                      <button className="btn" aria-expanded={bulkOpen} onClick={() => toggleBulk(!bulkOpen)}>
                        {c("bulk")}
                      </button>
                    </div>
                  </div>
                  {bulkOpen && (
                    <div className="space-y-2">
                      <label className="field">
                        {c("paste")}
                        <textarea
                          dir="auto"
                          value={bulk}
                          onChange={(e) => {
                            mark(true);
                            setBulk(e.target.value);
                          }}
                        />
                      </label>
                      <button
                        className="btn"
                        disabled={!bulk.trim()}
                        onClick={() => {
                          add(
                            bulk
                              .split(/\r?\n/)
                              .map((v) => v.trim())
                              .filter(Boolean),
                          );
                          setBulk("");
                          toggleBulk(false);
                        }}
                      >
                        <Plus />
                        {c("add")}
                      </button>
                    </div>
                  )}
                  <div className="space-y-2">
                    {items.map((r, i) => {
                      const patch = (value: Partial<Row>) => change(i, value);
                      const toggle = () =>
                        setItems(items.map((item) => (item === r ? { ...r, open: !r.open } : item)));
                      return (
                        <div
                          key={r.key}
                          className="editor-row"
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragged.current !== null) move(dragged.current, i);
                            dragged.current = null;
                          }}
                        >
                          <div className="toolbar">
                            <span
                              draggable
                              onDragStart={(e) => {
                                dragged.current = i;
                                e.dataTransfer.setData("text/plain", String(i));
                              }}
                              onDragEnd={() => {
                                dragged.current = null;
                              }}
                              className="cursor-grab muted p-1"
                              title={c("drag")}
                            >
                              <GripVertical size={18} />
                            </span>
                            <button
                              onClick={toggle}
                              aria-expanded={r.open}
                              className="min-w-0 flex-1 basis-36 text-start font-semibold"
                            >
                              {r.title || c("item")}
                              <small className="block font-normal">{c(r.section || "Custom")}</small>
                            </button>
                            <Importance item={r} />
                            <div className="toolbar ms-auto">
                              {[
                                [ArrowUp, "up", () => move(i, i - 1), i === 0],
                                [ArrowDown, "down", () => move(i, i + 1), i === items.length - 1],
                                [Pencil, "edit", toggle, false],
                                [
                                  Copy,
                                  "duplicate",
                                  () => {
                                    const list = [...items];
                                    list.splice(i + 1, 0, {
                                      ...r,
                                      key: ++serial.current,
                                      id: undefined,
                                      open: true,
                                    });
                                    update(list);
                                  },
                                  false,
                                ],
                                [
                                  Trash2,
                                  "delete",
                                  () => {
                                    trash([...deleted, { item: r, i }]);
                                    update(items.filter((x) => x !== r));
                                  },
                                  false,
                                ],
                              ].map(([Icon, key, fn, disabled]) => {
                                const Glyph = Icon as typeof Pencil;
                                return (
                                  <button
                                    key={String(key)}
                                    title={c(String(key))}
                                    aria-label={c(String(key))}
                                    className="icon-btn"
                                    disabled={!!disabled}
                                    onClick={fn as () => void}
                                  >
                                    <Glyph />
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          {r.open && (
                            <div className="inset mt-2 grid gap-3 sm:grid-cols-2">
                              <label className="field sm:col-span-2">
                                {c("item")}
                                <input
                                  dir="auto"
                                  data-title={r.key}
                                  value={r.title}
                                  onChange={(e) => patch({ title: e.target.value })}
                                  onPaste={(e) => {
                                    const lines = e.clipboardData
                                      .getData("text")
                                      .split(/\r?\n/)
                                      .map((s) => s.trim())
                                      .filter(Boolean);
                                    if (lines.length < 2) return;
                                    e.preventDefault();
                                    const list = [...items];
                                    list.splice(
                                      i,
                                      1,
                                      { ...r, title: lines[0] },
                                      ...lines.slice(1).map((s) => row(s)),
                                    );
                                    update(list);
                                  }}
                                />
                              </label>
                              <label className="field">
                                {c("description")}
                                <textarea
                                  dir="auto"
                                  value={r.description || ""}
                                  onChange={(e) => patch({ description: e.target.value })}
                                />
                              </label>
                              <label className="field">
                                {c("help")}
                                <textarea
                                  dir="auto"
                                  value={r.helpText || ""}
                                  onChange={(e) => patch({ helpText: e.target.value })}
                                />
                              </label>
                              <label className="field">
                                {c("section")}
                                <select
                                  value={r.section || "Custom"}
                                  onChange={(e) => patch({ section: e.target.value })}
                                >
                                  {sections.map((v) => (
                                    <option value={v} key={v}>
                                      {c(v)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <div className="space-y-1">
                                <label className="field">
                                  {c("importance")}
                                  <select
                                    value={level(r)}
                                    onChange={(e) =>
                                      patch({
                                        isRequired: e.target.value !== "optional",
                                        isCritical: e.target.value === "critical",
                                        allowNA: e.target.value === "critical" ? false : r.allowNA,
                                      })
                                    }
                                  >
                                    {["optional", "required", "critical"].map((v) => (
                                      <option value={v} key={v}>
                                        {c(v)}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <small>
                                  {c(level(r) + "Hint")} <Tip text={c(level(r) + "Hint")} />
                                </small>
                              </div>
                              <label className="field">
                                {c("expected")}
                                <select
                                  value={r.expectedAnswer}
                                  onChange={(e) => patch({ expectedAnswer: e.target.value })}
                                >
                                  {["YES", "NO"].map((v) => (
                                    <option value={v} key={v}>
                                      {c(v)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="toolbar">
                                <input
                                  type="checkbox"
                                  checked={r.allowNA}
                                  onChange={(e) => patch({ allowNA: e.target.checked })}
                                />
                                {c("allow")}
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <button className="btn" onClick={() => add([""])}>
                    <Plus />
                    {c("add")}
                  </button>
                </>
              )}
            </main>
            <footer className="row">
              <div>
                {!!deleted.length && (
                  <button className="chip" onClick={undo}>
                    <Undo2 size={15} />
                    {c("undo")}
                  </button>
                )}
              </div>
              <div className="toolbar">
                <button className="btn" onClick={cancel}>
                  {c("cancel")}
                </button>
                <button className="btn primary" disabled={busy} onClick={save}>
                  {c("save")}
                </button>
              </div>
            </footer>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
