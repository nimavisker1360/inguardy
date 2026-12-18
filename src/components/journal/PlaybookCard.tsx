"use client";
import {LocalTime} from "@/components/LocalTime";

import Link from "next/link";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  MoreHorizontal,
  Archive,
  ArchiveRestore,
  Copy,
  Trash2,
  Pencil,
  ChartNoAxesCombined,
  FlaskConical,
  ListChecks,
  Eye,
} from "lucide-react";
import { Tip, StatusBadge, usePlaybookText } from "./PlaybookShared";
import { displayValue, initialForm } from "@/lib/playbooks/editor";
import type { PlaybookStrategyDto } from "@/types/playbooks";

export function PlaybookCard({
  playbook: book,
  busy,
  change,
}: {
  playbook: PlaybookStrategyDto;
  busy: boolean;
  change: (book: PlaybookStrategyDto, action: "ARCHIVE" | "RESTORE" | "DUPLICATE" | "DELETE") => void;
}) {
  const { t, p, language } = usePlaybookText();

  const a = book.analytics;
  const url = "/journal/playbooks/" + book.id;
  const form = initialForm(book);
  const metrics = [
    [t("journal.analytics.totalTrades"), book.tradeCount],
    [t("journal.analytics.winRate"), a?.measuredCount ? a.winRate.toFixed(1) + "%" : "N/A"],
    [
      t("journal.analytics.netPnl"),
      a?.measuredCount && a.currency
        ? a.netPnl.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " " + a.currency
        : "N/A",
    ],
    [p("compliance"), a?.compliance == null ? "N/A" : a.compliance.toFixed(1) + "%"],
  ];
  return (
    <article className="panel flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2>
              <Link href={url} className="hover:underline">
                <bdi>{book.name}</bdi>
              </Link>
            </h2>
            <StatusBadge book={book} />
          </div>
          <p className="muted mt-1 line-clamp-2">
            <bdi>{displayValue("marketType", form.marketType, p)}</bdi> ·{" "}
            <bdi>{book.symbols || p("allSymbols")}</bdi> · <bdi>{book.timeframes || p("allTimeframes")}</bdi>
          </p>
        </div>
        <Menu.Root dir={language === "fa" ? "rtl" : "ltr"}>
          <Menu.Trigger className="icon-btn" aria-label={p("actions")} disabled={busy}>
            <MoreHorizontal />
          </Menu.Trigger>
          <Menu.Portal>
            <div className="pb-ui">
              <Menu.Content
                align="end"
                sideOffset={4}
                collisionPadding={10}
                className="panel z-[100] w-56 shadow-lg"
                style={{ padding: 6 }}
              >
                {!book.archivedAt && (
                  <Menu.Item asChild>
                    <Link className="menu-item" href={url + "/edit"}>
                      <Pencil />
                      {p("edit")}
                    </Link>
                  </Menu.Item>
                )}
                <Menu.Item className="menu-item" onSelect={() => change(book, "DUPLICATE")}>
                  <Copy />
                  {p("duplicate")}
                </Menu.Item>
                <Menu.Item asChild>
                  <Link className="menu-item" href={url + "#performance"}>
                    <ChartNoAxesCombined />
                    {p("performance")}
                  </Link>
                </Menu.Item>
                {!book.archivedAt && (
                  <Menu.Item asChild>
                    <Link className="menu-item" href={"/journal/playbooks/ai?book=" + book.id}>
                      <Pencil />
                      Edit with AI
                    </Link>
                  </Menu.Item>
                )}
                <Menu.Item
                  className="menu-item"
                  onSelect={() => change(book, book.archivedAt ? "RESTORE" : "ARCHIVE")}
                >
                  {book.archivedAt ? <ArchiveRestore /> : <Archive />}
                  {p(book.archivedAt ? "restore" : "archive")}
                </Menu.Item>
                {book.archivedAt && !book.tradeCount && (
                  <Menu.Item className="menu-item negative" onSelect={() => change(book, "DELETE")}>
                    <Trash2 />
                    {p("delete")}
                  </Menu.Item>
                )}
              </Menu.Content>
            </div>
          </Menu.Portal>
        </Menu.Root>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="badge">{displayValue("direction", form.direction, p)}</span>
        <span>
          {p("maxRiskShort")} <bdi>{displayValue("riskPerTrade", form.riskPerTrade, p)}</bdi>
        </span>{" "}
        ·{" "}
        <span>
          {p("minimumRr")} <bdi>{displayValue("minRiskReward", form.minRiskReward, p)}</bdi>
        </span>{" "}
        ·{" "}
        <span>
          {book.linkedChecklistCount === 1
            ? p("singleChecklist")
            : p("checklistsCount").replace("{count}", String(book.linkedChecklistCount))}
        </span>
      </div>
      <dl className="inset mt-auto grid grid-cols-2 gap-3 sm:grid-cols-4">
        {metrics.map(([label, value], i) => (
          <div key={label}>
            <dt>
              {label} {i === 2 && <Tip text={p("performanceHelp")} />}
            </dt>
            <dd className={i === 2 && a?.currency && a.netPnl > 0 ? "positive" : ""}>
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <small>
          {p("lastUsed")} ·{" "}
          {a?.lastUsed ? <LocalTime value={a.lastUsed} part="date"/> : "N/A"}
        </small>
        <div className="flex flex-wrap gap-2">
          {book.isActive && (
            <Link className="btn" href={"/dashboard/backtest/ai?playbookId=" + encodeURIComponent(book.id)}>
              <FlaskConical />
              Run Backtest
            </Link>
          )}
          <Link className="btn" href={url}>
            <Eye />
            {p("view")}
          </Link>
          {book.isActive ? (
            <Link className="btn primary" href={"/journal/checklists/run?playbook=" + encodeURIComponent(book.id)}>
              <ListChecks />
              {p("preTrade")}
            </Link>
          ) : (
            !book.archivedAt && (
              <Link className="btn primary" href={url + "/edit"}>
                <Pencil />
                {p("edit")}
              </Link>
            )
          )}
        </div>
      </div>
    </article>
  );
}
