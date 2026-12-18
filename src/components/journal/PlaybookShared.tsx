"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { CircleHelp, X, ListChecks, Timer, Flag, Eye } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useLanguage } from "@/lib/language-context";
import { labelKey, summaryFields, displayValue, overview, type FormState } from "@/lib/playbooks/editor";
import { RuleGroups } from "./RuleGroups";
import { templateOrigin } from "@/lib/checklists/choices";
import type { PlaybookStrategyDto, PlaybookChecklistDto } from "@/types/playbooks";

export function usePlaybookText() {
  const { t, language } = useLanguage();
  return { t, language, p: (key: string) => t("journal.playbooks." + key) };
}
export function status(book: PlaybookStrategyDto) {
  return book.archivedAt ? "archived" : book.isDraft ? "draft" : book.isActive ? "active" : "inactive";
}
export function StatusBadge({ book }: { book: PlaybookStrategyDto }) {
  const { t, p } = usePlaybookText();
  return (
    <span className={"badge " + (book.isActive ? "positive" : "muted")}>
      {book.archivedAt || book.isDraft ? p(status(book)) : t("journal.common." + status(book))}
    </span>
  );
}
export function Tip({ text }: { text: string }) {
  const id = useId();
  return (
    <span className="tip" tabIndex={0} aria-label={text} aria-describedby={id}>
      <CircleHelp size={14} />
      <span id={id} role="tooltip">
        {text}
      </span>
    </span>
  );
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const { p, language } = usePlaybookText();
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[109] bg-slate-950/60 backdrop-blur-sm" />
        <div className="pb-ui" dir={language === "fa" ? "rtl" : "ltr"}>
          <Dialog.Content className="dialog panel space-y-4" aria-describedby={undefined}>
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Close className="icon-btn" aria-label={p("close")}>
                <X />
              </Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function PlaybookPreview({
  form,
  checks = [],
  editLinks,
}: {
  editLinks?: () => void;
  form: FormState;
  checks?: PlaybookChecklistDto[];
}) {
  const { p, t, language } = usePlaybookText();
  const c = (k: string) => t("journal.checks." + k);
  const [preview, show] = useState<PlaybookChecklistDto>();
  const selected = form.checklistTemplateIds.flatMap((id) => checks.filter((row) => row.id === id));

  return (
    <div className="space-y-4">
      <div>
        <h2 dir="auto">{form.name}</h2>
        <p dir="auto" className="muted whitespace-pre-line">
          {form.description}
        </p>
      </div>
      <dl className="inset grid grid-cols-2 gap-3 sm:grid-cols-3">
        {summaryFields
          .filter((k) => form[k])
          .map((k) => (
            <div key={k}>
              <dt>{p(labelKey(k))}</dt>
              <dd className="whitespace-pre-line">
                <bdi>{displayValue(k, form[k], p)}</bdi>
              </dd>
            </div>
          ))}
        <div>
          <dt>{p("linkedChecklists")}</dt>
          <dd>{form.checklistTemplateIds.length}</dd>
        </div>
      </dl>
      {(editLinks || selected.length > 0) && (
        <section className="space-y-2">
          <div className="flex items-center flex-wrap justify-between gap-2">
            <h3>{p("linkedChecklists")}</h3>
            {editLinks && (
              <button type="button" className="btn" onClick={editLinks}>
                {c("editLinks")}
              </button>
            )}
          </div>
          {selected.map((row) => {
            const opt = form.linkOptions[row.id] ?? row;
            const stage = opt.stage ?? "BEFORE";
            const Icon = { BEFORE: ListChecks, DURING: Timer, AFTER: Flag }[stage];
            return (
              <article key={row.id} className="inset space-y-2 break-words">
                <div className="flex items-center flex-wrap gap-2">
                  <strong dir="auto">{row.title}</strong>
                  <small>
                    {language === "fa" ? c(row.userId ? "mineSource" : "systemSource") : templateOrigin(row)}
                  </small>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge">
                    <Icon size={14} />
                    {c(stage)}
                  </span>
                  <span className="badge">{c(opt.isDefault ? "defaultLink" : "secondaryLink")}</span>
                  <span>
                    {row.itemCount} {c("conditionsCount")} ·{" "}
                    {row.items?.filter((i) => i.isRequired || i.isCritical).length ?? "—"} {p("required")} ·{" "}
                    {row.items?.filter((i) => i.isCritical).length ?? "—"} {c("criticalCount")}
                  </span>
                  <button className="btn ms-auto" type="button" onClick={() => show(row)}>
                    <Eye />
                    {c("preview")}
                  </button>
                </div>
              </article>
            );
          })}
          {preview && (
            <Modal title={preview.title} close={() => show(undefined)}>
              <p dir="auto">{preview.description}</p>
              {preview.items?.map((r, i) => (
                <div className="inset" key={i}>
                  {i + 1}. <bdi>{r.title}</bdi> ·{" "}
                  {r.isCritical ? c("criticalCount") : p(r.isRequired ? "required" : "optional")}
                  <small dir="auto" className="block">
                    {r.description}
                  </small>
                </div>
              ))}
            </Modal>
          )}
        </section>
      )}
      <RuleGroups
        rows={[
          ...overview(form).map(({ section, rules }) => ({
            section,
            count: rules.length,
            content: (
              <ol key={section} className="list-decimal space-y-1 ps-5">
                {rules.map((r, i) => (
                  <li key={i}>
                    <bdi>{r.title}</bdi> <small>{p(r.isRequired ? "required" : "optional")}</small>
                    {r.description && (
                      <p className="muted" dir="auto">
                        {r.description}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            ),
          })),
          ...form.checklistItems.map((c, i) => ({
            section: "CONFIRMATION" as const,
            content: (
              <div key={i}>
                <bdi>{c.title}</bdi> <small>{p(c.isRequired ? "required" : "optional")}</small>
                {c.description && <p dir="auto">{c.description}</p>}
              </div>
            ),
          })),
        ]}
      />
    </div>
  );
}
