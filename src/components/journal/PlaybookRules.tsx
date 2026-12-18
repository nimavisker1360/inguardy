"use client";
import { RuleGroups, focusRule, groupOf } from "./RuleGroups";
import { useState, useRef } from "react";
import { Plus, ArrowUp, ArrowDown, GripVertical, Trash2, Link2, PenLine } from "lucide-react";
import {
  linkedRules,
  hasBinding,
  renderRule,
  newRule,
  sectionKeys,
  sections,
  tokens,
} from "@/lib/playbooks/rules";
import { editSection, labelKey, type FormState } from "@/lib/playbooks/editor";
import type { PlaybookRuleDto, PlaybookRuleSection } from "@/types/playbooks";
import { usePlaybookText } from "./PlaybookShared";

export function PlaybookRules({
  form,
  confirmations,
  change,
}: {
  form: FormState;
  confirmations: React.ReactNode;
  change: (rules: PlaybookRuleDto[]) => void;
}) {
  const { p } = usePlaybookText();
  const [advanced, setAdvanced] = useState(false);
  const [section, setSection] = useState<PlaybookRuleSection>("ENTRY");
  const [editing, setEditing] = useState(-1);
  const dragged = useRef<number | null>(null);
  const rules = form.rules;
  const focus = (index: number) => {
    setEditing(index);
    focusRule(index);
  };
  function update(index: number, patch: Partial<PlaybookRuleDto>) {
    if (patch.section) focus(index);
    change(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  function insert(index: number, category: PlaybookRuleSection, title = "") {
    const list = rules.slice();
    list.splice(index, 0, newRule(category, title));
    change(list);
    focus(index);
  }
  function neighbour(index: number, offset: number) {
    const group = groupOf(rules[index].section);
    for (let n = index + offset; n >= 0 && n < rules.length; n += offset) {
      if (groupOf(rules[n].section) === group) return n;
    }
    return -1;
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= rules.length || from === to) return;
    const list = rules.slice();
    if (groupOf(list[from].section) !== groupOf(list[to].section)) return;
    list.splice(to, 0, ...list.splice(from, 1));
    change(list);
    focus(to);
  }
  const options = sections.map((s) => (
    <option key={s} value={s}>
      {p(sectionKeys[s])}
    </option>
  ));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="muted">{p("paste")}</p>
        <button className="chip" aria-pressed={advanced} onClick={() => setAdvanced(!advanced)}>
          {p(advanced ? "builder" : "advanced")}
        </button>
      </div>
      {!advanced && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr]">
          <select
            aria-label={p("section")}
            value={section}
            onChange={(e) => setSection(e.target.value as PlaybookRuleSection)}
          >
            {options}
          </select>
          <button className="btn primary" onClick={() => insert(rules.length, section)}>
            <Plus />
            {p("addRule")}
          </button>
          <select
            value=""
            aria-label={p("link")}
            onChange={(e) => {
              const key = e.target.value as keyof typeof tokens;
              if (key) insert(rules.length, key === "session" ? "CONTEXT" : "RISK", linkedRules[key]);
            }}
          >
            <option value="">{p("link")}</option>
            {Object.entries(tokens).map(([key, field]) => (
              <option value={key} key={key}>
                {p(labelKey(field))}
              </option>
            ))}
          </select>
        </div>
      )}
      {advanced && (
        <>
          <div className="inset flex flex-wrap items-center gap-2 text-xs">
            <Link2 size={16} />
            {p("bound")}
            {Object.keys(tokens).map((key) => (
              <code key={key}>{"{{" + key + "}}"}</code>
            ))}
          </div>
          <p className="muted">{p("bulk")}</p>
          <div className="grid items-start gap-3 md:grid-cols-2">
            {sections.map((s) => (
              <label className="field" key={s}>
                {p(sectionKeys[s])}
                <textarea
                  rows={4}
                  dir="auto"
                  value={rules
                    .filter((r) => r.section === s)
                    .map((r) => r.title)
                    .join("\n")}
                  onChange={(e) => change(editSection(rules, s, e.target.value))}
                />
              </label>
            ))}
          </div>
        </>
      )}
      {!advanced && rules.length === 0 && (
        <button className="inset muted w-full text-start" onClick={() => insert(0, section)}>
          + {p("ruleTitlePlaceholder")}
        </button>
      )}
      {advanced && confirmations}
      {!advanced && (
        <RuleGroups
          rows={[
            ...rules.map((rule, i) => {
              const open = editing === i;
              const linked = hasBinding(rule.title);
              const description = rule.description || "";
              const titleProps = {
                id: "rule-" + i,
                "aria-label": p("ruleTitle") + " " + (i + 1),
                placeholder: p("ruleTitlePlaceholder"),
                dir: "auto",
                value: linked ? renderRule(rule.title, form) : rule.title,
                readOnly: linked,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  update(i, { title: e.target.value }),
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    insert(i + 1, rule.section);
                  }
                },
                onPaste: (e: React.ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                  const lines = e.clipboardData
                    .getData("text")
                    .split(/\r?\n/)
                    .map((v) => v.trim())
                    .filter(Boolean);
                  if (lines.length < 2) return;
                  e.preventDefault();
                  const list = rules.slice();
                  const replace =
                    !linked &&
                    (!rule.title.trim() ||
                      (e.currentTarget.selectionStart === 0 &&
                        e.currentTarget.selectionEnd === rule.title.length));
                  const start = replace ? i : i + 1;
                  list.splice(
                    start,
                    replace ? 1 : 0,
                    ...lines.map((line, n) =>
                      replace && n === 0 ? { ...rule, title: line } : newRule(rule.section, line),
                    ),
                  );
                  change(list);
                  focus(start + lines.length - 1);
                },
              };
              return {
                section: rule.section,
                content: (
                  <div
                    key={i}
                    className="inset space-y-2"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      if (dragged.current !== null) {
                        e.preventDefault();
                        move(dragged.current, i);
                        dragged.current = null;
                      }
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        draggable
                        title={p("drag")}
                        className="muted cursor-grab"
                        onDragStart={(e) => {
                          dragged.current = i;
                          e.dataTransfer.setData("text/plain", String(i));
                        }}
                        onDragEnd={() => {
                          dragged.current = null;
                        }}
                      >
                        <GripVertical size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <textarea rows={1} className="rule-title" {...titleProps} />
                      </div>
                      <button
                        className="icon-btn"
                        aria-label={p("editRule") + " " + (i + 1)}
                        aria-expanded={open}
                        onClick={() => (editing === i ? setEditing(-1) : focus(i))}
                      >
                        <PenLine />
                      </button>
                      <button
                        className="icon-btn negative"
                        aria-label={p("deleteRule") + " " + (i + 1)}
                        onClick={() => {
                          change(rules.filter((_, n) => n !== i));
                          setEditing(-1);
                        }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="badge">{p(sectionKeys[rule.section])}</span>
                      <small>{p(rule.isRequired ? "required" : "optional")}</small>
                      {linked && (
                        <button
                          className="chip"
                          title={p("detach")}
                          onClick={() => {
                            update(i, { title: renderRule(rule.title, form) });
                            focus(i);
                          }}
                        >
                          <Link2 size={13} />
                          {p("detach")}
                        </button>
                      )}
                      <div className="ms-auto flex">
                        <button
                          className="icon-btn"
                          disabled={neighbour(i, -1) < 0}
                          aria-label={p("moveRuleUp")}
                          onClick={() => move(i, neighbour(i, -1))}
                        >
                          <ArrowUp />
                        </button>
                        <button
                          className="icon-btn"
                          disabled={neighbour(i, 1) < 0}
                          aria-label={p("moveRuleDown")}
                          onClick={() => move(i, neighbour(i, 1))}
                        >
                          <ArrowDown />
                        </button>
                      </div>
                    </div>
                    {!open && description && <p className="muted">{renderRule(description, form)}</p>}
                    {open && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="field">
                          {p("section")}
                          <select
                            value={rule.section}
                            onChange={(e) => update(i, { section: e.target.value as PlaybookRuleSection })}
                          >
                            {options}
                          </select>
                        </label>
                        <label className="field">
                          {p("importance")}
                          <select
                            value={rule.isRequired ? "required" : "optional"}
                            onChange={(e) => update(i, { isRequired: e.target.value === "required" })}
                          >
                            <option value="required">{p("required")}</option>
                            <option value="optional">{p("optional")}</option>
                          </select>
                        </label>
                        <label className="field sm:col-span-2">
                          {p("description")}
                          <textarea
                            rows={2}
                            dir="auto"
                            placeholder={p("ruleDescriptionPlaceholder")}
                            value={description}
                            onChange={(e) => update(i, { description: e.target.value })}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                ),
              };
            }),
            {
              section: "CONFIRMATION",
              count: form.checklistItems.length,
              content: <div key="confirm">{confirmations}</div>,
            },
          ]}
        />
      )}
      {!advanced && rules.length > 2 && (
        <button className="btn" onClick={() => insert(rules.length, section)}>
          <Plus />
          {p("addRule")}
        </button>
      )}
    </div>
  );
}
