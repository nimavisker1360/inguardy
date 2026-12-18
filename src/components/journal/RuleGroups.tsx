"use client";
import { useRef, type ReactNode } from "react";
import { useLanguage } from "@/lib/language-context";
import type { PlaybookRuleSection } from "@/types/playbooks";

const groups = [
  ["Market Context", "شرایط بازار", ["CONTEXT", "SETUP"]],
  ["Entry Rules", "قوانین ورود", ["ENTRY"]],
  ["Exit Rules", "قوانین خروج", ["EXIT", "INVALIDATION"]],
  ["Risk Management", "مدیریت ریسک", ["RISK"]],
  ["Trade Management", "مدیریت معامله", ["MANAGEMENT"]],
  ["Psychology", "روان‌شناسی", ["PSYCHOLOGY"]],
  ["Confirmation Rules", "قوانین تأیید", ["CONFIRMATION"]],
] as const;
type Section = PlaybookRuleSection | "CONFIRMATION";
export function groupOf(section: Section) {
  return groups.findIndex(([, , sections]) => (sections as readonly Section[]).includes(section));
}
export function focusRule(index: number) {
  requestAnimationFrame(() => {
    const input = document.getElementById("rule-" + index);
    const group = input?.closest("details");
    if (group) group.open = true;
    input?.focus();
  });
}
export function RuleGroups({ rows }: { rows: { section: Section; content: ReactNode; count?: number }[] }) {
  const root = useRef<HTMLDivElement>(null);
  const fa = useLanguage().language === "fa";
  function expand(open: boolean) {
    root.current?.querySelectorAll<HTMLDetailsElement>(":scope > details").forEach((el) => {
      el.open = open;
    });
  }
  return (
    <div ref={root} className="min-w-0 space-y-2 [overflow-wrap:anywhere]" data-rule-groups>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="chip" onClick={() => expand(true)}>
          {fa ? "باز کردن همه" : "Expand All"}
        </button>
        <button type="button" className="chip" onClick={() => expand(false)}>
          {fa ? "بستن همه" : "Collapse All"}
        </button>
      </div>
      {groups.map(([title, persian, sections]) => {
        const items = rows.filter((r) => (sections as readonly Section[]).includes(r.section));
        const count = items.reduce((sum, r) => sum + (r.count ?? 1), 0);
        return (
          <details key={title} className="inset min-w-0" open={title === "Entry Rules" && count > 0}>
            <summary className="cursor-pointer py-1 font-semibold">
              {fa ? persian : title} <span className="badge ms-2">{count}</span>
            </summary>
            <div className="mt-2 space-y-2">
              {items.length ? (
                items.map((r) => r.content)
              ) : (
                <small className="muted">{fa ? "قانونی ثبت نشده است." : "No rules in this group."}</small>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}
