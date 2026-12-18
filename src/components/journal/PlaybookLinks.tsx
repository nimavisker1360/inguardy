"use client";
import { templateOrigin, templateChoices } from "@/lib/checklists/choices";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, Plus, Unlink } from "lucide-react";
import { useChecks } from "./ChecklistShared";
import { ChecklistBuilder } from "./ChecklistBuilder";
import { Modal } from "./PlaybookShared";
import type { PlaybookChecklistDto, LinkOptions } from "@/types/playbooks";
import type { FormState } from "@/lib/playbooks/editor";
import "@/app/journal/checklists/checklists.css";

export function PlaybookLinks({
  checks,
  form,
  created,
  patch,
}: {
  checks: PlaybookChecklistDto[];
  form: FormState;
  created: (t: PlaybookChecklistDto) => void;
  patch: (v: Partial<FormState>) => void;
}) {
  const { c } = useChecks();
  const [query, search] = useState(""),
    [builder, open] = useState(false);
  const [preview, show] = useState<PlaybookChecklistDto>();
  const ids = form.checklistTemplateIds,
    options = form.linkOptions;
  function change(list: string[], defaults = ids.find((id) => options[id]?.isDefault)) {
    const primary = defaults && list.includes(defaults) ? defaults : list[0];
    patch({
      checklistTemplateIds: list,
      linkOptions: Object.fromEntries(
        list.map((id) => [id, { stage: options[id]?.stage ?? "BEFORE", isDefault: id === primary }]),
      ),
    });
  }
  function move(i: number, delta: number) {
    const list = [...ids];
    list.splice(i + delta, 0, ...list.splice(i, 1));
    change(list);
  }
  function view(t: PlaybookChecklistDto) {
    return (
      <button
        type="button"
        className="icon-btn"
        aria-label={c("preview") + " " + t.title}
        onClick={() => show(t)}
      >
        <Eye />
      </button>
    );
  }
  return (
    <div className="space-y-3">
      {ids.map((id, i) => {
        const t = checks.find((row) => row.id === id);
        if (!t) return null;
        return (
          <div key={id} className="inset flex flex-wrap items-center gap-2" data-linked={id}>
            <strong className="min-w-0 flex-1 basis-44">
              {i + 1}. {t.title} · {templateOrigin(t)} {!t.isActive && c("archived")}
            </strong>
            <div className="w-40">
              <select
                aria-label={t.title}
                value={options[id]?.stage}
                onChange={(e) =>
                  patch({
                    linkOptions: {
                      ...options,
                      [id]: { ...options[id], stage: e.target.value as LinkOptions["stage"] },
                    },
                  })
                }
              >
                {["BEFORE", "DURING", "AFTER"].map((v) => (
                  <option key={v} value={v}>
                    {c(v)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="chip"
              aria-pressed={options[id]?.isDefault}
              onClick={() => change(ids, id)}
            >
              {c("defaultLink")}
            </button>
            <div className="flex items-center">
              {view(t)}
              <button
                type="button"
                className="icon-btn"
                aria-label={c("up")}
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={c("down")}
                disabled={i === ids.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={c("removeLink")}
                onClick={() => change(ids.filter((key) => key !== id))}
              >
                <Unlink />
              </button>
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <input
            type="search"
            value={query}
            aria-label={c("find")}
            placeholder={c("find")}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <button type="button" className="btn" onClick={() => open(true)}>
          <Plus />
          {c("create")}
        </button>
      </div>
      <div className="grid max-h-64 gap-2 overflow-auto p-1 sm:grid-cols-2">
        {templateChoices(checks, ids)
          .filter(
            (t) =>
              t.isActive && !ids.includes(t.id) && t.title.toLowerCase().includes(query.trim().toLowerCase()),
          )
          .map((t) => (
            <div className="inset flex items-center gap-2" key={t.id}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={false} onChange={() => change([...ids, t.id])} />
                {t.title} · {templateOrigin(t)} · {t.itemCount}
              </label>
              {view(t)}
            </div>
          ))}
      </div>
      {builder && (
        <ChecklistBuilder
          editor={{}}
          close={() => open(false)}
          saved={(t) => {
            created({
              ...t,
              items: t.items.map((row, sortOrder) => ({ ...row, sortOrder })),
              itemCount: t.items.length,
            });
            change([...ids, t.id]);
            open(false);
          }}
        />
      )}
      {preview && (
        <Modal title={preview.title} close={() => show(undefined)}>
          <p>{preview.description}</p>
          {preview.items?.map((r, i) => (
            <div className="inset" key={i}>
              {i + 1}. {r.title}
              <small className="block">{r.description}</small>
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
