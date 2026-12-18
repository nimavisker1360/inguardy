"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { liquidityEvents, liquiditySourceNames, observationNoteLimit, type JournalLiquidityObservation } from "@/lib/market-intelligence/liquidity-observation";
import { liquidityTime } from "@/lib/market-intelligence/liquidity-radar";
import { scenarios } from "@/lib/market-intelligence/simulation";
import { Panel, activeControl, control, muted, useMarketLanguage } from "./shared";

const labelClass = "grid min-w-0 gap-1 text-xs " + muted;

export const scenarioLabels = {
  balanced: "دفتر سفارش متعادل",
  "bid-wall": "تمرکز سفارش خرید",
  "ask-wall": "تمرکز سفارش فروش",
  withdrawal: "کاهش نقدینگی",
  thin: "دفتر سفارش کم‌عمق",
  spread: "افزایش اسپرد",
  movement: "حرکت سریع قیمت",
  imbalance: "تغییر تعادل سفارش‌ها",
};

type ObservationCandidate = Omit<JournalLiquidityObservation, "id" | "note"> & { reference?: string; accountScope?: string };

export function ObservationForm({ candidate, onStart }: { candidate: ObservationCandidate | null; onStart?: () => void }) {
  const { tr } = useMarketLanguage();
  const [draft, setDraft] = useState<(ObservationCandidate & { id: string; journalDate: string }) | null>(null);
  const [note, setNote] = useState("");
  const [savedDate, setSavedDate] = useState<string>();
  const [state, setState] = useState<"idle" | "saving" | "error" | "expired">("idle");
  const saving = useRef(false);

  function start() {
    if (!candidate) return;
    onStart?.();
    setSavedDate(undefined);
    setState("idle");
    setDraft({
      ...candidate, id: crypto.randomUUID(),
      journalDate: new Date().toISOString().slice(0, 10),
    });
  }

  async function save() {
    if (!draft || !note.trim() || saving.current) return;
    saving.current = true;
    setState("saving");
    try {
      const response = await fetch("/api/market-intelligence/observations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, note }),
      });
      const data = await response.json();
      if (data.code === "OBSERVATION_UNAVAILABLE") {
        setState("expired");
        return;
      }
      if (!response.ok || data.success !== true || data.journalDate !== draft.journalDate) throw new Error();
      setSavedDate(data.journalDate);
      setDraft(null);
      setNote("");
      setState("idle");
    } catch {
      setState("error");
    } finally {
      saving.current = false;
    }
  }

  if (!candidate && !draft && !savedDate) return null;

  return <Panel>
    <div className="space-y-3 p-4">
      {savedDate && <p role="status" className="text-sm font-medium text-[var(--mi-positive)]">{tr("Observation saved to your Daily Journal.", "مشاهده در دفتر روزانهٔ شما ذخیره شد.")}{" "}
        <Link className="underline underline-offset-2" href={`/dashboard/daily-journal?date=${savedDate}#liquidity-observations`}>{tr("Open journal entry", "مشاهدهٔ یادداشت")}</Link>
      </p>}
      {!draft ? candidate && <button type="button" onClick={start} className={control + " " + activeControl}><NotebookPen size={15} aria-hidden="true" />{candidate.event ? tr("Save a note about this event", "ذخیرهٔ یادداشت دربارهٔ این رخداد") : tr("Save a note about this snapshot", "ذخیرهٔ یادداشت دربارهٔ این نما")}</button>
        : <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save(); }}>
          <div>
            <h2 className="text-sm font-semibold">{tr("Save observation to Daily Journal", "ذخیرهٔ مشاهده در دفتر روزانه")}</h2>
            <p className={`mt-1 text-xs leading-5 ${muted}`}>
              {liquiditySourceNames[draft.mode]} · {draft.symbol}{draft.accountScope && ` · ${draft.accountScope}`}{draft.scenario && " · " + tr(scenarios.find(item => item.id === draft.scenario)!.name, scenarioLabels[draft.scenario])} · {draft.mode === "simulation" ? tr("Example time", "زمان نمونه") : tr("Snapshot time", "زمان نما")} <bdi>{liquidityTime(draft.timestamp)}</bdi>
              {draft.event && " · " + tr(liquidityEvents[draft.event.kind].title, liquidityEvents[draft.event.kind].fa)}
            </p>
          </div>
          <label className={labelClass}>{tr("Your note", "یادداشت شما")}
            <textarea className="w-full rounded-lg border border-[var(--mi-border)] bg-[var(--mi-soft)] p-2.5 text-sm text-[var(--mi-text)]" rows={3} required
              readOnly={state !== "idle"} maxLength={observationNoteLimit} value={note} onChange={event => setNote(event.target.value)} />
          </label>
          {state === "error" && <p role="alert" className="text-sm text-[var(--mi-negative)]">{tr("The observation could not be confirmed. Retry to save it.", "ذخیرهٔ مشاهده تأیید نشد. دوباره تلاش کنید.")}</p>}
          {state === "expired" && <p role="alert" className="text-sm text-[var(--mi-negative)]">{tr("This snapshot is no longer available for saving. Select a current observation.", "این نما دیگر برای ذخیره در دسترس نیست. یک مشاهدهٔ فعلی انتخاب کنید.")}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={state === "saving" || state === "expired" || !note.trim()} className={control + " " + activeControl}>{state === "saving" ? tr("Saving…", "در حال ذخیره…") : tr("Save to Daily Journal", "ذخیره در دفتر روزانه")}</button>
            <button type="button" disabled={state === "saving"} className={control} onClick={() => { setDraft(null); setNote(""); }}>{tr("Cancel", "لغو")}</button>
          </div>
        </form>}
    </div>
  </Panel>;
}

