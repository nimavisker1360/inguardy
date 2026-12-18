"use client";
import { useState, useEffect } from "react";
import { Circle, ShieldAlert, CircleDot, MessageSquarePlus } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { Tip } from "./PlaybookShared";
import { failed, sections, type Item, type Rule } from "@/lib/checklists/run";

export function useChecks() {
  const { language, t } = useLanguage();
  return { language, c: (key: string) => t("journal.checks." + key) };
}
export async function request<T>(url: string, body?: unknown, method = "POST"): Promise<T> {
  const response = await fetch(
    "/api/journal/checklists" + url,
    body
      ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" },
  );
  const data = await response.json();
  if (!response.ok) throw Error(data.errors?.join(" · ") || data.message || "Request failed");
  return data;
}
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    function prevent(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
}
export const level = (r: Item) => (r.isCritical ? "critical" : r.isRequired ? "required" : "optional");
export function Importance({ item }: { item: Item }) {
  const { c } = useChecks(),
    key = level(item);
  const Icon = item.isCritical ? ShieldAlert : item.isRequired ? CircleDot : Circle;
  return (
    <span
      className={
        "inline-flex items-center gap-1 text-xs font-medium " + (item.isCritical ? "negative" : "muted")
      }
    >
      <Icon size={14} />
      {c(key)}
      <Tip text={c(key + "Hint")} />
    </span>
  );
}
type Props = { rules: Rule[]; onChange?: (i: number, patch: Partial<Rule>) => void; onlyFailed?: boolean };
function Question({ r, index, onChange }: { r: Rule; index: number; onChange: Props["onChange"] }) {
  const { c } = useChecks();
  const [notes, show] = useState(!!r.note);
  return (
    <div className="question space-y-2" data-rule={index}>
      <div className="row">
        <div className="min-w-0 flex-1 basis-60 space-y-1">
          <div className="toolbar">
            <Importance item={r} />
            {r.expectedAnswer === "NO" && (
              <span className="badge">
                {c("expected")} · {c("NO")}
              </span>
            )}
            {failed(r) && (
              <span className="badge failed">{c(r.isCritical ? "criticalFailed" : "review")}</span>
            )}
          </div>
          <h3>{r.title}</h3>
          {r.description && r.title !== r.description && <p className="muted">{r.description}</p>}
          {r.helpText && <small className="block">{r.helpText}</small>}
          {r.sources.length > 0 && <small className="block">{r.sources.join(" · ")}</small>}
        </div>
        <div className="space-y-2">
          <div className="answers" role="group" aria-label={r.title}>
            {(["YES", "NO", "NA"] as const)
              .filter((a) => a !== "NA" || r.allowNA)
              .map((a) => (
                <button
                  type="button"
                  key={a}
                  disabled={!onChange}
                  title={a === "NA" ? c("naFull") : c(a)}
                  className={
                    "btn " + (r.answer !== a || a === "NA" ? "" : a === r.expectedAnswer ? "met" : "failed")
                  }
                  aria-pressed={r.answer === a}
                  onClick={() => onChange?.(index, { answer: r.answer === a ? null : a })}
                >
                  {c(a)}
                </button>
              ))}
          </div>
          <div className="row text-xs">
            {!r.answer && <span className="muted">{c("pending")}</span>}
            {onChange && (
              <button
                type="button"
                className="muted-link inline-flex items-center gap-1"
                aria-expanded={notes}
                onClick={() => show(!notes)}
              >
                <MessageSquarePlus size={14} />
                {c("note")}
              </button>
            )}
          </div>
        </div>
      </div>
      {notes &&
        (onChange ? (
          <textarea
            dir="auto"
            aria-label={c("note")}
            maxLength={2000}
            value={r.note}
            onChange={(e) => onChange(index, { note: e.target.value })}
          />
        ) : (
          <p className="inset whitespace-pre-wrap">{r.note}</p>
        ))}
    </div>
  );
}
export function Questions({ rules, onChange, onlyFailed }: Props) {
  const { c } = useChecks();
  return (
    <>
      {sections.map((section) => {
        const rows = rules
          .map((r, i) => ({ r, i }))
          .filter(({ r }) => (r.section || "Custom") === section && (!onlyFailed || failed(r)));
        return rows.length ? (
          <section key={section} className="panel">
            <h2 className="mb-3 flex items-center gap-2">
              {c(section)} <span className="badge">{rows.length}</span>
            </h2>
            {rows.map(({ r, i }) => (
              <Question key={i} index={i} r={r} onChange={onChange} />
            ))}
          </section>
        ) : null;
      })}
    </>
  );
}
