"use client";
import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import {
  BookOpenCheck,
  Layers,
  Activity,
  Percent,
  Plus,
  LayoutTemplate,
  Sparkles,
  PenLine,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { PlaybookCard } from "@/components/journal/PlaybookCard";
import { usePlaybookText, Tip, status } from "@/components/journal/PlaybookShared";
import { initialForm, payload } from "@/lib/playbooks/editor";
import type { PlaybookStrategyDto } from "@/types/playbooks";

export default function PlaybooksPage() {
  const { p, t } = usePlaybookText();
  const [books, setBooks] = useState<PlaybookStrategyDto[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/journal/playbooks", { cache: "no-store", signal });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (!signal?.aborted) {
        setBooks(result.playbooks);
        setState("ready");
      }
    } catch {
      if (!signal?.aborted) setState("error");
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function change(book: PlaybookStrategyDto, action: "ARCHIVE" | "RESTORE" | "DUPLICATE" | "DELETE") {
    if (busy) return;
    if (action === "ARCHIVE" && !confirm(p("confirmArchive"))) return;
    if (action === "DELETE" && !confirm(p("confirmDelete").replace("{name}", book.name))) return;
    const duplicate = action === "DUPLICATE";
    setBusy(true);
    try {
      const response = await fetch("/api/journal/playbooks" + (duplicate ? "" : "/" + book.id), {
        method: duplicate ? "POST" : action === "DELETE" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body:
          action === "DELETE"
            ? undefined
            : JSON.stringify(
                duplicate
                  ? {
                      ...payload(initialForm(book), book.isDraft),
                      name: book.name + " · " + p("copy"),
                      isActive: false,
                    }
                  : { action, updatedAt: book.updatedAt },
              ),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.errors?.[0] || data.message || p("updateFailed"));
      toast.success(duplicate ? p("created") : p("updated"));
      setFilter("");
      setQuery("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : p("updateFailed"));
    } finally {
      setBusy(false);
    }
  }
  const matches = books.filter(
    (book) =>
      (filter ? status(book) === filter : !book.archivedAt) &&
      [book.name, book.description, book.symbols, book.tags, book.marketType].some((v) =>
        v?.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const reviews = books.reduce((n, b) => n + (b.analytics?.reviewedCount || 0), 0);
  const sum = books.reduce((n, b) => n + (b.analytics?.compliance ?? 0) * (b.analytics?.reviewedCount || 0), 0);
  const metrics = [
    { key: "total", value: books.length, Icon: Layers },
    { key: "activeCount", value: books.filter((b) => b.isActive).length, Icon: BookOpenCheck },
    { key: "withPlan", value: books.reduce((n, b) => n + b.tradeCount, 0), Icon: Activity },
    { key: "averageCompliance", value: reviews ? (sum / reviews).toFixed(1) + "%" : "N/A", Icon: Percent },
  ];
  return (
    <div className="space-y-5" aria-busy={busy || state === "loading"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>{p("title")}</h1>
          {books.length > 0 && <p className="muted mt-1">{p("subtitle")}</p>}
        </div>
        {books.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Link href="/journal/playbooks/ai" className="btn">
              <Sparkles />
              Create with AI
            </Link>
            <Link href="/journal/playbooks/new" className="btn primary">
              <Plus />
              {p("create")}
            </Link>
          </div>
        )}
      </div>
      {state === "loading" ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="status">
          {metrics.map((m) => (
            <div key={m.key} className="panel h-28 animate-pulse" />
          ))}
        </div>
      ) : state === "error" ? (
        <div className="panel space-y-3" role="alert">
          <h2>{p("couldNotLoad")}</h2>
          <button
            className="btn"
            onClick={() => {
              setState("loading");
              void load();
            }}
          >
            {t("journal.common.retry")}
          </button>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {metrics.map(({ key, value, Icon }) => (
              <div className="panel flex flex-col justify-between gap-3" key={key}>
                <dt className="flex items-start justify-between gap-1 font-medium">
                  <span>
                    {p(key)} {key === "averageCompliance" && <Tip text={p("complianceHelp")} />}
                  </span>
                  <Icon className="shrink-0 text-[var(--accent)]" size={18} />
                </dt>
                <dd className="text-2xl">
                  <bdi>{value}</bdi>
                </dd>
              </div>
            ))}
          </dl>
          {!books.length ? (
            <section className="panel text-center">
              <div className="mx-auto max-w-3xl py-6 sm:py-10">
                <div className="stamp">
                  <BookOpenCheck size={30} />
                </div>
                <h2 className="mt-4">{p("emptyTitle")}</h2>
                <p className="muted mx-auto mt-2 max-w-md">{p("intro")}</p>
                <div className="mt-6 grid gap-3 sm:grid-cols-3">
                  <Link className="btn" href="/journal/playbooks/ai">
                    <Sparkles />
                    Create with AI
                  </Link>
                  <Link className="btn primary" href="/journal/playbooks/new?templates=1">
                    <LayoutTemplate />
                    {p("template")}
                  </Link>
                  <Link className="btn" href="/journal/playbooks/new">
                    <PenLine />
                    {p("scratch")}
                  </Link>
                </div>
              </div>
            </section>
          ) : (
            <>
              <div className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_190px_auto]">
                <input
                  type="search"
                  className="col-span-2 sm:col-span-1"
                  aria-label={t("journal.common.search")}
                  placeholder={p("searchPlaceholder")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <select
                  aria-label={t("dashboard.table.status")}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">{p("allCurrent")}</option>
                  {["active", "inactive", "draft", "archived"].map((k) => (
                    <option key={k} value={k}>
                      {k === "active" || k === "inactive" ? t("journal.common." + k) : p(k)}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  onClick={() => {
                    setQuery("");
                    setFilter("");
                  }}
                >
                  <RotateCcw />
                  {t("dashboard.actions.reset")}
                </button>
              </div>
              {matches.length ? (
                <div className="grid gap-4 xl:grid-cols-2">
                  {matches.map((book) => (
                    <PlaybookCard key={book.id} playbook={book} busy={busy} change={change} />
                  ))}
                </div>
              ) : (
                <div className="panel text-center">{p("noMatches")}</div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
