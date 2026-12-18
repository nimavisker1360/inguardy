"use client";
import { focusRule } from "./RuleGroups";
import { PlaybookLinks } from "./PlaybookLinks";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LayoutTemplate, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  applyTemplate,
  initialForm,
  labelKey,
  extras,
  marketSymbols,
  payload,
  warnings,
  type FormState,
  type TextField,
} from "@/lib/playbooks/editor";
import {
  csv,
  markets,
  numberFields,
  styles,
  toggle,
  validLimit,
  renderRule,
  hasBinding,
} from "@/lib/playbooks/rules";
import { templates } from "@/lib/playbooks/templates";
import type { PlaybookChecklistDto, PlaybookStrategyDto } from "@/types/playbooks";
import { PlaybookPreview, Tip, Modal, usePlaybookText } from "./PlaybookShared";
import { PlaybookRules } from "./PlaybookRules";

const steps = ["basics", "rules", "limits", "review"];
const frames = ["M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN1"];
import { useLeaveGuard } from "./useLeaveGuard";

export function PlaybookForm({
  playbook,
  initialDescription,
  openTemplates = false,
}: {
  playbook?: PlaybookStrategyDto;
  initialDescription?:string;
  openTemplates?: boolean;
}) {
  const { p, t } = usePlaybookText();
  const router = useRouter();
  const [original] = useState(() => initialForm(playbook));
  const [form, setForm] = useState<FormState>(()=> initialDescription?{...original,description:initialDescription}:original);
  const [step, setStep] = useState(0);
  const [templateIndex, setTemplateIndex] = useState<number | null>(openTemplates ? 0 : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<PlaybookChecklistDto[]>(playbook?.checklists ?? []);
  const [load, setLoad] = useState(0);
  const [checkState, setCheckState] = useState<"pending" | "ready" | "failed">("pending");
  const dirty = JSON.stringify(original) !== JSON.stringify(form);
  const saved = useLeaveGuard(dirty, p("leave"));
  const problems = warnings(form);
  const [ruleEditorKey, setRuleEditorKey] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const template = templateIndex === null ? null : templates[templateIndex];
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/journal/checklists", { signal: controller.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        const merged = new Map<string, PlaybookChecklistDto>();
        for (const item of [...(playbook?.checklists ?? []), ...data.checklists]) merged.set(item.id, item);
        if (!controller.signal.aborted) {
          setChecks([...merged.values()]);
          setCheckState("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCheckState("failed");
      });
    return () => controller.abort();
  }, [load, playbook]);

  function patch(fields: Partial<FormState>) {
    setError("");
    setForm((f) => ({ ...f, ...fields }));
  }
  function go(n: number) {
    setError("");
    setStep(n);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    });
  }
  function field(key: TextField, options?: string[], multi = false) {
    const attrs = {
      value: form[key],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        patch({ [key]: e.target.value }),
    };
    const label = p(key === "name" ? "strategyName" : labelKey(key));
    return (
      <label className="field" key={key}>
        <span>
          {label}
          {key === "name" && " *"}
        </span>
        {options ? (
          <select {...attrs}>
            {key === "tradingStyle" && <option value="">{p("unspecified")}</option>}
            {options.map((v) => (
              <option key={v} value={v}>
                {p(v)}
              </option>
            ))}
          </select>
        ) : multi ? (
          <textarea {...attrs} dir="auto" rows={2} />
        ) : (
          <input
            {...attrs}
            dir="auto"
            required={key === "name"}
            placeholder={key === "name" ? p("strategyNamePlaceholder") : undefined}
          />
        )}
      </label>
    );
  }
  function chips(key: "marketType" | "symbols" | "timeframes" | "sessionFilter", values: string[]) {
    const list = csv(form[key]).map((v) => v.toLowerCase());
    return (
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <button
            className="chip"
            key={v}
            aria-pressed={list.includes(v.toLowerCase())}
            onClick={() => patch({ [key]: toggle(form[key], v) })}
          >
            {key === "marketType" ? p(v) : v}
          </button>
        ))}
      </div>
    );
  }
  function fail(n: number, key: string) {
    go(n);
    setError(p(key));
  }
  async function save(draft: boolean) {
    if (saving) return;
    if (!form.name.trim()) return fail(0, "strategyNameRequired");
    if (!draft && !form.rules.some((r) => r.title.trim())) return fail(1, "addRuleRequired");
    if (form.rules.some((r) => !r.title.trim() && r.description?.trim())) return fail(1, "emptyRule");
    if (form.checklistItems.some((r) => !r.title.trim() && r.description?.trim()))
      return fail(1, "emptyRule");
    if (numberFields.some((key) => !validLimit(key, form[key]))) return fail(2, "invalid");
    if (!draft && problems.some((w) => !w.found)) return fail(2, "missing");
    if (problems.some((w) => w.found) && !confirm(p("saveConflict"))) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/journal/playbooks" + (playbook ? "/" + playbook.id : ""), {
        method: playbook ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload(form, draft), updatedAt: playbook?.updatedAt }),
      });
      const data = await response.json();
      if (response.status === 409) throw Error(p("stale"));
      if (!response.ok) throw Error(data.errors?.[0] || data.message || p("saveFailed"));
      saved.current = true;
      toast.success(p(playbook ? "updated" : "created"));
      router.replace("/journal/playbooks/" + data.playbook.id);
      router.refresh();
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : p("saveFailed"));
    }
  }
  const linked = form.rules.filter((r) => hasBinding(r.title) || hasBinding(r.description || ""));
  if (playbook?.archivedAt)
    return (
      <Link href="/journal/playbooks">
        {p("back")} · {p("restore")}
      </Link>
    );
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Link href="/journal/playbooks" className="muted inline-flex items-center gap-2 text-sm">
        <ArrowLeft size={16} className="rtl:rotate-180" />
        {p("back")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{p(playbook ? "editTitle" : "createTitle")}</h1>
        <button disabled={saving} className="btn" onClick={() => setTemplateIndex(0)}>
          <LayoutTemplate />
          {p("template")}
        </button>
      </div>
      <nav className="panel grid grid-cols-4 gap-1" style={{ padding: 6 }}>
        {steps.map((key, n) => (
          <button
            disabled={saving}
            className="step"
            key={key}
            aria-current={n === step ? "step" : undefined}
            onClick={() => go(n)}
          >
            <span>{n < step ? <Check size={14} /> : n + 1}</span>
            {p(key)}
          </button>
        ))}
      </nav>
      <fieldset className="panel min-w-0 space-y-5" disabled={saving}>
        <h2 className="scroll-mt-24" tabIndex={-1} ref={heading}>
          {p(steps[step])}
        </h2>
        {error && (
          <div className="warning" role="alert">
            {error}
          </div>
        )}
        {step === 0 && (
          <>
            <small>{p("members")}</small>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              {field("name")}
              {field("tradingStyle", styles)}
            </div>
            {field("description", undefined, true)}
            <div className="space-y-2">
              <h3>
                {p("market")} · <small>{p("multi")}</small>
              </h3>
              {chips("marketType", markets)}
            </div>
            <div className="space-y-2">
              {field("symbols")}
              {chips("symbols", marketSymbols(form.marketType))}
            </div>
            <div className="space-y-2">
              {field("timeframes")}
              {chips("timeframes", frames)}
            </div>
            {field("direction", ["BOTH", "BUY_ONLY", "SELL_ONLY"])}
          </>
        )}
        {step === 1 && (
          <PlaybookRules
            confirmations={
              <div className="divider space-y-3">
                <h3>{p("confirmations")}</h3>
                {form.checklistItems.map((item, i) => {
                  const edit = (changes: Partial<typeof item>) =>
                    patch({
                      checklistItems: form.checklistItems.map((c, j) => (i === j ? { ...c, ...changes } : c)),
                    });
                  return (
                    <div className="inset grid items-center gap-2 sm:grid-cols-[1fr_1fr_auto_auto]" key={i}>
                      <input
                        id={"rule-" + (form.rules.length + i)}
                        aria-label={p("ruleTitle") + " " + (i + 1)}
                        dir="auto"
                        value={item.title}
                        placeholder={p("ruleTitle")}
                        onChange={(e) => edit({ title: e.target.value })}
                      />
                      <input
                        aria-label={p("description") + " " + (i + 1)}
                        dir="auto"
                        value={item.description || ""}
                        placeholder={p("ruleDescriptionPlaceholder")}
                        onChange={(e) => edit({ description: e.target.value })}
                      />
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={item.isRequired}
                          onChange={(e) => edit({ isRequired: e.target.checked })}
                        />
                        {p("required")}
                      </label>
                      <button
                        className="icon-btn"
                        aria-label={p("deleteRule")}
                        onClick={() =>
                          patch({ checklistItems: form.checklistItems.filter((_, j) => j !== i) })
                        }
                      >
                        <Trash2 />
                      </button>
                    </div>
                  );
                })}
                <button
                  className="btn"
                  onClick={() =>
                    patch({
                      checklistItems: [
                        ...form.checklistItems,
                        {
                          title: "",
                          description: "",
                          isRequired: true,
                          sortOrder: form.checklistItems.length,
                        },
                      ],
                    })
                  }
                >
                  <Plus />
                  {p("addCheck")}
                </button>
              </div>
            }
            key={ruleEditorKey}
            form={form}
            change={(rules) => patch({ rules })}
          />
        )}
        {step === 2 && (
          <>
            <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {numberFields.map((key) => (
                <label className="field" key={key}>
                  <span>
                    {p(labelKey(key))} {key === "minRiskReward" && <Tip text={p("rrHelp")} />}
                  </span>
                  <input
                    type="number"
                    dir="ltr"
                    inputMode="decimal"
                    min="0"
                    step={key === "maxOpenPositions" || key === "maxTradesPerDay" ? 1 : "any"}
                    aria-invalid={!validLimit(key, form[key])}
                    value={form[key]}
                    onChange={(e) => patch({ [key]: e.target.value })}
                  />
                </label>
              ))}
              {field("newsFilter", undefined, true)}
            </div>
            {numberFields.some((key) => !validLimit(key, form[key])) && (
              <p className="warning">{p("invalid")}</p>
            )}
            <div className="space-y-2">
              {field("sessionFilter", undefined, true)}
              {chips("sessionFilter", ["Sydney", "Tokyo", "London", "New York"])}
            </div>
            {linked.length > 0 && (
              <div className="inset" aria-live="polite">
                <h3>{p("rulePreview")}</h3>
                {linked.map((r, i) => (
                  <p key={i} dir="auto">
                    {renderRule(r.title, form)} {renderRule(r.description || "", form)}
                  </p>
                ))}
              </div>
            )}
            <div className="divider space-y-3">
              <h3>{p("linkedChecklists")}</h3>
              {checkState === "pending" ? (
                <p role="status">{p("loadingChecklistTemplates")}</p>
              ) : checkState === "failed" ? (
                <button
                  className="btn"
                  onClick={() => {
                    setCheckState("pending");
                    setLoad((n) => n + 1);
                  }}
                >
                  {p("loadChecklistTemplatesFailed")} · {t("journal.common.retry")}
                </button>
              ) : (
                !checks.length && <p>{p("noChecklistTemplates")}</p>
              )}
              <PlaybookLinks
                form={form}
                checks={checks}
                patch={patch}
                created={(t) => setChecks((rows) => [t, ...rows])}
              />
            </div>
            <details>
              <summary>{p("notes")}</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {extras.map((key) => field(key, undefined, key !== "tags"))}
              </div>
            </details>
          </>
        )}
        {step === 3 && (
          <>
            <PlaybookPreview form={form} checks={checks} editLinks={()=>go(2)} />
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => patch({ isActive: e.target.checked })}
              />
              {p("activeStrategy")}
            </label>
          </>
        )}
        {problems.length > 0 && (
          <div role="alert" className="warning space-y-2">
            {problems.map(({ index, field, found, title }, i) => (
              <div key={i}>
                <strong>
                  {p(found ? "conflict" : "missing")} · {p(labelKey(field))}
                </strong>{" "}
                {found && (
                  <bdi>
                    {found} ≠ {form[field]}
                  </bdi>
                )}
                <p dir="auto">{title}</p>
                <button
                  className="underline"
                  onClick={() => {
                    setRuleEditorKey((v) => v + 1);
                    go(1);
                    focusRule(index);
                  }}
                >
                  {p("editRule")}
                </button>{" "}
                ·{" "}
                <button className="underline" onClick={() => go(2)}>
                  {p("editSettings")}
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="divider flex flex-wrap items-center justify-between gap-2">
          {step > 0 ? (
            <button className="btn" onClick={() => go(step - 1)}>
              <ArrowLeft className="rtl:rotate-180" />
              {p("previous")}
            </button>
          ) : (
            <span />
          )}
          <div className="ms-auto flex flex-wrap gap-2">
            <button className="btn" onClick={() => save(true)}>
              {p("saveDraft")}
            </button>
            {step < 3 ? (
              <button
                className="btn primary"
                onClick={() =>
                  step === 0 && !form.name.trim() ? fail(0, "strategyNameRequired") : go(step + 1)
                }
              >
                {p("next")}
                <ArrowRight className="rtl:rotate-180" />
              </button>
            ) : (
              <button className="btn primary" onClick={() => save(false)}>
                <Save />
                {p(saving ? "saving" : "save")}
              </button>
            )}
          </div>
        </div>
      </fieldset>
      {template && (
        <Modal close={() => setTemplateIndex(null)} title={p("library")}>
          <p className="muted">{p("sample")}</p>
          <select
            aria-label={p("library")}
            value={templateIndex ?? 0}
            onChange={(e) => setTemplateIndex(Number(e.target.value))}
          >
            {templates.map((v, i) => (
              <option key={v.name} value={i}>
                {v.name}
              </option>
            ))}
          </select>
          <button
            className="btn primary"
            onClick={() => {
              if ((dirty || playbook) && !confirm(p("replace"))) return;
              setForm(applyTemplate(form, template));
              setTemplateIndex(null);
              go(0);
            }}
          >
            {p("apply")}
          </button>
          <PlaybookPreview form={applyTemplate(initialForm(), template)} />
        </Modal>
      )}
    </div>
  );
}
