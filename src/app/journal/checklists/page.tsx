"use client";
import {LocalTime} from "@/components/LocalTime";
import Link from "next/link";
import { templateOrigin } from "@/lib/checklists/choices";
import { useRef, useCallback, useState, useEffect } from "react";
import {
  ListChecks,
  Play,
  Plus,
  ShieldAlert,
  Copy,
  Eye,
  ArrowRight,
  Percent,
  ClipboardCheck,
  Archive,
  RotateCcw,
  ChartNoAxesColumn,
} from "lucide-react";
import { toast } from "sonner";
import { ChecklistBuilder, type Editor } from "@/components/journal/ChecklistBuilder";
import { useChecks, request } from "@/components/journal/ChecklistShared";
import { type Summary, type Template, percentage, type statistics } from "@/lib/checklists/run";

type Dashboard = {
  history: Summary[];
  drafts: Summary[];
  stats: ReturnType<typeof statistics>;
  more: boolean;
};
export default function Checklists() {
  const { c } = useChecks();
  const [tab, select] = useState("pre"),
    [editor, edit] = useState<Editor | null>(null);
  const [data, set] = useState<Dashboard>(),
    [templates, list] = useState<Template[]>([]);
  const [error, fail] = useState(false),
    [page, go] = useState(0);
  const sequence = useRef(0);
  const [deleting, remove] = useState("");
  const load = useCallback(async () => {
    const current = ++sequence.current;
    fail(false);
    set(undefined);
    try {
      const [d, t] = await Promise.all([
        request<Dashboard>("/runs?page=" + page + "&tab=" + tab),
        request<{ checklists: Template[] }>("?includeInactive=true"),
      ]);
      if (current !== sequence.current) return;
      set(d);
      list(t.checklists);
    } catch {
      if (current === sequence.current) fail(true);
    }
  }, [page, tab]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    if (t && ["templates", "drafts", "history"].includes(t)) select(t);
  }, []);
  function changeTab(key: string) {
    go(0);
    select(key);
    window.history.replaceState(null, "", "?tab=" + key);
  }
  const stats = data?.stats;
  const cards = [
    { label: "stats", value: stats?.completed, icon: ClipboardCheck },
    { label: "average", value: percentage(stats?.average ?? null), icon: Percent },
    { label: "criticalCount", value: stats?.critical, icon: ShieldAlert },
    {
      label: "frequent",
      value: stats?.frequent ? stats.frequent.title + " × " + stats.frequent.count : "—",
      icon: ChartNoAxesColumn,
    },
  ];
  const start = (
    <Link href="/journal/checklists/run" className="btn primary">
      <Play />
      {c("start")}
    </Link>
  );
  async function discard(r: Summary) {
    if (deleting || !window.confirm(c("confirmDeleteDraft"))) return;
    remove(r.id);
    try {
      await request("/runs", { id: r.id, revision: r.revision }, "DELETE");
      if (tab === "drafts" && page && data?.history.length === 1) go(page - 1);
      else await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      remove("");
    }
  }
  function rows(checks: Summary[]) {
    return (
      <div className="space-y-3">
        {checks.map((r) => (
          <article key={r.id} className="panel row">
            <Link
              className="row min-w-0 flex-1 basis-72 hover:brightness-95"
              href={"/journal/checklists/run?id=" + r.id}
            >
              <div className="min-w-0 flex-1 basis-52 space-y-1">
                <h3>
                  {r.symbol} · {r.direction} · {r.timeframe}
                </h3>
                <p className="muted">{r.templateName}</p>
                <small>
                  {<LocalTime value={r.updatedAt}/>} · {r.session}
                </small>
              </div>
              <div className="space-y-2">
                <div className="toolbar">
                  <span className="badge">
                    {c(r.outcome)} {r.reviewType && " · " + c(r.reviewType)}
                  </span>
                  <span
                    className={
                      "badge " + (r.criticalFailures ? "failed" : r.failures.length ? "negative" : "")
                    }
                  >
                    {c(r.status)}
                  </span>
                </div>
                <small>
                  {c("completion")} {percentage(r.completion)} · {c("compliance")} {percentage(r.compliance)}
                </small>
              </div>
              <span className="btn">
                {c(r.outcome === "DRAFT" ? "resume" : "reviewCheck")}
                <ArrowRight />
              </span>
            </Link>
            {r.outcome === "DRAFT" && (
              <button disabled={!!deleting} className="btn negative" onClick={() => discard(r)}>
                {c("deleteDraft")}
              </button>
            )}
          </article>
        ))}
      </div>
    );
  }
  function grid(group: Template[]) {
    return (
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {group.map((t) => (
          <article key={t.id} className="panel flex flex-col gap-3">
            <div className="row">
              <span className="stamp">
                <ListChecks size={20} />
              </span>
              <small>
                {templateOrigin(t)} · {t.items.length} {c("items")} · v{t.version}
              </small>
            </div>
            <div className="flex-1">
              <h2>{t.title}</h2>
              <p className="muted">{t.description || t.category}</p>
            </div>
            {t.isDefault && <small>{c("default")}</small>}
            <div className="toolbar divider">
              {t.isActive && (
                <Link className="btn primary" href={"/journal/checklists/run?template=" + t.id}>
                  {c("run")}
                </Link>
              )}
              <button className="btn" onClick={() => edit({ source: t })}>
                {c(t.userId ? "edit" : "use")}
              </button>
              <button
                className="icon-btn"
                aria-label={c("preview")}
                title={c("preview")}
                onClick={() => edit({ source: t, preview: true })}
              >
                <Eye />
              </button>
              <button
                className="icon-btn"
                aria-label={c("copy")}
                title={c("copy")}
                onClick={() => edit({ source: t, duplicate: true })}
              >
                <Copy />
              </button>
              {t.userId && (
                <button
                  className="icon-btn"
                  title={c(t.isActive ? "archive" : "restore")}
                  aria-label={c(t.isActive ? "archive" : "restore")}
                  onClick={async () => {
                    try {
                      await request(
                        "/" + t.id,
                        { isActive: !t.isActive, isDefault: false, version: t.version },
                        "PATCH",
                      );
                      await load();
                    } catch (e) {
                      toast.error((e as Error).message);
                    }
                  }}
                >
                  {t.isActive ? <Archive /> : <RotateCcw />}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    );
  }
  const mine = templates.filter((t) => t.userId && t.isActive),
    library = templates.filter((t) => t.libraryKey),
    shared = templates.filter((t) => !t.libraryKey && !t.userId && t.isActive),
    archived = templates.filter((t) => t.userId && !t.isActive);
  return (
    <div className="space-y-5">
      <header className="row">
        <h1>{c("title")}</h1>
        <div className="toolbar">
          {start}
          <button className="btn" onClick={() => edit({})}>
            <Plus />
            {c("create")}
          </button>
        </div>
      </header>
      {error ? (
        <div className="warning row">
          {c("error")}
          <button className="btn" onClick={load}>
            {c("retry")}
          </button>
        </div>
      ) : !data ? (
        <p>{c("loading")}</p>
      ) : (
        <>
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {cards.map(({ label, value, icon: Icon }) => (
                <div className="panel stat" key={label}>
                  <div className="row">
                    <span className="muted min-w-0 flex-1">{c(label)}</span>
                    <Icon size={18} className="muted" />
                  </div>
                  <strong
                    className={label === "criticalCount" && value ? "negative" : ""}
                    style={label === "frequent" && stats?.frequent ? { fontSize: 15 } : undefined}
                  >
                    {stats?.count ? value : "—"}
                  </strong>
                </div>
              ))}
            </div>
            <small>{c(stats?.count ? "statsHint" : "empty")}</small>
          </div>
          <nav className="tabs flex-wrap">
            {["pre", "templates", "drafts", "history"].map((t) => (
              <button key={t} aria-current={t === tab ? "page" : undefined} onClick={() => changeTab(t)}>
                {c(t)}
              </button>
            ))}
          </nav>
          {tab === "pre" ? (
            <>
              <div className="panel hero row">
                <div className="space-y-2">
                  <h2>{c("intro")}</h2>
                  <p className="muted">{c("standalone")}</p>
                </div>
                {start}
              </div>
              {!!data.drafts.length && (
                <>
                  <h2>{c("drafts")}</h2>
                  {rows(data.drafts)}
                </>
              )}
              <div className="row">
                <h2>{c("library")}</h2>
                <button className="btn" onClick={() => changeTab("templates")}>
                  {c("templates")}
                  <ArrowRight />
                </button>
              </div>
              {grid(library.filter((t) => ["general", "psychology", "risk"].includes(t.libraryKey || "")))}
            </>
          ) : tab === "templates" ? (
            <>
              <h2>{c("personal")}</h2>
              {mine.length ? grid(mine) : <p className="inset muted">{c("noPersonal")}</p>}
              <h2>{c("library")}</h2>
              {grid(library)}
              {!!shared.length && (
                <>
                  <h2>{c("shared")}</h2>
                  {grid(shared)}
                </>
              )}
              {!!archived.length && (
                <>
                  <h2>{c("archived")}</h2>
                  {grid(archived)}
                </>
              )}
            </>
          ) : (
            <>
              {data.history.length ? (
                rows(data.history)
              ) : (
                <div className="panel space-y-4 text-center">
                  <p className="muted">{c(tab === "drafts" ? "emptyDrafts" : "emptyHistory")}</p>
                  {start}
                </div>
              )}
              {(page > 0 || data.more) && (
                <div className="row">
                  <button className="btn" disabled={!page} onClick={() => go(page - 1)}>
                    {c("previous")}
                  </button>
                  {page + 1}
                  <button className="btn" disabled={!data.more} onClick={() => go(page + 1)}>
                    {c("next")}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {editor && (
        <ChecklistBuilder
          editor={editor}
          close={() => edit(null)}
          saved={() => {
            edit(null);
            changeTab("templates");
            void load();
          }}
        />
      )}
    </div>
  );
}
