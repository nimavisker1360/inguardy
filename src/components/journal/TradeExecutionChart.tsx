"use client";

import { AlignLeft, BarChart3, Bold, CalendarDays, Check, Info, Link as LinkIcon, Loader2, Mic, PaintBucket, Plus, Pencil, Pilcrow, Redo2, Strikethrough, Type, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { TradeAnalysisChart } from "./TradeAnalysisChart";

type TradeDirection = "BUY" | "SELL";
type TradeStatus = "OPEN" | "CLOSED" | "CANCELLED";
type TradeExecutionChartProps = {
  tradeId: string;
  symbol: string;
  direction: TradeDirection;
  status: TradeStatus;
  entryPrice: string | number | null;
  exitPrice: string | number | null;
  stopLoss: string | number | null;
  takeProfit: string | number | null;
  profitLoss: string | number | null;
  riskReward: string | number | null;
  openedAt: string | null;
  closedAt: string | null;
  language: "fa" | "en";
  notes?: string | null;
  commission?: string | number | null;
  swap?: string | number | null;
  onNotesSaved?: (notes: string) => void;
};

type NoteMode = "trade" | "daily";

type NoteTemplate = {
  id: string;
  name: string;
  content: string;
};

type DailyJournalRecord = Record<string, unknown> & {
  endOfDayNotes?: string | null;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const copy = {
  en: {
    title: "What happened in this trade?",
    subtitle: "A simple explanation from entry to result",
    openTitle: "This trade is still open",
    profitTitle: "This trade closed in profit",
    lossTitle: "This trade closed in loss",
    breakevenTitle: "This trade closed near breakeven",
    cancelledTitle: "This trade was cancelled",
    buy: "Buy",
    sell: "Sell",
    side: "Direction",
    result: "Result",
    priceMove: "Price movement",
    inYourFavor: "in your favor",
    againstYou: "against your position",
    unchanged: "almost unchanged",
    movementUnavailable: "Waiting for an exit price",
    accountResult: "Recorded account result",
    plannedLevels: "Your planned levels",
    duration: "Trade duration",
    riskReward: "R:R",
    showChart: "Show advanced chart",
    hideChart: "Hide advanced chart",
    chartTitle: "Advanced market chart",
    chartSubtitle: "Candles, exact price levels, zoom and multiple timeframes",
    loading: "Loading market candles...",
    unavailable: "Market candles are not available for this trade right now.",
    retry: "Retry",
    entry: "Entry",
    exit: "Exit",
    stop: "Stop loss (SL)",
    target: "Take profit (TP)",
    notRecorded: "Not recorded",
    plannedRisk: "Planned risk",
    plannedReward: "Planned reward",
    riskZone: "RISK ZONE",
    rewardZone: "REWARD ZONE",
    live: "Live market data",
    historical: "Historical trade view",
    hint: "Drag in any direction to pan. Click auto to reset the price scale.",
    notes: "Notes",
    runningPnl: "Running P&L",
    indicators: "Indicators",
    autosaved: "Autosaved",
    noNotes: "No notes have been added to this trade yet.",
    netResult: "Net result",
    commission: "Commission",
    swap: "Swap",
  },
  fa: {
    title: "در این معامله چه اتفاقی افتاد؟",
    subtitle: "روایت ساده‌ی معامله، از ورود تا نتیجه",
    openTitle: "این معامله هنوز باز است",
    profitTitle: "این معامله با سود بسته شد",
    lossTitle: "این معامله با زیان بسته شد",
    breakevenTitle: "این معامله تقریبا سربه‌سر بسته شد",
    cancelledTitle: "این معامله لغو شده است",
    buy: "خرید",
    sell: "فروش",
    side: "جهت معامله",
    result: "نتیجه",
    priceMove: "حرکت قیمت",
    inYourFavor: "به نفع معامله",
    againstYou: "خلاف جهت معامله",
    unchanged: "تقریبا بدون تغییر",
    movementUnavailable: "هنوز قیمت خروج ثبت نشده است",
    accountResult: "نتیجه ثبت‌شده در حساب",
    plannedLevels: "سطوحی که برنامه‌ریزی کرده بودید",
    duration: "مدت معامله",
    riskReward: "ریسک به ریوارد",
    showChart: "نمایش چارت پیشرفته",
    hideChart: "بستن چارت پیشرفته",
    chartTitle: "چارت پیشرفته بازار",
    chartSubtitle: "کندل‌ها، قیمت‌های دقیق، زوم و تایم‌فریم‌های مختلف",
    loading: "در حال دریافت کندل‌های بازار...",
    unavailable: "در حال حاضر داده‌ی کندلی این معامله در دسترس نیست.",
    retry: "تلاش دوباره",
    entry: "ورود",
    exit: "خروج",
    stop: "حد ضرر (SL)",
    target: "حد سود (TP)",
    notRecorded: "ثبت نشده",
    plannedRisk: "ریسک برنامه",
    plannedReward: "سود هدف",
    riskZone: "ناحیه ریسک",
    rewardZone: "ناحیه سود",
    live: "داده زنده بازار",
    historical: "نمای تاریخی معامله",
    hint: "چارت را به هر جهت بکشید. با دکمهٔ auto مقیاس قیمت را به حالت خودکار برگردانید.",
    notes: "یادداشت‌ها",
    runningPnl: "سود و زیان جاری",
    indicators: "اندیکاتورها",
    autosaved: "ذخیره خودکار",
    noNotes: "هنوز یادداشتی برای این معامله ثبت نشده است.",
    netResult: "نتیجه خالص",
    commission: "کمیسیون",
    swap: "سواپ",
  },
} as const;

const noteCopy = {
  en: {
    tradeNote: "Trade note",
    dailyJournal: "Daily Journal",
    recentlyUsed: "Recently used templates",
    addTemplate: "Add template",
    templateName: "Template name",
    templateContent: "Template content",
    createTemplate: "Create template",
    cancel: "Cancel",
    save: "Save note",
    saving: "Saving...",
    saved: "Saved",
    loadError: "Daily journal could not be loaded.",
    saveError: "Note could not be saved.",
    placeholder: "Why did you take this trade?\nDid you follow your rules?\nNote any emotions, chart patterns, or trade management lessons learned.",
    voiceUnavailable: "Voice typing is not supported by this browser.",
  },
  fa: {
    tradeNote: "یادداشت معامله",
    dailyJournal: "ژورنال روزانه",
    recentlyUsed: "قالب‌های اخیراً استفاده‌شده",
    addTemplate: "افزودن قالب",
    templateName: "نام قالب",
    templateContent: "متن قالب",
    createTemplate: "ساخت قالب",
    cancel: "انصراف",
    save: "ذخیره یادداشت",
    saving: "در حال ذخیره...",
    saved: "ذخیره شد",
    loadError: "ژورنال روزانه بارگذاری نشد.",
    saveError: "یادداشت ذخیره نشد.",
    placeholder: "چرا وارد این معامله شدید؟\nآیا قوانین خود را رعایت کردید؟\nاحساسات، الگوی چارت یا نکات مدیریت معامله را بنویسید.",
    voiceUnavailable: "تایپ صوتی در این مرورگر پشتیبانی نمی‌شود.",
  },
} as const;

function numeric(value: string | number | null) {
  if (value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function displayNumber(value: string | number | null, digits = 5) {
  const parsed = numeric(value);
  if (parsed === null) return "—";
  return parsed.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function displaySignedNumber(value: string | number | null) {
  const parsed = numeric(value);
  if (parsed === null) return "—";
  if (Math.abs(parsed) < 0.005) return "0";
  const prefix = parsed > 0 ? "+" : "";
  return `${prefix}${parsed.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function TradeExecutionChart({
  tradeId,
  symbol,
  direction,
  status,
  entryPrice,
  exitPrice,
  stopLoss,
  takeProfit,
  profitLoss,
  openedAt,
  closedAt,
  language,
  notes,
  commission,
  swap,
  onNotesSaved,
}: TradeExecutionChartProps) {
  const shellRef = useRef<HTMLElement | null>(null);
  const noteEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const [chartTab, setChartTab] = useState<"chart" | "notes" | "pnl">("chart");
  const [noteMode, setNoteMode] = useState<NoteMode>("trade");
  const [tradeNote, setTradeNote] = useState(notes?.trim() === "-" ? "" : notes || "");
  const [dailyNote, setDailyNote] = useState("");
  const [dailyJournal, setDailyJournal] = useState<DailyJournalRecord | null>(null);
  const [dailyNoteLoaded, setDailyNoteLoaded] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [noteFont, setNoteFont] = useState("Arial");
  const [noteFontSize, setNoteFontSize] = useState(14);
  const [noteAlign, setNoteAlign] = useState<"left" | "center" | "right">("left");
  const [noteColor, setNoteColor] = useState("#334155");
  const [noteHighlight, setNoteHighlight] = useState("#ffffff");
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateContent, setTemplateContent] = useState("");
  const [noteTemplates, setNoteTemplates] = useState<NoteTemplate[]>([]);
  const labels = copy[language];
  const noteLabels = noteCopy[language];
  const pnl = numeric(profitLoss);
  const noteDate = useMemo(() => {
    const date = openedAt ? new Date(openedAt) : new Date();
    return Number.isNaN(date.getTime()) ? new Date().toISOString().slice(0, 10) : date.toISOString().slice(0, 10);
  }, [openedAt]);
  const activeNote = noteMode === "trade" ? tradeNote : dailyNote;

  useEffect(() => {
    setTradeNote(notes?.trim() === "-" ? "" : notes || "");
  }, [notes]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("inguardy:note-templates");
      const parsed = stored ? JSON.parse(stored) : [];
      setNoteTemplates(Array.isArray(parsed) ? parsed : []);
    } catch {
      setNoteTemplates([]);
    }
  }, []);

  useEffect(() => {
    setDailyNoteLoaded(false);
    setDailyJournal(null);
  }, [noteDate, tradeId]);

  useEffect(() => {
    if (chartTab !== "notes" || noteMode !== "daily" || dailyNoteLoaded) return;
    let cancelled = false;

    async function loadDailyNote() {
      setNoteError("");
      try {
        const response = await fetch(`/api/daily-journal?date=${encodeURIComponent(noteDate)}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || noteLabels.loadError);
        if (!cancelled) {
          const journal = (data.journal || null) as DailyJournalRecord | null;
          setDailyJournal(journal);
          setDailyNote(typeof journal?.endOfDayNotes === "string" ? journal.endOfDayNotes : "");
        }
      } catch {
        if (!cancelled) setNoteError(noteLabels.loadError);
      } finally {
        if (!cancelled) setDailyNoteLoaded(true);
      }
    }

    void loadDailyNote();
    return () => {
      cancelled = true;
    };
  }, [chartTab, dailyNoteLoaded, noteDate, noteLabels.loadError, noteMode]);

  function updateActiveNote(value: string) {
    if (noteMode === "trade") setTradeNote(value);
    else setDailyNote(value);
    setNoteSaved(false);
    setNoteError("");
  }

  function replaceNoteSelection(before: string, after = before, fallback = "text") {
    const editor = noteEditorRef.current;
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = activeNote.slice(start, end) || fallback;
    const next = `${activeNote.slice(0, start)}${before}${selected}${after}${activeNote.slice(end)}`;
    updateActiveNote(next);
    window.requestAnimationFrame(() => {
      editor.focus();
      editor.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  function insertNoteText(value: string) {
    const editor = noteEditorRef.current;
    if (!editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const prefix = start > 0 && !activeNote.slice(0, start).endsWith("\n") ? "\n" : "";
    const next = `${activeNote.slice(0, start)}${prefix}${value}${activeNote.slice(end)}`;
    updateActiveNote(next);
    window.requestAnimationFrame(() => {
      const cursor = start + prefix.length + value.length;
      editor.focus();
      editor.setSelectionRange(cursor, cursor);
    });
  }

  function addNoteLink() {
    const url = window.prompt(language === "fa" ? "آدرس لینک را وارد کنید" : "Enter link URL");
    if (!url) return;
    const editor = noteEditorRef.current;
    const selected = editor ? activeNote.slice(editor.selectionStart, editor.selectionEnd) : "";
    replaceNoteSelection("[", `](${url})`, selected || (language === "fa" ? "عنوان لینک" : "link title"));
  }

  function saveTemplate() {
    const name = templateName.trim();
    const content = templateContent.trim();
    if (!name || !content) return;
    const next = [{ id: `${Date.now()}`, name, content }, ...noteTemplates].slice(0, 8);
    setNoteTemplates(next);
    window.localStorage.setItem("inguardy:note-templates", JSON.stringify(next));
    setTemplateName("");
    setTemplateContent("");
    setShowTemplateForm(false);
  }

  async function saveActiveNote() {
    setNoteSaving(true);
    setNoteSaved(false);
    setNoteError("");
    try {
      if (noteMode === "trade") {
        const response = await fetch(`/api/journal/trades/${tradeId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: tradeNote }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || noteLabels.saveError);
        onNotesSaved?.(tradeNote);
      } else {
        const response = await fetch("/api/daily-journal", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(dailyJournal || {}), date: noteDate, endOfDayNotes: dailyNote }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || noteLabels.saveError);
        setDailyJournal((data.journal || null) as DailyJournalRecord | null);
        const syncPayload = { date: noteDate, endOfDayNotes: dailyNote, savedAt: Date.now() };
        window.localStorage.setItem("inguardy:daily-journal-sync", JSON.stringify(syncPayload));
        if ("BroadcastChannel" in window) {
          const channel = new BroadcastChannel("inguardy:daily-journal-sync");
          channel.postMessage(syncPayload);
          channel.close();
        }
      }
      setNoteSaved(true);
      toast.success(noteLabels.saved);
      window.setTimeout(() => setNoteSaved(false), 2200);
    } catch {
      setNoteError(noteLabels.saveError);
      toast.error(noteLabels.saveError);
    } finally {
      setNoteSaving(false);
    }
  }

  function startVoiceTyping() {
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      window.alert(noteLabels.voiceUnavailable);
      return;
    }
    const recognition = new Recognition();
    recognition.lang = language === "fa" ? "fa-IR" : "en-US";
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) insertNoteText(transcript);
    };
    recognition.onerror = () => setNoteError(noteLabels.voiceUnavailable);
    recognition.start();
  }

  return (
    <section ref={shellRef} id="execution-chart" dir="ltr" className="flex h-full min-h-[620px] scroll-mt-24 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#0F172A]">
      <div className="flex min-h-11 items-end justify-between border-b border-slate-200 px-2 dark:border-slate-800">
        <div className="flex h-full items-end">
          {([
            ["chart", "Chart"],
            ["notes", labels.notes],
            ["pnl", labels.runningPnl],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setChartTab(id)} className={cn("h-11 border-x border-t px-5 text-sm font-semibold transition first:rounded-tl-lg last:rounded-tr-lg", chartTab === id ? "border-slate-200 bg-violet-50 text-violet-800 dark:border-slate-700 dark:bg-violet-500/10 dark:text-violet-200" : "border-transparent text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800")}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {chartTab === "chart" ? (
        <TradeAnalysisChart tradeId={tradeId} symbol={symbol} direction={direction} status={status} entryPrice={entryPrice} exitPrice={exitPrice} stopLoss={stopLoss} takeProfit={takeProfit} openedAt={openedAt} closedAt={closedAt} language={language} />
      ) : chartTab === "notes" ? (
        <div className="flex min-h-[580px] flex-col bg-white dark:bg-[#0b1220]">
          <div className="flex items-center justify-between gap-3 px-5 pt-5">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-slate-950 dark:text-white">{labels.notes}</h3>
              <Info className="h-4 w-4 text-slate-400" />
            </div>
            <button type="button" onClick={() => void saveActiveNote()} disabled={noteSaving || (noteMode === "daily" && !dailyNoteLoaded)} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {noteSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : noteSaved ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
              {noteSaving ? noteLabels.saving : noteSaved ? noteLabels.saved : noteLabels.save}
            </button>
          </div>

          <div className="px-5 pt-2">
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
              <button type="button" onClick={() => setNoteMode("trade")} className={cn("inline-flex h-9 items-center gap-2 px-4 text-xs font-semibold", noteMode === "trade" ? "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200" : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300")}>
                <BarChart3 className="h-3.5 w-3.5" />{noteLabels.tradeNote}
              </button>
              <button type="button" onClick={() => setNoteMode("daily")} className={cn("inline-flex h-9 items-center gap-2 border-s border-slate-200 px-4 text-xs font-semibold dark:border-slate-700", noteMode === "daily" ? "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200" : "bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300")}>
                <CalendarDays className="h-3.5 w-3.5" />{noteLabels.dailyJournal}
              </button>
            </div>
          </div>

          <div className="mt-3 border-y border-slate-200 px-5 py-3 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="me-1 text-sm text-slate-500 dark:text-slate-400">{noteLabels.recentlyUsed}</span>
              {noteTemplates.map((template) => (
                <button key={template.id} type="button" onClick={() => insertNoteText(template.content)} className="h-8 max-w-40 truncate rounded-full border border-violet-200 bg-violet-50 px-3 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">{template.name}</button>
              ))}
              <button type="button" onClick={() => setShowTemplateForm((value) => !value)} className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200 px-3 text-sm font-medium text-violet-700 hover:bg-violet-50 dark:border-slate-700 dark:text-violet-300 dark:hover:bg-violet-500/10">
                <Plus className="h-4 w-4" />{noteLabels.addTemplate}
              </button>
            </div>
            {showTemplateForm ? (
              <div className="mt-3 grid gap-2 rounded-lg border border-violet-200 bg-violet-50/60 p-3 dark:border-violet-500/25 dark:bg-violet-500/10 sm:grid-cols-[160px_1fr_auto]">
                <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder={noteLabels.templateName} className="h-9 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-xs outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-900" />
                <input value={templateContent} onChange={(event) => setTemplateContent(event.target.value)} placeholder={noteLabels.templateContent} className="h-9 min-w-0 rounded-md border border-slate-200 bg-white px-3 text-xs outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-900" />
                <div className="flex gap-2">
                  <button type="button" onClick={saveTemplate} className="h-9 rounded-md bg-violet-600 px-3 text-xs font-semibold text-white">{noteLabels.createTemplate}</button>
                  <button type="button" onClick={() => setShowTemplateForm(false)} className="h-9 rounded-md border border-slate-200 px-3 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">{noteLabels.cancel}</button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex min-h-12 items-center gap-1 overflow-x-auto border-b border-slate-200 px-5 py-2 dark:border-slate-800">
            <button type="button" onClick={startVoiceTyping} className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-800" title="Voice typing"><Mic className="h-4 w-4" /></button>
            <span className="mx-1 h-7 w-px shrink-0 bg-slate-200 dark:bg-slate-700" />
            <select aria-label="Text style" defaultValue="normal" onChange={(event) => { if (event.target.value === "heading") insertNoteText("## "); else if (event.target.value === "quote") insertNoteText("> "); }} className="h-9 shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <option value="normal">Aa</option><option value="heading">Heading</option><option value="quote">Quote</option>
            </select>
            <label className="relative shrink-0"><Type className="pointer-events-none absolute start-2 top-2.5 h-4 w-4 text-slate-500" /><select value={noteFont} onChange={(event) => setNoteFont(event.target.value)} className="h-9 rounded-md border border-slate-200 bg-slate-50 ps-7 pe-2 text-xs text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"><option>Arial</option><option>Inter</option><option>Georgia</option><option>Tahoma</option><option>Courier New</option></select></label>
            <button type="button" onClick={() => setNoteFontSize((value) => Math.max(10, value - 1))} className="grid h-9 w-8 shrink-0 place-items-center text-slate-500">−</button>
            <div className="grid h-9 w-10 shrink-0 place-items-center rounded-md border border-slate-200 text-xs font-semibold dark:border-slate-700">{noteFontSize}</div>
            <button type="button" onClick={() => setNoteFontSize((value) => Math.min(28, value + 1))} className="grid h-9 w-8 shrink-0 place-items-center text-slate-500"><Plus className="h-4 w-4" /></button>
            <span className="mx-1 h-7 w-px shrink-0 bg-slate-200 dark:bg-slate-700" />
            <button type="button" onClick={() => replaceNoteSelection("**")} className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-700 hover:bg-violet-100 hover:text-violet-700 dark:bg-slate-800 dark:text-slate-200" title="Bold"><Bold className="h-4 w-4" /></button>
            <button type="button" onClick={addNoteLink} className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Link"><LinkIcon className="h-4 w-4" /></button>
            <button type="button" onClick={() => replaceNoteSelection("~~")} className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Strikethrough"><Strikethrough className="h-4 w-4" /></button>
            <span className="mx-1 h-7 w-px shrink-0 bg-slate-200 dark:bg-slate-700" />
            <label className="relative grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Text color"><Pilcrow className="h-4 w-4" style={{ color: noteColor }} /><input type="color" value={noteColor} onChange={(event) => setNoteColor(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" /></label>
            <label className="relative grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Highlight"><PaintBucket className="h-4 w-4" /><input type="color" value={noteHighlight} onChange={(event) => setNoteHighlight(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" /></label>
            <button type="button" onClick={() => setNoteAlign((value) => value === "left" ? "center" : value === "center" ? "right" : "left")} className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600 hover:bg-violet-100 dark:bg-slate-800" title="Alignment"><AlignLeft className={cn("h-4 w-4", noteAlign === "center" && "rotate-90", noteAlign === "right" && "rotate-180")} /></button>
            <button type="button" onClick={() => insertNoteText("- ")} className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Add list"><Plus className="h-4 w-4" /></button>
            <span className="ms-auto h-7 w-px shrink-0 bg-slate-200 dark:bg-slate-700" />
            <button type="button" onClick={() => { noteEditorRef.current?.focus(); document.execCommand("undo"); }} className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" title="Undo"><Undo2 className="h-4 w-4" /></button>
            <button type="button" onClick={() => { noteEditorRef.current?.focus(); document.execCommand("redo"); }} className="grid h-9 w-9 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" title="Redo"><Redo2 className="h-4 w-4" /></button>
          </div>

          <div className="relative min-h-0 flex-1">
            <textarea ref={noteEditorRef} value={activeNote} onChange={(event) => updateActiveNote(event.target.value)} placeholder={noteLabels.placeholder} dir={language === "fa" ? "rtl" : "ltr"} className="absolute inset-0 h-full min-h-[300px] w-full resize-none border-0 bg-transparent px-12 py-7 leading-7 outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500" style={{ fontFamily: noteFont, fontSize: noteFontSize, textAlign: noteAlign, color: noteColor, backgroundColor: noteHighlight === "#ffffff" ? undefined : noteHighlight }} />
            {noteMode === "daily" && !dailyNoteLoaded ? <div className="absolute inset-0 grid place-items-center bg-white/75 dark:bg-[#0b1220]/75"><Loader2 className="h-5 w-5 animate-spin text-violet-500" /></div> : null}
          </div>
          {noteError ? <div className="border-t border-red-200 bg-red-50 px-5 py-2 text-xs font-semibold text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{noteError}</div> : null}
        </div>
      ) : (
        <div className="grid min-h-[580px] place-items-center p-8"><div className="w-full max-w-3xl"><div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-slate-200 p-5 dark:border-slate-800"><div className="text-xs text-slate-500">{labels.netResult}</div><div className={cn("mt-2 text-2xl font-bold", (pnl || 0) >= 0 ? "text-emerald-600" : "text-red-500")}>{displaySignedNumber(profitLoss)}</div></div><div className="rounded-xl border border-slate-200 p-5 dark:border-slate-800"><div className="text-xs text-slate-500">{labels.commission}</div><div className="mt-2 text-2xl font-bold text-slate-950 dark:text-white">{displayNumber(commission ?? null, 2)}</div></div><div className="rounded-xl border border-slate-200 p-5 dark:border-slate-800"><div className="text-xs text-slate-500">{labels.swap}</div><div className="mt-2 text-2xl font-bold text-slate-950 dark:text-white">{displayNumber(swap ?? null, 2)}</div></div></div><div className="mt-6 h-44 rounded-xl border border-slate-200 bg-gradient-to-b from-violet-100/80 to-transparent p-5 dark:border-slate-800 dark:from-violet-500/10"><div className="flex h-full items-end"><div className="h-px w-full bg-gradient-to-r from-transparent via-violet-500 to-transparent" /></div></div></div></div>
      )}
    </section>
  );
}
