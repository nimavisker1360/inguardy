"use client";
import {LocalTime} from "@/components/LocalTime";
import {AIUsageIndicator,useAiAccess,refreshCredits} from "@/components/AIUsageIndicator";
import {useLeaveGuard} from "@/components/journal/useLeaveGuard";

import Link from "next/link";
import { SimulationHistory } from "@/components/journal/SimulationHistory";
import { historicalFrameMs, readHistoricalCsv } from "@/lib/historical-csv";
import { ArrowLeftRight, History, Loader2, Play, Plus, Sparkles } from "lucide-react";
import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/lib/language-context";
import { RuleSummary } from "./RuleSummary";
import type { Preview } from "@/server/ai-backtest/broker";
import {
  frames,
  rulesSchema,
  strategySchema,
  type ExtractRequest,
  type Extraction,
  type Rules,
  type Settings,
  type Strategy,
} from "@/lib/ai-backtest/rules";
import { estimatedHours, resolveBrokerSymbol, type ResponseLanguage } from "@/lib/ai-backtest/options";
import { AiBacktestGuide } from "./AiBacktestGuide";
import { BacktestSymbolPicker, ResponseLanguageSelect } from "./BacktestOptions";
import { BacktestResult, type Result, type TradeView } from "./BacktestResult";
import type {Overview} from "@/server/ai-backtest/allowance"
import {frameRange, selectOffer, type Offer } from "@/lib/market-history";
import { DataSettings, type Account } from "./DataSettings";
import { StrategyReview } from "./StrategyReview";
import { button, errorStyle, field, Field, muted, panel, primary, type Translate } from "./ui";

const endpoint = "/api/backtest/ai";
type Summary = {
  id: string;
  kind: "extract" | "run" | "explain";
  status: string;
  stage: string | null;
  error: string | null;
  attempt: number;
  createdAt: string;
};
type HistoryRow = Summary & {
  symbol: string;
  timeframe: string;
  updatedAt: string;
  source?: string;
  days?: number;
};
type Detail = Summary & {
  draft?: ExtractRequest;
  extraction?: Extraction | null;
  extractionId?: string;
  rules?: Rules;
  result?: Result;
  parentId?: string;
  explanation?: string | { text: string; experiment: "target" | "london" | "none" };
  responseLanguage?: ResponseLanguage;
};

function todayOffset(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}
function initialSettings(accounts: Account[]): Settings {
  const account = accounts[0];
  return {
    market: "forex",
    symbol: resolveBrokerSymbol(
      { symbol: "EURUSD" },
      account?.symbolSpecifications.map((item) => item.symbol) ?? [],
    ),
    timeframe: "M5",
    startDate: todayOffset(14),
    endDate: todayOffset(1),
    outOfSample: null,
    dataSource: account ? { kind: "mt5", accountId: account.id } : { kind: "csv", filename: "", offsetMinutes: 0 },
    initialCapital: 10000,
    accountCurrency: account?.currency || "USD",
    quoteToAccountRate: null,
    spreadMode: account ? "historical" : "fixed",
    priceBasis: account ? "bid" : "mid",
    commission: 0,
    spread: 0,
    slippage: 0,
    instrument: null,
    marketClosures: [],
    customMarketHours: null,
  };
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null)
    throw new Error(data?.message || "The backtest request could not be completed.");
  return data as T;
}

function active(job: Summary) {
  return job.status === "queued" || job.status === "running";
}

function conditionCopy({
  name,
  indicators,
  longEntry,
  shortEntry,
  exitRules,
  stopLoss,
  takeProfit,
  positionSizing,
  timezone,
  session,
  maxTradesPerDay,
  allowSameOpenReentry,
}: Strategy) {
  return {
    name,
    indicators,
    longEntry,
    shortEntry,
    exitRules,
    stopLoss,
    takeProfit,
    positionSizing,
    timezone,
    session,
    maxTradesPerDay,
    allowSameOpenReentry,
  };
}

function settingsCopy(rules: Rules): Settings {
  const {
    market,
    symbol,
    timeframe,
    dataSource,
    startDate,
    endDate,
    outOfSample,
    initialCapital,
    accountCurrency,
    priceBasis,
    quoteToAccountRate,
    instrument,
    commission,
    spread,
    slippage,
    customMarketHours,
    marketClosures,
  } = rules;
  return {
    marginPerLot: rules.marginPerLot,
    swap: rules.swap,
    commissionSource: rules.commissionSource,
    spreadMode: rules.spreadMode,
    validation: rules.validation,
    calendarMode: rules.calendarMode,
    extraHours: rules.extraHours,
    market,
    symbol,
    timeframe,
    dataSource,
    startDate,
    endDate,
    outOfSample,
    initialCapital,
    accountCurrency,
    priceBasis,
    quoteToAccountRate,
    instrument,
    commission,
    spread,
    slippage,
    customMarketHours,
    marketClosures,
  };
}

function statusLabel(job: Summary, tx: Translate) {
  const states: Record<string, string> = {
    queued: tx("در صف اجرا", "Queued"),
    running: tx("در حال اجرا", "Running"),
    completed: tx("تکمیل شد", "Completed"),
    failed: tx("ناموفق", "Failed"),
    cancelled: tx("لغوشده", "Cancelled"),
    extracting_rules: tx("در حال استخراج قوانین", "Extracting rules"),
    checking_history: tx("دریافت و بررسی پوشش تاریخچه", "Checking historical data"),
    simulating: tx("شبیه‌سازی و محاسبهٔ گزارش", "Simulating and calculating the report"),
    explaining_result: tx("در حال توضیح نتیجه", "Explaining the result"),
  };
  if (job.kind === "extract" && job.status === "completed") return tx("قوانین استخراج شد", "Rules extracted");
  const [stage, progress] = job.stage?.split(" ") ?? [];
  Object.assign(states, {
    simulating: tx("شبیه‌سازی معاملات", "Simulating trades"),
    connecting: tx("بررسی منبع", "Checking data source"),
    downloading: tx("قطعهٔ تاریخچه", "Downloading chunk"),
    retrying: "Retry",
    validating: tx("اعتبارسنجی کندل‌ها", "Validating candles"),
    indicators: tx("محاسبه اندیکاتورها و معاملات", "Calculating indicators"),
    checking_minutes: tx("کنترل کندل‌های یک‌دقیقه‌ای", "Checking M1 sequence"),
    saving: tx("ذخیره گزارش", "Generating performance report"),
    validation: tx("اعتبارسنجی استراتژی", "Validating strategy"),
  });
  return [states[stage ?? job.status] ?? job.status, progress].filter(Boolean).join(" ");
}

function TaskStatus({
  job,
  tx,
  onChange,
  pending,
}: {
  job: Summary;
  tx: Translate;
  onChange: (job: Summary, action: "retry" | "cancel") => void;
  pending: boolean;
}) {
  const allowed=useAiAccess(true, job.kind === "explain" ? "Backtest Report" : "AI Backtest");
  return (
    <div role="status" className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-sm font-semibold">
          {active(job) && <Loader2 size={16} className="animate-spin text-violet-500" />}
          {statusLabel(job, tx)}
        </span>
        {active(job) && (
          <button type="button" className={button} disabled={pending} onClick={() => onChange(job, "cancel")}>
            {tx("لغو", "Cancel")}
          </button>
        )}
        {["failed", "cancelled"].includes(job.status) && job.attempt < 3 && (
          <button type="button" className={button} disabled={pending||(job.kind!=="run"&&!allowed)} onClick={() => onChange(job, "retry")}>
            {tx("تلاش دوباره", "Retry")}
          </button>
        )}
      </div>
      {job.error && (
        <p className={errorStyle} dir="auto">
          {job.error}
        </p>
      )}
    </div>
  );
}

export function AiBacktestWorkspace({
  playbooks,
  offers,
  accounts,
}: {
  playbooks: { id: string; name: string }[];
  offers: Offer[];
  accounts: Account[];
}) {
  const { language } = useLanguage();
  const tx: Translate = useCallback((fa, en) => (language === "fa" ? fa : en), [language]);
  const [balance,setBalance]=useState<Overview>()
  const [settings, setSettings] = useState<Settings>(() =>
    offers.length ? selectOffer(initialSettings(accounts), offers[0]) : initialSettings(accounts),
  );
  const allowed=useAiAccess(true, "AI Backtest");
  const canExplain=useAiAccess(true, "Backtest Report");
  const [dirty,setDirty]=useState(false);
  const discard=tx("تغییرات ذخیره نشده رها شوند؟","Discard unsaved changes to this backtest?");
  useLeaveGuard(dirty,discard);
  const [text, setText] = useState("");
  const [playbookId, setPlaybookId] = useState("");
  const [replyLanguage, setReplyLanguage] = useState<ResponseLanguage>("auto");
  const [previousAnswers, setPreviousAnswers] = useState<ExtractRequest["answers"]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [draft, setDraft] = useState<{ id: string; extraction: Extraction } | null>(null);
  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [reuseId, setReuseId] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [version, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const actionLock = useRef(false);
  const initialized = useRef<string | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<"form" | "result">("form");
  const [evaluation, setEvaluation] = useState(false);
  const [sort, setSort] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [tradeView, setTradeView] = useState<TradeView | null>(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const tradeAbort = useRef<AbortController | null>(null);
  const [comparison, setComparison] = useState<Detail | null>(null);
  const [loadedBook, setLoadedBook] = useState<{
    version: number;
    blocked?: boolean;
    risk: number | null;
    rr: number | null;
    name: string;
    extractionId?: string;
  }>();
  const [loadingBook, setLoadingBook] = useState(false);
  const loadController = useRef<AbortController | null>(null);
  const choosePlaybook = useCallback(
    (id: string) => {
      loadController.current?.abort();
      setPlaybookId(id);
      setApproved(false);
      setPreviousAnswers([]);
      setAnswers({});
      setDraft(null);
      setStrategy(null);
      setLoadedBook(undefined);
      setText("");
      setError("");
      setLoadingBook(!!id);
      if (!id) return;
      const c = new AbortController();
      loadController.current = c;
      void api<{
        version: number;
        name: string;
        risk: number | null;
        rr: number | null;
        market: Settings["market"];
        symbol: string;
        timeframe?: Settings["timeframe"];
        extractionId?: string;
        extraction?: Extraction;
        blocked?: boolean;
      }>("/api/journal/playbooks/ai", {
        method: "POST",
        signal: c.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "load", id }),
      })
        .then((book) => {
          if (c.signal.aborted) return;
          setLoadedBook(book);
          const profile = offers.find(
            (o) => o.symbol === book.symbol && (!book.timeframe || o.frames.some((f) => f === book.timeframe)),
          );
          const base = initialSettings([]);
          const next = profile
            ? selectOffer(base, profile, book.timeframe)
            : {
                ...base,
                market: book.market,
                symbol: book.symbol,
                timeframe: book.timeframe || base.timeframe,
                customMarketHours: book.market === "other" ? estimatedHours(book.symbol) : null,
              };
          setSettings({ ...next, ...book.extraction?.statedPeriod });
          setReuseId(null);
          setFile(null);
          setAuthorized(false);
          if (book.extractionId && book.extraction) {
            const parsed = strategySchema.parse(conditionCopy(book.extraction as Strategy));
            setDraft({ id: book.extractionId, extraction: book.extraction });
            setStrategy(parsed);
          }
        })
        .catch((e) => {
          if (!c.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!c.signal.aborted) setLoadingBook(false);
        });
    },
    [offers],
  );
  const [explanationId, setExplanationId] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<Detail | null>(null);
  const resultsTop = useRef<HTMLDivElement>(null);
  const src = settings.dataSource;
  const baseOffer =
    src.kind === "inguardy"
      ? offers.find((o) => o.symbol === settings.symbol && o.provider === src.provider)
      : undefined;
  const offer=useMemo(()=>baseOffer?{...baseOffer,...frameRange(baseOffer,settings.timeframe)}:undefined,[baseOffer,settings.timeframe])
  const [availability, setAvailability] = useState<{
    state: string;
    ready: boolean;
    count?: number;
    missing?: number;
    canFetch?: boolean;
  } | null>(null);
  useEffect(() => {
    setAvailability(null);
    if (!offer || view !== "form") return;
    if (!settings.startDate || !settings.endDate) {
      setAvailability({ state: "Choose a date range", ready: false });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api<NonNullable<typeof availability>>(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "market", data: settings }),
      })
        .then((v) => {
          if (!controller.signal.aborted) setAvailability(v);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setAvailability({ ready: false, state: e.message });
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [settings, offer, view]);
  const accountId = settings.dataSource.kind === "mt5" ? settings.dataSource.accountId : null;
  const selectedAccount = accounts.find((account) => account.id === accountId);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [offline, setOffline] = useState("");
  const [probe, setProbe] = useState(0);
  const [csvCheck, setCsvCheck] = useState<{ count: number; range?:string; error?: string } | null>(null);
  const [catalog, setCatalog] = useState<string[]>([]);
  const { symbol, timeframe, market, startDate } = settings;
  const offset = settings.dataSource.kind === "csv" ? settings.dataSource.offsetMinutes : null;
  const endDate = settings.endDate;
  useEffect(() => {
    setCsvCheck(null);
    if (offset === null || !file) return;
    if (file.size > 3000000) {
      setCsvCheck({ count: 0, error: "CSV exceeds 3 MB." });
      return;
    }
    let current = true;
    void readHistoricalCsv(file, timeframe, { utcOffsetMinutes: offset, maxCandles: 32000 })
      .then((candles) => {
        if (!current) return;
        const start = Date.parse(startDate),
          end = Date.parse(endDate) + 86400000;
        const bars = candles.filter(
          (bar) => Date.parse(bar.time) >= start && Date.parse(bar.time) + historicalFrameMs[timeframe] <= end,
        );
        setCsvCheck({
          range:candles.length?candles[0].time.slice(0,10)+" → "+candles.at(-1)!.time.slice(0,10):undefined,
          count: bars.length,
          error: bars.length < 2 ? "Select dates with at least two complete candles." : undefined,
        });
      })
      .catch((error) => {
        if (current) setCsvCheck({ count: 0, error: error.message });
      });
    return () => {
      current = false;
    };
  }, [offset, file, timeframe, startDate, endDate]);
  useEffect(() => {
    setCatalog([]);
  }, [accountId]);
  useEffect(() => {
    setPreview(null);
    setOffline("");
    if (view !== "form" || !accountId || !symbol || !startDate) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api<Preview>(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "probe",
          data: { accountId, symbol, market, timeframe, start: startDate },
        }),
      })
        .then((result) => {
          if (controller.signal.aborted) return;
          setPreview(result);
          setCatalog(result.symbols);
          const spec = result.spec;
          if (!spec) return;
          setApproved(false);
          setSettings((cur) => ({
            ...cur,
            accountCurrency: spec.accountCurrency,
            ...(cur.commissionSource !== "manual" && result.commission !== null
              ? { commission: result.commission, commissionSource: "history" as const }
              : {}),
            ...(spec.sessions && cur.calendarMode !== "manual"
              ? {
                  calendarMode: "broker" as const,
                  customMarketHours: spec.sessions[0],
                  extraHours: spec.sessions.slice(1),
                }
              : {}),
          }));
        })
        .catch((err) => {
          if (!controller.signal.aborted) setOffline(err.message);
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [view, accountId, symbol, market, timeframe, startDate, probe]);

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    const result = await api<{ jobs: HistoryRow[];balance:Overview }>(endpoint, { signal });
    setBalance(result.balance);
    setHistory(result.jobs);
  }, []);

  useEffect(() => {
    const restore = () => {
      const params = new URL(window.location.href).searchParams;
      const fromPlaybook = params.get("playbookId");
      if (!params.has("job") && fromPlaybook && playbooks.some((book) => book.id === fromPlaybook)) {
        choosePlaybook(fromPlaybook);
      }
      setSelectedId(params.get("job"));
      setView(params.get("job") ? "result" : "form");
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => {
      loadController.current?.abort();
      window.removeEventListener("popstate", restore);
      tradeAbort.current?.abort();
    };
  }, [playbooks, choosePlaybook]);

  useEffect(() => {
    const controller = new AbortController();
    void loadHistory(controller.signal).catch((cause) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, [loadHistory, version]);
  useEffect(()=>{
    if(!balance?.next)return
    const timer=setTimeout(()=>void loadHistory().catch(()=>{}),Math.max(1000,Date.parse(balance.next)-Date.now()+1000))
    return ()=>clearTimeout(timer)
  },[balance?.next,loadHistory])

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const check = async () => {
      try {
        const query = new URLSearchParams({ page: String(page), sort, filter });
        if (evaluation) query.set("segment", "evaluation");
        const job = await api<Detail>(`${endpoint}/${selectedId}?${query}`, { signal: controller.signal });
        setDetail(job);if(job.kind==="extract"&&!active(job))refreshCredits()
        if (job.kind === "run" && initialized.current !== job.id) {
          initialized.current = job.id;
          setReplyLanguage(job.responseLanguage ?? "auto");
        }
        if (active(job)) {
          timer = window.setTimeout(() => void check(), 1800);
          return;
        }
        void loadHistory(controller.signal).catch(() => {});
        if (job.draft && initialized.current !== `${job.id}:${job.attempt}`) {
          initialized.current = `${job.id}:${job.attempt}`;
          const request = job.draft;
          setView("form");
          setSettings((current) =>
            current.symbol === request.source.symbol && current.market === request.source.market
              ? { ...current, ...request.source }
              : {
                  ...current,
                  ...request.source,
                  customMarketHours:
                    request.source.market === "other" ? estimatedHours(request.source.symbol) : null,
                  extraHours: [],
                  calendarMode: "estimated",
                  instrument: null,
                },
          );
          setText(request.text);
          setPlaybookId(request.playbookId ?? "");
          setReplyLanguage(request.language);
          setPreviousAnswers(request.answers);
          setAnswers({});
          setApproved(false);
          if (job.extraction) {
            setDraft({ id: job.id, extraction: job.extraction });
            const parsed = strategySchema.safeParse(conditionCopy(job.extraction as Strategy));
            setStrategy(
              parsed.success &&
                !job.extraction.unresolvedQuestions.length &&
                !job.extraction.unsupportedConcepts.length
                ? parsed.data
                : null,
            );
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [selectedId, page, evaluation, version, loadHistory, sort, filter]);

  useEffect(() => {
    if (!explanationId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const check = async () => {
      try {
        const job = await api<Detail>(`${endpoint}/${explanationId}`, { signal: controller.signal });
        setExplanation(job);if(!active(job))refreshCredits()
        if (active(job)) timer = window.setTimeout(() => void check(), 1800);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [explanationId, version]);

  function navigate(id: string | null, nextView: "form" | "result") {
    setDirty(false);
    setSelectedId(id);
    loadController.current?.abort();
    setLoadingBook(false);
    setLoadedBook(undefined);
    setComparison(null);
    setDetail(null);
    setFilter("");
    setSort("");
    setView(nextView);
    setPage(0);
    setEvaluation(false);
    tradeAbort.current?.abort();
    setTradeView(null);
    setTradeLoading(false);
    setExplanation(null);
    setExplanationId(null);
    initialized.current = null;
    const url = new URL(window.location.href);
    if (!id) url.searchParams.delete("playbookId");
    if (id) url.searchParams.set("job", id);
    else url.searchParams.delete("job");
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  }

  useEffect(() => {
    const parent = detail?.parentId;
    if (!parent || !detail.result) return;
    const controller = new AbortController();
    void api<Detail>(endpoint + "/" + parent, { signal: controller.signal })
      .then(setComparison)
      .catch(() => {});
    return () => controller.abort();
  }, [detail?.id, detail?.parentId, detail?.result]);

  function branch(variant: string,frame?:string) {
    if (!detail?.result) return;
    withAction(async () => {
      const job = await submit(frame?{action:"compare",frame,runId:detail.id}:{ action: "branch", variant, runId: detail.id });

      navigate(job.id, "result");
      setDetail(job);
      refresh((v) => v + 1);
    });
  }

  function withAction(work: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setPending(true);
    setError("");
    void work()
      .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => {
        actionLock.current = false;
        setPending(false);
      });
  }

  async function submit(action: object) {
    return (
      await api<{ job: Summary }>(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      })
    ).job;
  }

  function parse(includeAnswers: boolean) {
    withAction(async () => {
      const additions = includeAnswers
        ? (draft?.extraction.unresolvedQuestions ?? []).map((question, index) => ({
            question: question.prompt,
            answer: answers[index]?.trim() ?? "",
          }))
        : [];
      const combined = new Map(
        [...previousAnswers, ...additions].filter((item) => item.answer).map((item) => [item.question, item]),
      );
      const job = await submit({
        action: "extract",
        data: {
          text,
          playbookId: playbookId || null,
          source: { market: settings.market, symbol: settings.symbol.trim(), timeframe: settings.timeframe },
          language: replyLanguage,
          answers: [...combined.values()].slice(-12),
        },
      });
      setDraft(null);
      setStrategy(null);
      setApproved(false);
      navigate(job.id, "form");
      setDetail(job);
      refresh((current) => current + 1);
    });
  }

  function renderRun() {
    if (!draft || !strategy) return;
    const current = strategy;
    withAction(async () => {
      let csv: string | null = null;
      if (settings.dataSource.kind === "csv") {
        if (!authorized || (!file && !reuseId))
          throw new Error(
            tx("فایل تاریخچه و اجازهٔ استفاده را بررسی کنید.", "Attach an authorized historical file."),
          );
        if (file) {
          if (file.size > 3_000_000)
            throw new Error(tx("حجم فایل حداکثر ۳ مگابایت است.", "Choose a file of up to 3 MB."));
          const bytes = new Uint8Array(await file.arrayBuffer());
          const encoding =
            bytes[0] === 255 && bytes[1] === 254
              ? "utf-16le"
              : bytes[0] === 254 && bytes[1] === 255
                ? "utf-16be"
                : "utf-8";
          csv = new TextDecoder(encoding).decode(bytes);
        }
      }
      const job = await submit({
        action: "run",
        data: {
          extractionId: draft.id,
          settings: { ...settings, symbol: settings.symbol.trim() },
          strategy: current,
          csv,
          reuseRunId: reuseId,
          responseLanguage: replyLanguage,
          approved,
        },
      });
      navigate(job.id, "result");
      setDetail(job);
      refresh((value) => value + 1);
      resultsTop.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  function editRun() {
    if (!detail?.rules || !detail.extractionId) return;
    const { rules, extractionId, id } = detail;
    withAction(async () => {
      const origin = await api<Detail>(`${endpoint}/${extractionId}`);
      if (!origin.extraction || !origin.draft) throw new Error("The original rule extraction is unavailable.");
      setSettings(settingsCopy(rules));
      setText(origin.draft.text);
      setPlaybookId(origin.draft.playbookId ?? "");
      setReplyLanguage(detail.responseLanguage ?? origin.draft.language);
      setPreviousAnswers(origin.draft.answers);
      setAnswers({});
      setDraft({ id: extractionId, extraction: origin.extraction });
      setStrategy(conditionCopy(rules));
      setApproved(false);
      setAuthorized(false);
      setFile(null);
      setReuseId(rules.dataSource.kind === "csv" ? id : null);
      setView("form");
      resultsTop.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  function newDraft() {
    if(dirty&&!confirm(discard))return;
    navigate(null, "form");
    setSettings(offers.length ? selectOffer(initialSettings(accounts), offers[0]) : initialSettings(accounts));
    setText("");
    setPlaybookId("");
    setReplyLanguage("auto");
    setPreviousAnswers([]);
    setAnswers({});
    setDraft(null);
    setStrategy(null);
    setApproved(false);
    setAuthorized(false);
    setFile(null);
    setReuseId(null);
    setError("");
  }

  function changeSelected(job: Summary, action: "cancel" | "retry") {
    withAction(async () => {
      await api(`${endpoint}/${job.id}?action=${action}`, { method: "PATCH" });
      refresh((value) => value + 1);
    });
  }

  function clearTrade() {
    tradeAbort.current?.abort();
    setTradeView(null);
    setTradeLoading(false);
  }
  function showTrade(index: number) {
    tradeAbort.current?.abort();
    const controller = new AbortController();
    tradeAbort.current = controller;
    setTradeLoading(true);
    setError("");
    void api<TradeView>(`${endpoint}/${selectedId}?trade=${index}${evaluation ? "&segment=evaluation" : ""}`, {
      signal: controller.signal,
    })
      .then(setTradeView)
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setTradeLoading(false);
      });
  }

  const questions = draft?.extraction.unresolvedQuestions ?? [];
  const unsupported = draft?.extraction.unsupportedConcepts ?? [];
  const statedPeriod = draft?.extraction.statedPeriod;
  const extracting = detail?.kind === "extract" && active(detail);
  const showForm = view === "form" || (detail?.kind === "extract" && !active(detail));
  const applySettings = (change: Settings) => {
    const next = change.dataSource.kind === "mt5" ? change.dataSource.accountId : null;
    if (
      change.market !== settings.market ||
      change.symbol !== settings.symbol ||
      change.timeframe !== settings.timeframe
    )
      alterDescription();
    if (change.dataSource.kind !== settings.dataSource.kind) {
      setFile(null);
      setReuseId(null);
      setAuthorized(false);
      if (
        change.market !== settings.market ||
        change.symbol !== settings.symbol ||
        change.timeframe !== settings.timeframe
      )
        alterDescription();
    }
    if (change.dataSource.kind !== "inguardy" && (next !== accountId || settings.dataSource.kind === "inguardy")) {
      setFile(null);
      setReuseId(null);
      setAuthorized(false);
      change = {
        ...change,
        commission: 0,
        spread: 0,
        slippage: 0,
        marketClosures: [],
        commissionSource: undefined,
        spreadMode: next ? "historical" : "fixed",
        swap: null,
        marginPerLot: null,
        instrument: null,
        quoteToAccountRate: null,
        calendarMode: "estimated",
        extraHours: [],
        customMarketHours: change.market === "other" ? estimatedHours(change.symbol) : null,
      };
    }
    setSettings(change);
    setApproved(false);
  };
  const alterDescription = () => {
    setStrategy(null);
    setDraft(null);
    setApproved(false);
    setPreviousAnswers([]);
    setAnswers({});
  };
  function changeInstrument(symbol: string, market: Settings["market"]) {
    if (symbol === settings.symbol && market === settings.market) return;
    applySettings({
      ...settings,
      dataSource:
        settings.dataSource.kind === "csv" ? { ...settings.dataSource, filename: "" } : settings.dataSource,
      symbol,
      market,
      customMarketHours: market === "other" ? estimatedHours(symbol) : null,
      extraHours: [],
      calendarMode: "estimated",
      instrument: null,
      quoteToAccountRate: null,
      commission: 0,
      commissionSource: undefined,
      marginPerLot: null,
      swap: null,
    });
    setReuseId(null);
    setFile(null);
    setAuthorized(false);
    alterDescription();
  }

  const review =
    strategy &&
    draft &&
    rulesSchema.safeParse({
      ...settings,
      ...strategy,
      schemaVersion: 1,
      originalText: "review",
      detectedLanguage: draft.extraction.detectedLanguage,
      entryTiming: "nextOpenAfterClose",
      orderType: "market",
      maxConcurrentPositions: 1,
      assumptions: draft.extraction.assumptions,
      unresolvedQuestions: [],
      unsupportedConcepts: [],
    });
  const currency = accountId ? preview?.spec?.profitCurrency : settings.instrument?.quoteCurrency;
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1;
  const timings = history
    .filter(
      (h) =>
        h.kind === "run" &&
        h.status === "completed" &&
        h.source === settings.dataSource.kind &&
        h.timeframe === timeframe &&
        h.symbol === symbol &&
        h.days === days,
    )
    .slice(0, 5)
    .map((h) => Date.parse(h.updatedAt) - Date.parse(h.createdAt))
    .sort((a, b) => a - b);
  const estimate = timings.length ? Math.ceil(timings[Math.floor(timings.length / 2)] / 1000) + " s" : "N/A";
  const dataStatus = !availability
    ? tx("بررسی داده", "Checking availability")
    : availability.state === "Provider Limit Reached"
      ? availability.state
      : availability.canFetch && availability.missing
        ? "Download on run"
        : availability.ready
          ? "Available · Verified"
          : availability.missing
            ? availability.count
              ? "Partially available"
              : "Insufficient data"
            : availability.state === "No open sessions"
              ? "Insufficient data"
              : availability.state;
  const blocked = !balance?tx("در حال دریافت سهمیه","Checking allowance"):balance.remaining===0?tx("سهمیهٔ ۲۴ ساعت اخیر پر است.","Rolling 24-hour run allowance reached."):
    src.kind === "inguardy" &&
    offer &&
    offer.provider !== "twelve" &&
    (settings.startDate < offer.first || settings.endDate > offer.last)
      ? "Choose dates inside the available source range."
      : src.kind === "inguardy" && (!offer || !availability?.ready)
        ? !offer
          ? "Unsupported instrument"
          : dataStatus
        : file && settings.dataSource.kind === "csv" && (!csvCheck || csvCheck.error)
          ? csvCheck?.error || tx("اعتبارسنجی فایل", "Validating file")
          : !strategy
            ? tx("ابتدا قوانین را تحلیل و بررسی کنید.", "Analyze and review your strategy first.")
            : accountId && !preview
              ? offline || tx("در انتظار پاسخ MT5", "Waiting for MT5 history check.")
              : accountId && preview?.spec && !preview.last
                ? tx("تاریخچهٔ بسته در دسترس نیست.", "No closed MT5 history available.")
                : accountId && preview?.problem
                  ? preview.problem
                  : settings.dataSource.kind === "csv" && ((!file && !reuseId) || !authorized)
                    ? tx(
                        "فایل تاریخچه را انتخاب و مجوز استفاده را تأیید کنید.",
                        "Attach the CSV and confirm permission to use it.",
                      )
                    : currency && currency !== settings.accountCurrency && !settings.quoteToAccountRate
                      ? "Enter a fixed conversion rate."
                      : review && !review.success
                        ? review.error.issues
                            .slice(0, 3)
                            .map((e) => e.path.join(".") + " · " + e.message)
                            .join(" / ")
                        : !approved
                          ? tx("قوانین و فرض‌های هزینه را تأیید کنید.", "Confirm the rules and cost assumptions.")
                          : pending
                            ? tx("در حال ارسال", "Submitting")
                            : "";
  const step = detail?.result && !showForm ? 4 : !showForm || approved ? 3 : draft ? 2 : 1;
  return (
    <div
      dir={language === "fa" ? "rtl" : "ltr"}
      className="mx-auto w-full max-w-[1500px] space-y-4 pb-8 text-slate-900 dark:text-slate-100"
    >
      <header
        ref={resultsTop}
        className={`${panel} flex scroll-mt-4 flex-wrap items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-violet-100 p-2.5 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
            <Sparkles size={21} />
          </div>
          <div>
            <h1 className="text-lg font-semibold">{tx("بکتست هوشمند", "AI Backtest")}</h1>
            <p className={muted}>
              {tx(
                "قوانین استراتژی را بازبینی کنید و روی تاریخچهٔ واقعی آزمایش کنید.",
                "Review your strategy rules and test them on historical market data.",
              )}
            </p>
          </div>
        </div>
        <Link className={button} href={offer ? "/dashboard/backtest/history" : "/dashboard/backtest"}>
          <ArrowLeftRight size={16} />
          Market Replay
        </Link>
      </header>
      <ol className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[
          tx("شرح استراتژی", "Describe strategy"),
          tx("بازبینی", "Review rules"),
          tx("اجرا", "Run backtest"),
          tx("نتایج و تحلیل", "Results & AI"),
        ].map((label, i) => (
          <li
            key={i}
            aria-current={step === i + 1 ? "step" : undefined}
            className={
              step === i + 1
                ? "rounded-xl bg-violet-600 p-3 font-semibold text-white"
                : "rounded-xl bg-slate-100 p-3 dark:bg-slate-900"
            }
          >
            {i + 1} · {label}
          </li>
        ))}
      </ol>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_240px]">
        <main className="min-w-0 space-y-4">
          <AIUsageIndicator feature={showForm ? "AI Backtest" : "Backtest Report"} backtest/>
          {balance&&showForm&&<section className={panel+" space-y-3"} aria-label="Run overview">
            <div className="flex flex-wrap items-center justify-between gap-2">
             <h2 className="font-semibold">{tx("پیش از اجرا","Before you run")}</h2>
             <span className="text-sm">{balance.advanced?"Advanced":balance.mode==="basic"?"Standard":"Current plan"} · {balance.years?balance.years+"y max · ":""}UTC</span>
            </div>
            <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[
              [tx("بک‌تست باقی‌مانده","Remaining backtests"),(balance.remaining??"∞")+" / "+(balance.limit??"∞")+" · 24h"],
              [tx("اعتبار لازم","AI credits required"),tx("موتور ۰ · تحلیل "+balance.extract+" · گزارش "+balance.explain,"Engine 0 · Parse "+balance.extract+" · Report "+balance.explain)],
              [tx("زمان تخمینی پردازش","Estimated processing time"),estimate==="N/A"?(settings.validation?"~15–120 s":src.kind==="mt5"?"~10–90 s":"~3–30 s"):estimate+" · median"],
              [tx("منبع داده","Data source"),offer?.description??(src.kind==="mt5"?"MT5 · "+(selectedAccount?.name??""):"CSV · user file")],
              [tx("بازه موجود","Available historical range"),offer&&offer.provider!=="twelve"?offer.first+" → "+offer.last:src.kind==="csv"?csvCheck?.range??"Select file":preview?.first&&preview.last?preview.first.slice(0,10)+" → "+preview.last.slice(0,10):"Unverified"],
              [tx("تایم‌فریم‌ها","Available timeframes"),offer?offer.frames.join(" · "):timeframe+" · "+(csvCheck?.count||preview?.last?"selected":"unverified")],
            ].map(([label,value])=><div key={label} className="min-w-0 rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><dt className={muted}>{label}</dt><dd className="mt-1 break-words font-medium tabular-nums" dir="auto">{value}</dd></div>)}
            </dl>
            <p className={muted}>{tx("بازه تضمین پیوستگی نیست. شکاف‌ها بررسی می‌شوند. هر اجرای جدید یک سهمیه دارد. زمان صف جداست.","Coverage can contain gaps. Each new simulation uses one run. Estimates exclude queue time.")} {balance.next&&<span> · {tx("آزادسازی بعدی","Next slot")} <LocalTime value={balance.next}/></span>}</p>
            {offer&&<p className={muted+" break-all"}>{offer.credit} · {dataStatus}</p>}
          </section>}
          {balance&&!showForm&&detail?.rules&&<div className={panel+" text-sm break-words"}><b>{tx("بک‌تست باقی‌مانده","Remaining backtests")} · {balance.remaining??"∞"}</b> · {detail.rules.symbol} {detail.rules.timeframe} · {detail.rules.dataSource.kind} · {detail.rules.startDate} → {detail.rules.endDate} UTC · {tx("موتور ۰ اعتبار، گزارش هوشمند","Engine 0 AI credits · AI report")} {balance.explain} · {detail.result?.elapsedMs?Math.ceil(detail.result.elapsedMs/1000)+" s (last run)":"~3–30 s"}</div>}
          {error && (
            <p className={errorStyle} role="alert" dir="auto">
              {error}
            </p>
          )}
          {showForm && (
            <>
              <section id="describe" className={`${panel} space-y-4`}>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold">{tx("استراتژی و بازار", "Strategy and market")}</h2>
                  <span className={muted}>
                    {strategy
                      ? tx("آمادهٔ بازبینی", "Ready for review")
                      : questions.length
                        ? tx("نیاز به توضیح", "Needs clarification")
                        : tx("پیش‌نویس", "Draft")}
                  </span>
                </div>
                <AiBacktestGuide />
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={!!offer && !offers.some((o) => o.symbol === "XAUUSD" && o.frames.includes("M5"))}
                    className={button}
                    onClick={() => {
                      const gold = offers.find((o) => o.symbol === "XAUUSD" && o.frames.includes("M5"));
                      if (offer && gold) applySettings(selectOffer(settings, gold));
                      else changeInstrument("XAUUSD", "other");
                      setSettings((cur) => ({ ...cur, timeframe: "M5" }));
                      alterDescription();
                      setPlaybookId("");
                      setText(
                        tx(
                          "روی XAUUSD در M5 با کراس صعودی EMA 9 و EMA 21 روی کندل بسته در ابتدای کندل بعد خرید کن. حد ضرر ۳ و حد سود ۶ واحد قیمت از ورود، حجم ثابت ۰.۱ لات، ورود فقط ۰۸ تا ۱۶ لندن، حداکثر یک پوزیشن. خارج سشن تا حد سود یا ضرر نگه دار.",
                          "XAUUSD M5. Buy at next open after EMA 9 crosses above EMA 21 on close. Stop 3 and target 6 price units from fill. Fixed 0.10 lots. Enter only 08:00–16:00 Europe/London. Hold after hours. Ignore signals while open.",
                        ),
                      );
                    }}
                  >
                    XAUUSD · EMA 9/21
                  </button>
                  <button
                    className={button}
                    onClick={() => {
                      alterDescription();
                      setPlaybookId("");
                      setText(
                        "Buy 0.1 lot at the next open after RSI 14 crosses above 30 on close. Stop 2 ATR(14), target 2R. Ignore signals while open.",
                      );
                    }}
                  >
                    RSI · ATR
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {playbooks.length > 0 && (
                    <Field wide label={tx("انتخاب از Strategy / Playbook", "Strategy / Playbook")}>
                      <select
                        className={field}
                        value={playbookId}
                        onChange={(event) => {
                          choosePlaybook(event.target.value);
                        }}
                      >
                        <option value="">{tx("نوشتن استراتژی جدید", "Write a new strategy")}</option>
                        {playbooks.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  {loadedBook && (
                    <div className="sm:col-span-2 space-y-2 rounded-lg border border-blue-400 p-3 text-sm">
                      <strong>
                        {loadedBook.name} · v{loadedBook.version}
                      </strong>{" "}
                      {loadedBook.risk != null && " · Risk " + loadedBook.risk + "%"}{" "}
                      {loadedBook.rr != null && " · R:R 1 : " + loadedBook.rr}
                      <p>
                        {loadedBook.blocked
                          ? "This Playbook needs clarification before testing."
                          : loadedBook.extractionId && draft?.id === loadedBook.extractionId
                            ? "Saved rules loaded. Review the dates, rules and costs below."
                            : "Review the symbol and timeframe before analysis."}
                      </p>
                      <Link className="underline" href={"/journal/playbooks/ai?book=" + playbookId}>
                        Edit with AI
                      </Link>
                    </div>
                  )}
                  <Field
                    wide
                    label={
                      playbookId
                        ? tx("توضیح یا تغییرات Playbook", "Playbook notes or overrides")
                        : tx("شرح استراتژی", "Describe your strategy")
                    }
                  >
                    <textarea
                      className={`${field} min-h-40 resize-y`}
                      dir="auto"
                      disabled={loadingBook || loadedBook?.blocked}
                      maxLength={10000}
                      value={text}
                      onChange={(event) => {
                        setDirty(true);setText(event.target.value);
                        alterDescription();
                      }}
                      placeholder={tx(
                        "EMA ۹ از EMA ۲۱ به بالا عبور کرد، در بازشدن کندل بعد خرید؛ استاپ ۱۵ پیپ، تارگت ۲R، یک لات ثابت.",
                        "Buy at the next bar open when EMA 9 crosses above EMA 21. Use a 15-pip stop, a 2R target, and fixed 0.1 lots.",
                      )}
                    />
                  </Field>
                  {offer ? (
                    <Field label={tx("نماد", "Symbol")}>
                      <select
                        className={field}
                        value={offer.version}
                        onChange={(e) => {
                          const o = offers.find((x) => x.version === e.target.value);
                          if (o) {
                            applySettings(selectOffer(settings, o));
                            alterDescription();
                          }
                        }}
                      >
                        {offers.map((o) => (
                          <option key={o.version} value={o.version}>
                            {o.symbol} · {o.description}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : (
                    <>
                      <Field label={tx("بازار", "Market")}>
                        <select
                          className={field}
                          value={settings.market}
                          onChange={(event) =>
                            changeInstrument(settings.symbol, event.target.value as Settings["market"])
                          }
                        >
                          <option value="forex">{tx("فارکس", "Forex")}</option>
                          <option value="crypto">{tx("رمزارز", "Crypto")}</option>
                          <option value="other">{tx("بازار دیگر", "Other market")}</option>
                        </select>
                      </Field>
                      <BacktestSymbolPicker
                        symbol={settings.symbol}
                        market={settings.market}
                        key={accountId ?? "csv"}
                        brokerSymbols={
                          catalog.length
                            ? catalog
                            : (selectedAccount?.symbolSpecifications.map((item) => item.symbol) ?? [])
                        }
                        tx={tx}
                        onChange={changeInstrument}
                      />
                    </>
                  )}
                  <Field label={tx("تایم‌فریم", "Timeframe")}>
                    <select
                      className={field}
                      value={settings.timeframe}
                      onChange={(event) => {
                        applySettings(
                          offer
                            ? selectOffer(settings, offer, event.target.value as Settings["timeframe"])
                            : { ...settings, timeframe: event.target.value as Settings["timeframe"] },
                        );
                        setDraft(null);
                        setStrategy(null);
                        setReuseId(null);
                        setFile(null);
                        setAuthorized(false);
                      }}
                    >
                      {(offer?.frames ?? frames).map((frame) => (
                        <option key={frame}>{frame}</option>
                      ))}
                    </select>
                  </Field>
                  {!offer && <ResponseLanguageSelect value={replyLanguage} onChange={setReplyLanguage} tx={tx} />}
                </div>
                <DataSettings allowValidation={balance?.validation}
                  offers={offers}
                  basic
                  settings={settings}
                  tx={tx}
                  accounts={accounts}
                  update={applySettings}
                  reuse={!!reuseId && !file}
                  authorized={authorized}
                  authorize={setAuthorized}
                  selectFile={(value) => {
                    setFile(value);
                    setReuseId(null);
                    setAuthorized(false);
                    if (settings.dataSource.kind === "csv")
                      applySettings({
                        ...settings,
                        dataSource: { ...settings.dataSource, filename: value?.name ?? "" },
                      });
                  }}
                />
                {offer && (
                  <div
                    className="space-y-1 rounded-xl border border-violet-200 bg-violet-50/50 p-4 text-sm dark:border-violet-900 dark:bg-violet-950/25"
                    role="status"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong>
                        Market Data · {symbol} · {timeframe}
                      </strong>
                      <span className="font-medium">{dataStatus}</span>
                    </div>
                    <p>
                      {offer.description} · {settings.startDate} → {settings.endDate} UTC
                    </p>
                    {offer.provider !== "twelve" &&
                      (settings.startDate < offer.first || settings.endDate > offer.last) && (
                        <p role="alert" className={errorStyle}>
                          Requested {settings.startDate} → {settings.endDate} UTC is outside the source range{" "}
                          {offer.first} → {offer.last}. Select a covered range.
                        </p>
                      )}
                    <p>
                      {availability?.count ?? "…"} bars · {availability?.missing ?? "…"} missing ·{" "}
                      {tx("پوشش منبع", "Source range")}{" "}
                      {offer.provider !== "twelve"
                        ? offer.first + " → " + offer.last
                        : "On demand · subject to provider coverage"}
                    </p>
                    <p>
                      {tx(
                        "قیمت تاریخی واقعی، مشخصات قرارداد و هزینه‌ها تخمینی هستند.",
                        "Real historical prices. Contract, spread, commission, slippage and swap are simulation estimates.",
                      )}{" "}
                      · Tick value{" "}
                      {settings.instrument ? settings.instrument.tickSize * settings.instrument.contractSize : "—"}{" "}
                      {settings.instrument?.quoteCurrency} / lot
                    </p>
                    <p className={muted + " break-words [overflow-wrap:anywhere]"}>{offer.credit}</p>
                  </div>
                )}
                {accountId && (
                  <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
                    <div role="status">
                      {offline ||
                        preview?.problem ||
                        (preview
                          ? tx("متصل", "Connected") + " · " + preview.broker
                          : tx("بررسی MT5", "Checking MT5"))}{" "}
                      <button type="button" className={button} onClick={() => setProbe((x) => x + 1)}>
                        ↻ {tx("بررسی دوباره", "Check again")}
                      </button>
                    </div>
                    {preview?.spec && (
                      <>
                        <p className={muted}>
                          {tx(
                            "کندل در شروع یا قبل از آن تا آخرین کندل بستهٔ قابل مشاهده",
                            "Bar at or before start through latest observed closed bar",
                          )}{" "}
                          ·{" "}
                          <bdi>
                            {preview.first ?? "N/A"} → {preview.last ?? "N/A"}
                          </bdi>
                        </p>
                        <details>
                          <summary>
                            {tx("مشخصات بروکر", "Broker specifications")} · {symbol}
                          </summary>
                          <p>
                            {preview.clock} · {preview.serverTick ?? "N/A"}
                          </p>
                          <dl dir="ltr" className="grid gap-1 break-words text-xs sm:grid-cols-2">
                            {Object.entries(preview.spec).map(([key, val]) => (
                              <div key={key}>
                                <dt className="inline font-medium">{key} · </dt>
                                <dd className="inline">
                                  {val === null
                                    ? "Unavailable"
                                    : typeof val === "object"
                                      ? JSON.stringify(val)
                                      : String(val)}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </details>
                      </>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className={primary}
                  disabled={
                    loadingBook ||
                    loadedBook?.blocked ||
                    !!(loadedBook?.extractionId && loadedBook.extractionId === draft?.id) ||
                    pending ||
                    !allowed||extracting ||
                    (!text.trim() && !playbookId) ||
                    !settings.symbol.trim()
                  }
                  onClick={() => parse(false)}
                >
                  <Sparkles size={16} />
                  {loadingBook
                    ? "Loading Playbook…"
                    : loadedBook?.extractionId && loadedBook.extractionId === draft?.id
                      ? "Rules loaded"
                      : tx("تحلیل استراتژی", "Analyze strategy")}
                </button>
                {((!text.trim() && !playbookId) || !symbol) && (
                  <p className={muted}>
                    {tx(
                      "نماد و متن یا پلِی‌بوک را انتخاب کنید.",
                      "Choose a symbol and describe a strategy or select a Playbook.",
                    )}
                  </p>
                )}
              </section>
              {detail?.kind === "extract" && detail.status !== "completed" && (
                <TaskStatus job={detail} tx={tx} onChange={changeSelected} pending={pending} />
              )}
              {(questions.length > 0 || unsupported.length > 0) && (
                <section className={`${panel} space-y-3`}>
                  <h2 className="font-semibold">{tx("پیش از اجرا", "Before this strategy can run")}</h2>
                  {unsupported.length > 0 && (
                    <div className={errorStyle}>
                      <p className="font-semibold">
                        {tx(
                          "قواعد پشتیبانی‌نشده را در شرح استراتژی اصلاح کنید.",
                          "Revise the strategy description to replace unsupported rules.",
                        )}
                      </p>
                      <ul className="mt-2 list-inside list-disc">
                        {unsupported.map((value, index) => (
                          <li key={index} dir="auto">
                            {value}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {questions.map((question, index) => (
                    <Field key={index} label={question.prompt}>
                      <input
                        className={field}
                        dir="auto"
                        value={answers[index] ?? ""}
                        maxLength={400}
                        list={`ai-question-${index}`}
                        onChange={(event) => {setDirty(true);setAnswers({ ...answers, [index]: event.target.value })}}
                      />
                      <datalist id={`ai-question-${index}`}>
                        {question.options.map((option) => (
                          <option key={option} value={option} />
                        ))}
                      </datalist>
                    </Field>
                  ))}
                  {questions.length > 0 && (
                    <button
                      type="button"
                      className={primary}
                      disabled={!allowed||pending || questions.some((_, index) => !answers[index]?.trim())}
                      onClick={() => parse(true)}
                    >
                      {tx("ارسال پاسخ‌ها", "Submit answers")}
                    </button>
                  )}
                </section>
              )}
              {strategy && draft && (
                <section className={`${panel} space-y-4`}>
                  <h2 className="font-semibold">
                    {tx("۲ · بازبینی قوانین", "2 · Review your strategy") + " · " + (strategy.name ?? symbol)}
                  </h2>
                  <p className={muted}>
                    {tx(
                      "سفارش Market پس از بسته‌شدن کندل اعمال می‌شود. فقط یک موقعیت هم‌زمان باز می‌ماند.",
                      "Market orders execute at the next available open after the signal candle closes. One position can be open at a time.",
                    )}
                  </p>
                  <p className={muted}>
                    {tx(
                      "فاصلهٔ حدها از قیمت پرشدهٔ ورود است. اگر ترتیب برخورد در همان کندل مشخص نباشد، استاپ اول اعمال می‌شود.",
                      "Distances start at the filled entry. Long exits use bid and short exits use ask. If both are touched and their order is unknown, the stop takes precedence.",
                    )}
                  </p>
                  {draft.extraction.assumptions.length > 0 && (
                    <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm dark:border-violet-900 dark:bg-violet-900/20">
                      <h3 className="mb-1 font-semibold">{tx("فرض‌های استخراج", "Extraction assumptions")}</h3>
                      <ul className="list-inside list-disc">
                        {draft.extraction.assumptions.map((assumption, index) => (
                          <li key={index} dir="auto">
                            {assumption}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <RuleSummary strategy={strategy} settings={settings} tx={tx} />
                  <details id="advanced-rules">
                    <summary className="mb-3 cursor-pointer text-sm font-semibold text-violet-600">
                      {tx("ویرایشگر پیشرفتهٔ قوانین", "Advanced rule editor")}
                    </summary>
                    <StrategyReview
                      strategy={strategy}
                      update={(value) => {
                        setDirty(true);setStrategy(value);
                        setApproved(false);
                      }}
                      tx={tx}
                    />
                  </details>
                </section>
              )}
              <details className={`${panel} space-y-4`} open={!!strategy && settings.dataSource.kind === "csv"}>
                <summary className="cursor-pointer font-semibold">
                  {tx("تنظیمات پیشرفته", "Advanced settings")}
                </summary>
                {offer && <ResponseLanguageSelect value={replyLanguage} onChange={setReplyLanguage} tx={tx} />}
                {statedPeriod &&
                  (statedPeriod.startDate !== settings.startDate || statedPeriod.endDate !== settings.endDate) && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 p-3 text-sm dark:border-amber-800">
                      <p>
                        {tx("بازهٔ نوشته‌شده در استراتژی", "Dates stated in your strategy")}{" "}
                        <bdi>
                          {statedPeriod.startDate} – {statedPeriod.endDate}
                        </bdi>
                        .{" "}
                        {tx(
                          "اجرای نهایی از بازهٔ فرم استفاده می‌کند.",
                          "The run uses the dates entered in this form.",
                        )}
                      </p>
                      <button
                        type="button"
                        className={button}
                        onClick={() => applySettings({ ...settings, ...statedPeriod })}
                      >
                        {tx("استفاده از تاریخ‌های استراتژی", "Use dates from strategy")}
                      </button>
                    </div>
                  )}
                <DataSettings allowValidation={balance?.validation}
                  offers={offers}
                  settings={settings}
                  tx={tx}
                  accounts={accounts}
                  update={applySettings}
                  reuse={!!reuseId && !file}
                  authorized={authorized}
                  authorize={setAuthorized}
                  selectFile={setFile}
                />
              </details>
              {draft && strategy && (
                <section className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                  <h2 className="w-full font-semibold">{tx("۳ · اجرای بک‌تست", "3 · Run backtest")}</h2>
                  <p className={muted}>
                    <bdi>
                      {symbol} · {timeframe} · {settings.startDate} → {settings.endDate} UTC ·{" "}
                      {offer ? "Inguardy Market Data" : accountId ? (preview?.broker ?? "MT5") : "CSV"}
                    </bdi>
                    <br />
                    {csvCheck && !csvCheck.error && (
                      <>
                        {csvCheck.count} {tx("کندل معتبر فایل", "valid CSV bars")} ·{" "}
                      </>
                    )}
                    {tx("برآورد زمان بر اساس اجراهای مشابه با صف", "Estimated time incl. queue from similar runs")}{" "}
                    · {estimate}
                    <br />
                    {tx(
                      "شمارش و بررسی کامل کندل‌ها در زمان اجرا انجام می‌شود.",
                      "Full candle count and gap check run in the worker.",
                    )}
                  </p>
                  <div className="w-full rounded-xl border border-amber-300 p-3 text-sm">
                    <p>
                      {tx("تقویم بازار", "Calendar")} · {settings.calendarMode ?? "estimated"} ·{" "}
                      <bdi>
                        {settings.customMarketHours
                          ? [
                              settings.customMarketHours.timezone,
                              settings.customMarketHours.start,
                              settings.customMarketHours.end,
                            ].join(" ")
                          : market}
                      </bdi>
                    </p>
                    <p>
                      {tx("کمیسیون هر سمت", "Commission / side")} · {settings.commission}{" "}
                      {settings.accountCurrency} ({settings.commissionSource ?? "estimated"}) ·{" "}
                      {tx("اسپرد", "Spread")} ·{" "}
                      {settings.spreadMode === "historical"
                        ? tx("تخمین با کندل قبلی", "Previous historical bar estimate")
                        : settings.spread + " ticks"}{" "}
                      · {tx("لغزش", "Slippage")} · {settings.slippage} ticks
                    </p>
                    <p>
                      {settings.spreadMode === "historical" &&
                        tx(
                          "اگر ستون اسپرد صفر باشد، هزینهٔ اسپرد هم صفر می‌شود. ",
                          "Zero reported spread means no spread charge. ",
                        )}
                      {!settings.swap && tx("سواپ لحاظ نشده است. ", "Swap excluded. ")}
                      {!settings.marginPerLot && tx("مارجین بررسی نمی‌شود. ", "Margin unchecked. ")}
                      {tx(
                        "صفر یعنی این هزینه حذف شده است. مقادیر را در تنظیمات پیشرفته بررسی کنید.",
                        "Zero excludes that cost. Check estimates in Advanced settings.",
                      )}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={approved}
                      onChange={(event) => setApproved(event.target.checked)}
                    />
                    {tx(
                      "قوانین، بازه و هزینه‌ها را بررسی کردم.",
                      "I reviewed the rules, period, and cost assumptions.",
                    )}
                  </label>
                  <button type="button" className={primary} disabled={!!blocked} onClick={renderRun}>
                    <Play size={16} />
                    {tx("اجرای بکتست", "Run backtest")}
                  </button>
                  <p className={muted} role="status">
                    {blocked || tx("آمادهٔ اجرا", "Ready to run")}
                  </p>
                </section>
              )}
            </>
          )}
          {!showForm && !detail && selectedId && (
            <p className={muted} role="status">
              {tx("در حال دریافت اجرا…", "Loading backtest…")}
            </p>
          )}
          {detail?.kind === "run" && !showForm && detail.status !== "completed" && (
            <>
              <TaskStatus job={detail} tx={tx} onChange={changeSelected} pending={pending} />
              {detail.rules && !active(detail) && (
                <button type="button" className={button} disabled={pending} onClick={editRun}>
                  {tx("ویرایش تنظیمات", "Edit settings")}
                </button>
              )}
            </>
          )}
          {!showForm && detail?.result && detail.rules && (
            <>
              <SimulationHistory key={detail.id} runId={detail.id} />
              <section className={panel + " flex flex-wrap gap-2"}>
                <Link className={button} href={"/journal/playbooks/ai?run=" + detail.id}>
                  Save to Playbook
                </Link>
                {playbooks.length > 0 && (
                  <>
                    <Link className={button} href={"/journal/playbooks/ai?run=" + detail.id + "&mode=version"}>
                      Save as New Version
                    </Link>
                    <Link className={button} href={"/journal/playbooks/ai?run=" + detail.id + "&mode=link"}>
                      Link to Existing Playbook
                    </Link>
                  </>
                )}
                <Link className={button} href={"/journal/playbooks/ai?run=" + detail.id + "&mode=checklist"}>
                  Generate Checklist
                </Link>
                {balance?.advanced && detail.rules && <div className="w-full space-y-3 rounded-xl border border-violet-400/40 p-4">
                  <h3 className="font-semibold">{tx("تحلیل پیشرفته","Advanced strategy analysis")}</h3>
                  {detail.result.research&&<div className="text-sm tabular-nums">
                   Worst losing streak · {detail.result.research.worstStreak} · Worst 5% mean · {detail.result.research.tailMean?.toFixed(2)??"N/A"} · Net excluding best win · {detail.result.research.withoutBest.toFixed(2)}
                   {detail.result.research.fragile&&<p className="mt-1 font-medium">Small sample or dependent on the best trade. Verify out of sample.</p>}
                  </div>}
                  <p className={muted}>Optimization tests stop distances ×0.9, ×1 and ×1.1 on training windows, then scores later trades. Use at least 12 trading days. Each new run costs 1 run and 0 AI credits.</p>
                  <button className={button} disabled={pending||balance.remaining===0||!!detail.rules.validation} onClick={()=>branch("optimize")}>Walk-forward optimization</button>
                  {detail.rules.dataSource.kind==="inguardy"&&<div className="flex flex-wrap items-center gap-2"><b className="text-sm">Compare timeframe · {detail.rules.timeframe}</b>
                   {offers.find(o=>o.symbol===detail.rules!.symbol&&detail.rules!.dataSource.kind==="inguardy"&&o.provider===detail.rules!.dataSource.provider)?.frames.filter(f=>f!==detail.rules!.timeframe).map(f=><button type="button" key={f} className={button} disabled={pending||balance.remaining===0} onClick={()=>branch("frame",f)}>{f}</button>)}
                  </div>}
                </div>}
                <button className={button} disabled={pending} onClick={() => branch("repeat")}>
                  {tx("تکرار روی همان داده", "Rerun snapshot")}
                </button>
                {!evaluation && (
                  <select
                    value={comparison?.id ?? ""}
                    className={button + " max-w-full"}
                    aria-label="Compare"
                    onChange={(e) => {
                      const id = e.target.value;
                      if (!id) {
                        setComparison(null);
                        return;
                      }
                      withAction(async () => setComparison(await api<Detail>(endpoint + "/" + id)));
                    }}
                  >
                    <option value="">{tx("مقایسه با اجرا", "Compare with run")}</option>
                    {history
                      .filter((h) => h.kind === "run" && h.status === "completed" && h.id !== detail.id && (balance?.mode!=="basic" || h.timeframe===detail.rules?.timeframe))
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.symbol} · {h.timeframe} · {<LocalTime value={h.createdAt}/>}
                        </option>
                      ))}
                  </select>
                )}
                {!evaluation && comparison?.result && (
                  <div className="w-full overflow-auto">
                    {comparison.result.dataVersion !== detail.result.dataVersion && (
                      <p className={muted}>{tx("نسخهٔ داده‌ها متفاوت است.", "Data snapshots differ.")}</p>
                    )}
                    <table className="w-full text-sm" dir="ltr">
                      <thead>
                        <tr>
                          <th>Run</th>
                          <th>Trades</th>
                          <th>Net</th>
                          <th>Max DD</th>
                          <th>Return</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[comparison, detail].map((job, i) => (
                          <tr key={job.id} className="text-center">
                            <td>
                              {i ? "Current" : "Baseline"} · {job.rules?.symbol} {job.rules?.timeframe} {job.rules?.accountCurrency}
                            </td>
                            <td>{job.result!.metrics.count}</td>
                            <td>{job.result!.metrics.net.toFixed(2)}</td>
                            <td>{job.result!.metrics.maxDrawdown.toFixed(2)}</td>
                            <td>{job.result!.metrics.returnPercent?.toFixed(2) ?? "N/A"}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
              <BacktestResult
                sort={sort}
                filter={filter}
                onSort={(value) => {
                  clearTrade();
                  setSort(value);
                  setPage(0);
                }}
                onFilter={(value) => {
                  clearTrade();
                  setFilter(value);
                  setPage(0);
                }}
                csvUrl={
                  endpoint +
                  "/" +
                  detail.id +
                  "?format=csv&sort=" +
                  sort +
                  "&filter=" +
                  filter +
                  (evaluation ? "&segment=evaluation" : "")
                }
                result={detail.result}
                rules={detail.rules}
                tx={tx}
                locale={language === "fa" ? "fa-IR" : "en-US"}
                evaluation={evaluation}
                switchPeriod={(value) => {
                  tradeAbort.current?.abort();
                  setTradeView(null);
                  setTradeLoading(false);
                  setPage(0);
                  setEvaluation(value);
                }}
                selectTrade={showTrade}
                tradeView={tradeView}
                tradeLoading={tradeLoading}
                changePage={(value) => {
                  clearTrade();
                  setPage(value);
                }}
                edit={editRun}
              />
              <section className={`${panel} space-y-3`}>
                <h2 className="font-semibold">{tx("توضیح AI", "AI explanation")}</h2>
                {evaluation && (
                  <p className={muted}>
                    {tx(
                      "تحلیل و پیشنهادها فقط از دوره اصلی تهیه می‌شوند.",
                      "Analysis and experiments use only the main period.",
                    )}
                  </p>
                )}
                <p className={muted}>
                  {tx(
                    "بر اساس آمار محاسبه‌شدهٔ این اجرا و معاملات شبیه‌سازی‌شده.",
                    "Based on the computed report and simulated trades for this run.",
                  )}
                </p>
                <div className="max-w-xs">
                  <ResponseLanguageSelect
                    value={replyLanguage}
                    tx={tx}
                    onChange={(value) => {
                      setReplyLanguage(value);
                      setExplanationId(null);
                      setExplanation(null);
                    }}
                  />
                </div>
                {!explanationId && (
                  <button
                    className={primary}
                    type="button"
                    disabled={pending||!canExplain}
                    onClick={() =>
                      withAction(async () => {
                        const job = await submit({ action: "explain", runId: detail.id, language: replyLanguage });
                        setExplanation(job);
                        setExplanationId(job.id);
                      })
                    }
                  >
                    <Sparkles size={16} />
                    {tx("توضیح نتیجه", "Explain result")}
                  </button>
                )}
                {explanation && explanation.status !== "completed" && (
                  <TaskStatus job={explanation} tx={tx} onChange={changeSelected} pending={pending} />
                )}
                {explanation?.explanation && (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed" dir="auto">
                    {typeof explanation.explanation === "string"
                      ? explanation.explanation
                      : explanation.explanation.text}
                  </p>
                )}
                {typeof explanation?.explanation === "object" &&
                  explanation.explanation.experiment !== "none" &&
                  !evaluation && (
                    <div className="space-y-2">
                      <p>
                        {explanation.explanation.experiment === "target"
                          ? "Target · 1.5R"
                          : "Session · London 08:00–16:00 · hold after hours"}
                      </p>
                      <button
                        className={primary}
                        disabled={pending}
                        onClick={() => branch((explanation.explanation as { experiment: string }).experiment)}
                      >
                        {tx("آزمون این تغییر در نسخه جدید", "Test this improvement")}
                      </button>
                    </div>
                  )}
              </section>
            </>
          )}
        </main>
        <aside className={`${panel} h-fit xl:sticky xl:top-3`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <History size={17} />
              {tx("تاریخچه", "History")}
            </h2>
            <button type="button" className={button} onClick={newDraft}>
              <Plus size={15} />
              {tx("جدید", "New")}
            </button>
          </div>
          {history.length === 0 && (
            <p className={`${muted} mt-3`}>{tx("هنوز اجرایی ذخیره نشده است.", "No saved runs yet.")}</p>
          )}
          <ul className="mt-3 max-h-[520px] space-y-1 overflow-auto">
            {history.map((job) => (
              <li key={job.id}>
                <button
                  type="button"
                  aria-current={selectedId === job.id ? "true" : undefined}
                  onClick={() => {
                    if(dirty&&!confirm(discard))return;
                    setError("");
                    setDraft(null);
                    setStrategy(null);
                    navigate(job.id, job.kind === "run" ? "result" : "form");
                    refresh((current) => current + 1);
                  }}
                  className={`block w-full rounded-lg px-2 py-2 text-start hover:bg-slate-100 dark:hover:bg-slate-900 ${selectedId === job.id ? "bg-violet-50 dark:bg-violet-950/40" : ""}`}
                >
                  <span className="block text-sm font-semibold">
                    <bdi>
                      {job.symbol} · {job.timeframe}
                    </bdi>
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {job.kind === "run" ? tx("اجرا · ", "Run · ") : ""}
                    {statusLabel(job, tx)} · <bdi>{job.createdAt.slice(0, 10)}</bdi>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
