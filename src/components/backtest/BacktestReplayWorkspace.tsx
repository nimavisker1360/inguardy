"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Activity,
  CalendarDays,
  Crosshair,
  Database,
  Loader2,
  LockKeyhole,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  StepForward,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { ReplayChart, type ReplayCandle } from "@/components/backtest/ReplayChart";
import { buildReplayWithChartHistory, REPLAY_SIZES, replayCandleEnd, replayFetchLimit, visibleReplayChartCandles } from "@/lib/backtest-replay";
import { aggregateHistoricalCandles, historicalFrameMs, readHistoricalCsv } from "@/lib/historical-csv";
import { getBacktestImport, saveBacktestImport, type BacktestImport } from "@/lib/backtest-import-storage";
import { replayReference } from "@/lib/replay-reference";
import { CHART_TIMEFRAMES, type ChartTimeframe } from "@/lib/chart-analysis";
import {
  currentPositionR,
  evaluatePositionOnCandle,
  positionLevelsAreValid,
  positionRiskReward,
  type BacktestDirection,
  type BacktestPriceLevel,
  type SimulatedPosition,
} from "@/lib/backtest-simulation";
import { useLanguage } from "@/lib/language-context";
import { calculatePositionSize } from "@/lib/position-sizing";
import { cn } from "@/lib/utils";

type PlaybookOption = {
  id: string;
  name: string;
};

export type BacktestAccountOption = {
  id: string;
  name: string;
  broker: string | null;
  platform: string | null;
  accountSuffix: string | null;
  brokerHistory: boolean;
  accountType: string | null;
  currency: string;
  balance: number | null;
  equity: number | null;
  margin: number | null;
  freeMargin: number | null;
  marginLevel: number | null;
  snapshotAt: string | null;
  symbols: Array<{
    symbol: string;
    tickSize: number | null;
    tickValue: number | null;
    volumeMin: number | null;
    volumeMax: number | null;
    volumeStep: number | null;
  }>;
};

type ReplayResponse = {
  ok?: boolean;
  message?: string;
  symbol?: string;
  timeframe?: ChartTimeframe;
  endDate?: string;
  candles?: ReplayCandle[];
  chartHistory?: ReplayCandle[];
  replayStartIndex?: number;
  replayCandleCount?: number;
  refreshAfter?: number | null;
  source?: "broker" | "provider" | "reference";
  referenceDataset?: string;
};

type ReplaySettings = {
  symbol: string;
  timeframe: ChartTimeframe;
  endDate: string;
  historySize: string;
  historyDays: 0 | 7;
  startTime?: string;
  imported: boolean;
  accountId: string;
  source: "broker" | "provider" | "file" | "reference";
  referenceDataset?: string;
};

type ChartWindow = {
  timeframe: ChartTimeframe;
  candles: ReplayCandle[];
  refreshAfter: number | null;
};

type LiveSnapshot = { key: string; candles: ReplayCandle[]; error?: string; referenceDataset?: string; endDate?: string };

type BacktestSummary = {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netR: number;
  netProfitLoss: number;
};

type StoredBacktestSession = {
  id: string;
  accountId: string | null;
  playbookId: string | null;
  symbol: string;
  timeframe: ChartTimeframe;
  endDate: string;
  historySize: number;
  historyDays?: 0 | 7;
  referenceDataset?: string | null;
  speed: number;
  replayStartTime?: string | null;
  currentCandleTime: string | null;
  activePosition: SimulatedPosition | null;
  trades: unknown[];
  summary: BacktestSummary;
};

type BacktestSessionResponse = {
  ok?: boolean;
  message?: string;
  session?: StoredBacktestSession | null;
};

type ReplayView = { accountId: string; sessionId: string };
const replayViewKey = "inguardy:market-replay:view";
const pendingReplaySaves = new Map<string, { body: string; request: Promise<void> }>();

function readReplayView(): ReplayView | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(replayViewKey) ?? "null");
    if (typeof value?.accountId === "string" && typeof value.sessionId === "string") return value;
  } catch { /* Browser storage is optional. */ }
  return null;
}

function rememberReplayView(view: ReplayView | null) {
  try {
    if (view) sessionStorage.setItem(replayViewKey, JSON.stringify(view));
    else sessionStorage.removeItem(replayViewKey);
  } catch { /* Browser storage is optional. */ }
}

function readReplayLink(): ReplayView | null {
  const params = new URLSearchParams(window.location.search);
  const accountId = params.get("account");
  const sessionId = params.get("replay");
  const id = /^[\w-]{1,128}$/;
  return accountId && sessionId && id.test(accountId) && id.test(sessionId) ? { accountId, sessionId } : null;
}

function clearReplayLink() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("replay")) return;
  url.searchParams.delete("replay");
  url.searchParams.delete("account");
  window.history.replaceState(window.history.state, "", url);
}

const EMPTY_BACKTEST_SUMMARY: BacktestSummary = {
  totalTrades: 0,
  wins: 0,
  losses: 0,
  winRate: 0,
  netR: 0,
  netProfitLoss: 0,
};

const SYMBOLS = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "NAS100", "US30", "BTCUSD", "ETHUSD"];
const TIMEFRAMES = CHART_TIMEFRAMES;
const INITIAL_VISIBLE_MINIMUM = 80;
const HIDDEN_REPLAY_CANDLES: Record<string, number> = {
  M5: 72,
  M15: 40,
  H1: 16,
  H4: 8,
  D1: 10,
};

const copy = {
  en: {
    eyebrow: "Backtest workspace",
    title: "Market Replay",
    description: "Practice a playbook candle by candle without seeing future price action.",
    protected: "Future candles stay hidden",
    setup: "Replay setup",
    account: "Trading account",
    noAccount: "Choose a trading account",
    accountType: "Account type",
    balance: "Balance",
    equity: "Equity",
    margin: "Used margin",
    freeMargin: "Free margin",
    marginLevel: "Margin level",
    simulatedEquity: "Replay equity",
    symbol: "Symbol",
    timeframe: "Timeframe",
    replayTimeframe: "Playback timeframe",
    endDate: "Replay ending date",
    playbook: "Playbook",
    noPlaybook: "No playbook selected",
    history: "Replay candles",
    pastHistory: "Choose an earlier end date or select All to see the loaded history. The number of candles depends on available data.",
    load: "Load replay",
    loading: "Loading historical candles...",
    loadError: "Historical data could not be loaded.",
    chartLoading: "Preparing replay chart...",
    empty: "Choose the replay settings and load historical candles to begin.",
    awaitingCandles: "Backtest saved. Load historical candles to begin.",
    csvEmpty: "Choose a trading account and import its historical candles to start a replay.",
    csvRestoreUnavailable: "The candles for this saved replay are unavailable. You can view its report or load another replay.",
    brokerHistory: "MT5 broker history",
    savedBrokerHistory: "Saved broker history is available for previously loaded dates. Import a candle file for a new range.",
    historicalPreview: "Historical preview",
    referenceHistory: "Reference market history",
    referenceDerived: "Aggregated from hourly candles",
    useReferenceDate: "Use the latest reference date",
    loadingHistoricalPreview: "Loading saved broker candles…",
    offlineReplay: "Replay is using saved candles.",
    offlineTimeframe: "Use the playback timeframe while the broker is offline.",
    fileHistory: "Import historical file",
    csvDateUnavailable: "Choose a date that includes at least 40 complete candles from the file.",
    csvStorageError: "The replay is open. Browser storage could not keep the file for refresh.",
    play: "Play",
    pause: "Pause",
    next: "Next candle",
    reset: "Restart",
    speed: "Speed",
    candle: "Candle",
    of: "of",
    hidden: "candles still hidden",
    finished: "Replay finished",
    ready: "Replay ready",
    currentCandle: "Current candle",
    noData: "No replay loaded",
    positionTools: "Position tools",
    chartTools: "Drawings and indicators are available on the chart toolbar.",
    positionHint: "Create a long or short setup, then drag Entry, SL, and TP directly on the chart.",
    longPosition: "Long position",
    shortPosition: "Short position",
    clearPosition: "Clear",
    entry: "Entry",
    stopLoss: "Stop loss",
    takeProfit: "Take profit",
    riskAmount: "Risk amount",
    riskReward: "Risk / reward",
    liveResult: "Live result",
    placeOrder: "Place simulated order",
    draft: "Fix the Entry, Stop Loss, and Take Profit order to activate the position.",
    pending: "Pending — waiting for price to touch Entry.",
    open: "Position open — reveal the next candle to continue.",
    won: "Take profit reached",
    lost: "Stop loss reached",
    trades: "Trades",
    winRate: "Win rate",
    netPnl: "Net P/L",
    totalR: "Total R",
    sessionSaved: "Session saved automatically",
    sessionSaving: "Saving session...",
    sessionRestoring: "Restoring last session...",
    sessionSaveError: "Session could not be saved",
    invalidLevels: "For Long use SL < Entry < TP; for Short use TP < Entry < SL.",
    noRealOrder: "Simulation only — no real order is sent",
    phaseNote: "This replay session, its positions, and its results are saved automatically.",
  },
  fa: {
    account: "حساب معاملاتی",
    noAccount: "یک حساب معاملاتی انتخاب کنید",
    accountType: "نوع حساب",
    balance: "بالانس",
    equity: "اکویتی",
    margin: "مارجین مصرف‌شده",
    freeMargin: "مارجین آزاد",
    marginLevel: "سطح مارجین",
    simulatedEquity: "اکویتی بک‌تست",
    eyebrow: "فضای بک‌تست",
    title: "بازپخش بازار",
    description: "استراتژی و پلی‌بوک خود را کندل‌به‌کندل و بدون دیدن آینده بازار تمرین کنید.",
    protected: "کندل‌های آینده مخفی می‌مانند",
    setup: "تنظیمات بازپخش",
    symbol: "نماد",
    timeframe: "تایم‌فریم",
    replayTimeframe: "تایم‌فریم اجرا",
    endDate: "تاریخ پایان بازپخش",
    playbook: "پلی‌بوک",
    noPlaybook: "بدون پلی‌بوک",
    history: "تعداد کندل بازپخش",
    pastHistory: "برای دیدن ماه‌های قبل، تاریخ پایان را عقب ببرید یا All را بزنید. تعداد کندل‌ها به داده‌های موجود بستگی دارد.",
    load: "بارگذاری بازپخش",
    loading: "در حال دریافت کندل‌های تاریخی...",
    loadError: "داده تاریخی بازار دریافت نشد.",
    chartLoading: "در حال آماده‌سازی چارت بازپخش...",
    empty: "تنظیمات را انتخاب و داده تاریخی را بارگذاری کنید.",
    awaitingCandles: "بک‌تست ذخیره شد. کندل‌های تاریخی را برای شروع بارگیری کنید.",
    csvEmpty: "برای شروع بازپخش، حساب معاملاتی را انتخاب و فایل کندل‌های تاریخی آن را وارد کنید.",
    csvRestoreUnavailable: "کندل‌های این بازپخش در دسترس نیست. می‌توانید گزارشش را ببینید یا بازپخش دیگری را بارگیری کنید.",
    brokerHistory: "تاریخچهٔ بروکر MT5",
    savedBrokerHistory: "کندل‌های بروکر برای تاریخ‌های قبلاً دریافت‌شده آماده‌اند. برای بازهٔ جدید، فایل کندل را وارد کنید.",
    historicalPreview: "پیش‌نمایش تاریخچه",
    referenceHistory: "تاریخچهٔ مرجع بازار",
    referenceDerived: "تجمیع‌شده از کندل‌های یک‌ساعته",
    useReferenceDate: "استفاده از آخرین تاریخ مرجع",
    loadingHistoricalPreview: "در حال دریافت کندل‌های ذخیره‌شدهٔ بروکر…",
    offlineReplay: "بازپخش با کندل‌های ذخیره‌شده ادامه دارد.",
    offlineTimeframe: "در حالت آفلاین از تایم‌فریم بازپخش استفاده کنید.",
    fileHistory: "ورود فایل تاریخی",
    csvDateUnavailable: "تاریخی انتخاب کنید که دست‌کم ۴۰ کندل کامل از فایل را در بر بگیرد.",
    csvStorageError: "بازپخش باز است. ذخیرهٔ فایل در مرورگر برای بارگذاری دوباره انجام نشد.",
    play: "پخش",
    pause: "توقف",
    next: "کندل بعدی",
    reset: "شروع مجدد",
    speed: "سرعت",
    candle: "کندل",
    of: "از",
    hidden: "کندل آینده هنوز مخفی است",
    finished: "بازپخش تمام شد",
    ready: "آماده بازپخش",
    currentCandle: "کندل فعلی",
    noData: "هنوز بازپخش بارگذاری نشده",
    positionTools: "ابزار پوزیشن",
    chartTools: "ابزارهای رسم و اندیکاتورها در نوار ابزار چارت قرار دارند.",
    positionHint: "یک پوزیشن خرید یا فروش بسازید و خطوط Entry، SL و TP را مستقیم روی چارت جابه‌جا کنید.",
    longPosition: "پوزیشن خرید",
    shortPosition: "پوزیشن فروش",
    clearPosition: "پاک کردن",
    entry: "ورود",
    stopLoss: "حد ضرر",
    takeProfit: "حد سود",
    riskAmount: "مبلغ ریسک",
    riskReward: "ریسک به ریوارد",
    liveResult: "نتیجه لحظه‌ای",
    placeOrder: "ثبت معامله آزمایشی",
    draft: "ترتیب ورود، حد ضرر و حد سود را اصلاح کنید تا پوزیشن فعال شود.",
    pending: "در انتظار رسیدن قیمت به Entry",
    open: "پوزیشن باز است؛ برای ادامه کندل بعدی را نمایش دهید.",
    won: "حد سود لمس شد",
    lost: "حد ضرر لمس شد",
    trades: "معامله‌ها",
    winRate: "نرخ برد",
    netPnl: "سود/زیان خالص",
    totalR: "مجموع R",
    sessionSaved: "جلسه به‌صورت خودکار ذخیره شد",
    sessionSaving: "در حال ذخیره جلسه...",
    sessionRestoring: "در حال بازیابی آخرین جلسه...",
    sessionSaveError: "ذخیره جلسه انجام نشد",
    invalidLevels: "برای خرید SL < Entry < TP و برای فروش TP < Entry < SL باشد.",
    noRealOrder: "فقط شبیه‌سازی — هیچ سفارش واقعی ارسال نمی‌شود",
    phaseNote: "جلسه بک‌تست، پوزیشن‌ها و نتایج آن به‌صورت خودکار ذخیره می‌شوند.",
  },
} as const;

function yesterdayUtc() {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function formatCandleTime(value: string | undefined, language: "en" | "fa") {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(date);
}

function symbolDigits(symbol: string) {
  if (symbol.endsWith("JPY")) return 3;
  if (["XAUUSD", "BTCUSD", "ETHUSD"].includes(symbol)) return 2;
  if (["NAS100", "US30"].includes(symbol)) return 1;
  return 5;
}

function normalizeLevel(value: number, symbol: string) {
  return Number(value.toFixed(symbolDigits(symbol)));
}

function initialStopDistance(candles: ReplayCandle[]) {
  const current = candles.at(-1);
  if (!current) return 0;
  const recent = candles.slice(-14);
  const averageRange = recent.reduce((sum, candle) => sum + Math.abs(candle.high - candle.low), 0) / Math.max(recent.length, 1);
  return Math.max(averageRange * 1.5, current.close * 0.0005);
}

function resultLabel(value: number) {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}R`;
}

function formatAccountNumber(value: number | null | undefined, maximumFractionDigits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits });
}

function initialVisibleCount(total: number, timeframe: string) {
  if (total <= INITIAL_VISIBLE_MINIMUM) return total;
  const hidden = HIDDEN_REPLAY_CANDLES[timeframe] ?? 40;
  return Math.max(INITIAL_VISIBLE_MINIMUM, total - Math.min(hidden, total - INITIAL_VISIBLE_MINIMUM));
}

function candleIndexAtOrBefore(candles: ReplayCandle[], time: string | undefined) {
  if (!time) return -1;
  const target = Date.parse(time);
  if (!Number.isFinite(target)) return -1;

  let match = -1;
  for (let index = 0; index < candles.length; index += 1) {
    if (Date.parse(candles[index].time) <= target) match = index;
    else break;
  }
  return match;
}

function chartTimeframeKey(sessionId: string) {
  return `inguardy:replay-timeframe:${sessionId}`;
}

const inputClass =
  "mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

export function BacktestReplayWorkspace({
  playbooks,
  accounts,
}: {
  playbooks: PlaybookOption[];
  accounts: BacktestAccountOption[];
}) {
  const { language } = useLanguage();
  const t = copy[language];
  const direction = language === "fa" ? "rtl" : "ltr";
  const [symbol, setSymbol] = useState("XAUUSD");
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("M15");
  const [endDate, setEndDate] = useState(yesterdayUtc);
  const [endDateEdited, setEndDateEdited] = useState(false);
  const [playbookId, setPlaybookId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [availableAccounts, setAvailableAccounts] = useState<{ live: string[]; history: string[]; archive: string[] }>({ live: [], history: [], archive: [] });
  const [mode, setMode] = useState<"live" | "replay">("live");
  const [liveSnapshot, setLiveSnapshot] = useState<LiveSnapshot | null>(null);
  const [historicalSnapshot, setHistoricalSnapshot] = useState<LiveSnapshot | null>(null);
  const [savedReplay, setSavedReplay] = useState<StoredBacktestSession | null>(null);
  const [savedFileSessionId, setSavedFileSessionId] = useState<string | null>(null);
  const [returnReplay, setReturnReplay] = useState<ReplayView | null>(null);
  const [historySize, setHistorySize] = useState("500");
  const [candles, setCandles] = useState<ReplayCandle[]>([]);
  const [chartHistory, setChartHistory] = useState<ReplayCandle[]>([]);
  const [visibleCount, setVisibleCount] = useState(0);
  const [replayStartIndex, setReplayStartIndex] = useState(0);
  const [speed, setSpeed] = useState(700);
  const [playing, setPlaying] = useState(false);
  const [pickingStart, setPickingStart] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [fileUtcOffset, setFileUtcOffset] = useState("0");
  const [authorizedImport, setAuthorizedImport] = useState(false);
  const activeImport = useRef<BacktestImport | null>(null);
  const [activeReplay, setActiveReplay] = useState<ReplaySettings | null>(null);
  const [chartWindow, setChartWindow] = useState<ChartWindow | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartRevision, setChartRevision] = useState(0);
  const chartClockRef = useRef<number | null>(null);
  const [position, setPosition] = useState<SimulatedPosition | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionSummary, setSessionSummary] = useState<BacktestSummary>(EMPTY_BACKTEST_SUMMARY);
  const [sessionState, setSessionState] = useState<"idle" | "restoring" | "saving" | "saved" | "error">("idle");
  const replayPanelRef = useRef<HTMLElement>(null);
  const loadRequestIdRef = useRef(0);
  const replayRequestRef = useRef<AbortController | null>(null);
  const enterReplayRef = useRef<(saved: StoredBacktestSession) => Promise<void>>(async () => undefined);
  const advanceCandleRef = useRef<() => void>(() => undefined);
  const activeSessionIdRef = useRef<string | null>(null);
  const mountedRef = useRef(false);
  const latestSessionSaveRef = useRef<() => void>(() => undefined);

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === accountId) ?? null,
    [accountId, accounts]
  );
  const canLoadBroker = availableAccounts.live.includes(accountId);
  const canLoadArchive = availableAccounts.archive.includes(accountId);
  const canLoadHistory = canLoadBroker || availableAccounts.history.includes(accountId);
  const canLoadReference = symbol === replayReference.symbol;
  const canStartNewReplay = Boolean(selectedAccount && (canLoadHistory || canLoadReference));
  const hasLoadedReplay = activeReplay?.accountId === accountId && Boolean(sessionId && candles.length);
  const replayReady = mode === "replay" && hasLoadedReplay;
  const savedForAccount = savedReplay?.accountId === accountId ? savedReplay : null;
  const returningToReplay = !replayReady && returnReplay?.accountId === accountId &&
    (canLoadHistory || returnReplay.sessionId === savedFileSessionId ||
      (savedForAccount?.id === returnReplay.sessionId && Boolean(savedForAccount.referenceDataset)));
  const liveKey = `${accountId}:${symbol}:${timeframe}`;
  const live = mode === "live" && canLoadBroker && liveSnapshot?.key === liveKey ? liveSnapshot : null;
  const showHistoricalPreview = mode === "live" && !canLoadBroker && Boolean(selectedAccount) &&
    (canLoadHistory || canLoadReference) && !csvFile && !returningToReplay && Boolean(endDate);
  const historicalKey = `${liveKey}:${endDate}:${historySize}:${endDateEdited}`;
  const historical = showHistoricalPreview && historicalSnapshot?.key === historicalKey ? historicalSnapshot : null;
  const canResumeReplay = !replayReady && (hasLoadedReplay ||
    Boolean(savedForAccount && (canLoadHistory || savedForAccount.id === savedFileSessionId || savedForAccount.referenceDataset)));
  const canSubmitReplay = csvFile ? Boolean(selectedAccount && authorizedImport) : canStartNewReplay || canResumeReplay;
  const pickingReplayStart = replayReady && pickingStart;
  const reportsHref = replayReady && sessionId
    ? `/dashboard/backtest-reports?${new URLSearchParams({ replay: sessionId, account: accountId })}`
    : "/dashboard/backtest-reports";
  const replayAccount = activeReplay
    ? accounts.find(account => account.id === activeReplay.accountId) ?? null
    : selectedAccount;
  const visibleCandles = useMemo(() => candles.slice(0, visibleCount), [candles, visibleCount]);
  const allReplayCandles = useMemo(() => [...chartHistory, ...candles], [chartHistory, candles]);
  const visibleWithHistory = useMemo(() => [...chartHistory, ...visibleCandles], [chartHistory, visibleCandles]);
  const currentCandle = visibleCandles.at(-1);
  const activeSymbol = activeReplay?.symbol ?? symbol;
  const activeTimeframe = activeReplay?.timeframe ?? "M15";
  const chartClock = currentCandle ? replayCandleEnd(currentCandle, activeTimeframe, candles[visibleCount]) : null;
  chartClockRef.current = chartClock;
  const displayedWindow = timeframe === activeTimeframe ? null : chartWindow;
  const displayedTimeframe = !activeReplay ? timeframe
    : activeReplay.imported ? timeframe : displayedWindow?.timeframe ?? activeTimeframe;
  const needsChartWindow = !activeReplay?.imported && chartClock !== null && timeframe !== activeTimeframe && (
    chartWindow?.timeframe !== timeframe || (chartWindow.refreshAfter !== null && chartClock >= chartWindow.refreshAfter)
  );
  const chartCandles = useMemo(() => activeReplay?.imported && timeframe !== activeTimeframe
    ? aggregateHistoricalCandles(visibleWithHistory, timeframe) : displayedWindow && chartClock !== null
    ? visibleReplayChartCandles(displayedWindow.candles, displayedWindow.timeframe, visibleWithHistory, activeTimeframe, chartClock)
    : visibleWithHistory,
  [activeReplay?.imported, timeframe, displayedWindow, chartClock, visibleWithHistory, activeTimeframe]);
  const replayFinished = Boolean(candles.length && visibleCount >= candles.length);
  const shownHistory = replayReady ? (pickingReplayStart ? allReplayCandles : chartCandles) : historical?.candles;
  const replayCandleCount = Math.max(candles.length - replayStartIndex, 0);
  const revealedReplayCount = Math.max(Math.min(visibleCount - replayStartIndex, replayCandleCount), 0);
  const hiddenCount = Math.max(replayCandleCount - revealedReplayCount, 0);
  const progress = replayCandleCount ? Math.min((revealedReplayCount / replayCandleCount) * 100, 100) : 0;
  const levelsValid = position ? positionLevelsAreValid(position) : false;
  const positionHasAdvanced = position ? position.lastEvaluatedIndex > position.placedAtIndex : false;
  const riskReward = position ? positionRiskReward(position) : 0;
  const liveR = position
    ? position.resultR ?? (position.status === "OPEN" && currentCandle ? currentPositionR(position, currentCandle.close) : 0)
    : 0;
  const liveAmount = position ? liveR * position.riskAmount : 0;
  const accountEquity = replayAccount?.equity ?? replayAccount?.balance ?? null;
  const replayEquity = accountEquity === null ? null : accountEquity + liveAmount;
  const replayFreeMargin = replayAccount?.freeMargin === null || replayAccount?.freeMargin === undefined
    ? null
    : replayAccount.freeMargin + liveAmount;

  const sessionStatusText = sessionState === "restoring"
    ? t.sessionRestoring
    : sessionState === "saving"
      ? t.sessionSaving
      : sessionState === "error"
        ? t.sessionSaveError
        : sessionId
          ? t.sessionSaved
          : t.protected;

  function positionPersistencePayload(snapshot: SimulatedPosition) {
    const openedAt = snapshot.openedAtIndex === undefined ? null : candles[snapshot.openedAtIndex]?.time ?? null;
    const closedAt = snapshot.closedAtIndex === undefined ? null : candles[snapshot.closedAtIndex]?.time ?? null;
    const specification = replayAccount?.symbols.find(
      (item) => item.symbol.toUpperCase() === activeSymbol.toUpperCase()
    );
    const sizing = specification?.tickSize && specification.tickValue && accountEquity
      ? calculatePositionSize({
          balance: accountEquity,
          riskMode: "AMOUNT",
          riskValue: snapshot.riskAmount,
          direction: snapshot.direction === "LONG" ? "BUY" : "SELL",
          entryPrice: snapshot.entry,
          stopLoss: snapshot.stopLoss,
          riskReward: positionRiskReward(snapshot),
          tickSize: specification.tickSize,
          tickValue: specification.tickValue,
          minVolume: specification.volumeMin,
          maxVolume: specification.volumeMax,
          volumeStep: specification.volumeStep,
        })
      : null;

    return {
      ...snapshot,
      riskReward: positionRiskReward(snapshot),
      profitLoss: snapshot.resultR === undefined ? undefined : snapshot.resultR * snapshot.riskAmount,
      volume: sizing?.valid && sizing.lotSize > 0 ? sizing.lotSize : null,
      openedAt,
      closedAt,
    };
  }

  function queueSessionSave(targetSessionId: string, snapshot: SimulatedPosition | null = position, checkpoint = currentCandle?.time) {
    if (!activeReplay) return Promise.resolve();
    const isClosed = snapshot?.status === "WON" || snapshot?.status === "LOST";
    const payload = {
      accountId: activeReplay.accountId,
      playbookId: playbookId || null,
      symbol: activeSymbol,
      timeframe: activeTimeframe,
      endDate: activeReplay.endDate,
      historySize: Number(activeReplay.historySize),
      speed,
      currentCandleTime: checkpoint ?? null,
      activePosition: snapshot && !isClosed ? snapshot : null,
      ...(snapshot ? { trade: positionPersistencePayload(snapshot) } : {}),
    };

    const body = JSON.stringify(payload);
    const pending = pendingReplaySaves.get(targetSessionId);
    if (pending?.body === body) return pending.request;
    if (mountedRef.current) setSessionState("saving");
    const request = (pending?.request ?? Promise.resolve())
      .then(async () => {
        const response = await fetch(`/api/backtest/sessions/${targetSessionId}`, {
          method: "PATCH",
          credentials: "include",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body,
        });
        const data = (await response.json().catch(() => null)) as BacktestSessionResponse | null;
        if (!response.ok || !data?.ok || !data.session) {
          throw new Error(data?.message || t.sessionSaveError);
        }

        if (mountedRef.current && activeSessionIdRef.current === targetSessionId) {
          setSessionSummary(data.session.summary);
          setSessionState("saved");
        }
      })
      .catch(() => {
        if (mountedRef.current && activeSessionIdRef.current === targetSessionId) setSessionState("error");
      });

    pendingReplaySaves.set(targetSessionId, { body, request });
    void request.then(() => {
      if (pendingReplaySaves.get(targetSessionId)?.request === request) pendingReplaySaves.delete(targetSessionId);
    });
    return request;
  }

  latestSessionSaveRef.current = () => {
    if (sessionId && replayReady) void queueSessionSave(sessionId, position);
  };

  async function saveReplaySession({
    nextSymbol,
    nextTimeframe,
    nextEndDate,
    nextHistorySize,
    nextHistoryDays,
    nextSpeed,
    nextAccountId = accountId,
    nextPlaybookId = playbookId,
    currentTime,
    startTime,
    referenceDataset,
    imported,
    draftId,
    signal,
  }: {
    nextSymbol: string;
    nextTimeframe: string;
    nextEndDate: string;
    nextHistorySize: string;
    nextHistoryDays: 0 | 7;
    nextSpeed: number;
    nextAccountId?: string;
    nextPlaybookId?: string;
    currentTime: string | null;
    startTime?: string;
    referenceDataset?: string;
    imported?: BacktestImport | null;
    draftId?: string;
    signal?: AbortSignal;
  }) {
    setSessionState("saving");
    const endpoint = draftId ? `/api/backtest/sessions/${draftId}` : "/api/backtest/sessions";
    const response = await fetch(endpoint, {
      method: draftId ? "PATCH" : "POST",
      credentials: "include",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: nextAccountId || null,
        playbookId: nextPlaybookId || null,
        symbol: nextSymbol,
        timeframe: nextTimeframe,
        endDate: nextEndDate,
        historySize: Number(nextHistorySize),
        ...(draftId ? { startReplay: true } : { historyDays: nextHistoryDays }),
        speed: nextSpeed,
        replayStartTime: startTime,
        referenceDataset,
        currentCandleTime: currentTime,
      }),
    });
    const data = (await response.json().catch(() => null)) as BacktestSessionResponse | null;
    signal?.throwIfAborted();
    if (!response.ok || !data?.ok || !data.session) {
      setSessionState("error");
      throw new Error(data?.message || t.sessionSaveError);
    }

    if (imported) {
      try { await saveBacktestImport(data.session.id, imported); }
      catch { setError(t.csvStorageError); }
    }
    signal?.throwIfAborted();
    activeSessionIdRef.current = data.session.id;
    setSessionId(data.session.id);
    setSessionSummary(data.session.summary);
    setSessionState("saved");
    return data.session;
  }

  useEffect(() => {
    if (!playing || !replayReady || replayFinished || !candles.length) return;
    const timer = window.setInterval(() => advanceCandleRef.current(), speed);
    return () => window.clearInterval(timer);
  }, [candles.length, playing, replayFinished, replayReady, speed]);

  useEffect(() => {
    if ((!replayReady || replayFinished) && playing) setPlaying(false);
  }, [playing, replayFinished, replayReady]);

  async function requestReplay({
    nextSymbol = symbol,
    nextTimeframe = timeframe,
    nextEndDate = endDate,
    nextHistorySize = historySize,
    nextAccountId = accountId,
    nextPlaybookId = playbookId,
    restoredSession = null,
    continueDraft = null,
    signal,
  }: {
    nextSymbol?: string;
    nextTimeframe?: ChartTimeframe;
    nextEndDate?: string;
    nextHistorySize?: string;
    nextAccountId?: string;
    nextPlaybookId?: string;
    restoredSession?: StoredBacktestSession | null;
    continueDraft?: string | null;
    signal?: AbortSignal;
  } = {}) {
    if (!nextAccountId || signal?.aborted) return false;
    const requestId = ++loadRequestIdRef.current;
    const isCurrent = () => requestId === loadRequestIdRef.current && !signal?.aborted;
    const restoring = Boolean(restoredSession && !continueDraft);
    const nextHistoryDays = restoredSession ? restoredSession.historyDays ?? 0 : 7;

    setPlaying(false);
    setPickingStart(false);
    setLoading(true);
    setError("");
    try {
      let imported: BacktestImport | undefined;
      if (restoring && restoredSession) imported = await getBacktestImport(restoredSession.id).catch(() => undefined);
      else if (csvFile && !restoredSession) {
        if (!authorizedImport) return false;
        imported = { frame: nextTimeframe, candles: await readHistoricalCsv(csvFile, nextTimeframe, {
          utcOffsetMinutes: Number(fileUtcOffset) * 60,
          maxCandles: 100_000,
          skipFormingCandle: true,
        }) };
      }
      let data: ReplayResponse | null;
      if (imported) {
        if (imported.frame !== nextTimeframe) throw new Error("The imported file belongs to a different timeframe.");
        const limit = Number(nextHistorySize);
        if (!nextEndDate) {
          const last = imported.candles.at(-1)!;
          nextEndDate = new Date(replayCandleEnd(last, nextTimeframe) - 1).toISOString().slice(0, 10);
        }
        const end = Date.parse(nextEndDate + "T23:59:59.999Z");
        const allowed = imported.candles.filter(candle => Date.parse(candle.time) + historicalFrameMs[nextTimeframe] <= end + 1)
          .slice(-replayFetchLimit(nextTimeframe, nextHistoryDays, limit));
        if (allowed.length < 40) throw new Error(t.csvDateUnavailable);
        imported = { frame: imported.frame, candles: allowed };
        data = { ok: true, symbol: nextSymbol, timeframe: nextTimeframe, ...buildReplayWithChartHistory(allowed, nextTimeframe, limit, nextHistoryDays, true) };
      } else {
        const source = restoredSession?.referenceDataset ? "reference" : restoring || canLoadBroker ? "broker" : "auto";
        const params = new URLSearchParams({ symbol: nextSymbol, timeframe: nextTimeframe, endDate: nextEndDate, limit: nextHistorySize, historyDays: String(nextHistoryDays), accountId: nextAccountId, source });
        if (restoredSession?.referenceDataset) params.set("referenceDataset", restoredSession.referenceDataset);
        if (!restoredSession && !endDateEdited && source === "auto") params.set("allowLatestReference", "1");
        const response = await fetch(`/api/backtest/candles?${params}`, { credentials: "include", cache: "no-store", signal });
        data = (await response.json().catch(() => null)) as ReplayResponse | null;
        if (!response.ok) throw new Error(data?.message || t.loadError);
      }
      if (!data?.ok || !data.candles?.length) throw new Error(data?.message || t.loadError);
      if (!isCurrent()) return false;
      nextEndDate = data.endDate ?? nextEndDate;

      const defaultStartIndex = Number.isInteger(data.replayStartIndex)
        ? Math.max(1, Math.min(data.replayStartIndex as number, data.candles.length))
        : initialVisibleCount(data.candles.length, data.timeframe || nextTimeframe);
      const startTime = restoredSession?.replayStartTime ?? undefined;
      const playbackCandles = startTime ? [...(data.chartHistory ?? []), ...data.candles] : data.candles;
      const selectedStartIndex = candleIndexAtOrBefore(playbackCandles, startTime);
      if (startTime && (selectedStartIndex < 0 || Date.parse(playbackCandles[selectedStartIndex].time) !== Date.parse(startTime))) {
        throw new Error(language === "fa" ? "کندل شروع ذخیره‌شده در داده‌های بروکر در دسترس نیست." : "The saved starting candle is unavailable in the loaded history.");
      }
      const nextReplayStartIndex = startTime ? selectedStartIndex + 1 : defaultStartIndex;
      const matchingIndex = candleIndexAtOrBefore(playbackCandles, restoredSession?.currentCandleTime ?? undefined);
      const nextVisibleCount = Math.max(nextReplayStartIndex, matchingIndex + 1);
      const replayTimeframe = data.timeframe || nextTimeframe;
      let initialChartTimeframe = replayTimeframe;
      if (restoring && restoredSession) {
        try {
          const saved = localStorage.getItem(chartTimeframeKey(restoredSession.id));
          initialChartTimeframe = TIMEFRAMES.find(candidate => candidate === saved &&
            (imported ? historicalFrameMs[candidate] >= historicalFrameMs[replayTimeframe] : canLoadBroker || canLoadArchive || Boolean(data.referenceDataset))) ?? replayTimeframe;
        } catch { /* The chart can use the replay timeframe without browser storage. */ }
      } else {
        if (sessionId && activeReplay) await queueSessionSave(sessionId);
        if (!isCurrent()) return false;
        await saveReplaySession({
          nextSymbol: data.symbol || nextSymbol,
          nextTimeframe: replayTimeframe,
          nextEndDate,
          nextHistorySize,
          nextHistoryDays,
          nextSpeed: restoredSession?.speed ?? speed,
          nextAccountId,
          nextPlaybookId,
          currentTime: playbackCandles[nextVisibleCount - 1].time,
          referenceDataset: data.referenceDataset,
          imported,
          draftId: continueDraft ?? undefined,
          signal,
        });
        if (!isCurrent()) return false;
        setCsvFile(null);
        setAuthorizedImport(false);
      }

      setCandles(playbackCandles);
      setChartHistory(startTime ? [] : data.chartHistory ?? []);
      setSymbol(data.symbol || nextSymbol);
      setEndDate(nextEndDate);
      setHistorySize(nextHistorySize);
      setPlaybookId(nextPlaybookId);
      if (restoredSession) setSpeed(restoredSession.speed);
      activeImport.current = imported ?? null;
      setActiveReplay({
        symbol: data.symbol || nextSymbol,
        timeframe: replayTimeframe,
        endDate: nextEndDate,
        historySize: nextHistorySize,
        historyDays: nextHistoryDays,
        startTime,
        imported: Boolean(imported),
        source: imported ? "file" : data.source ?? "provider",
        referenceDataset: data.referenceDataset,
        accountId: nextAccountId,
      });
      setChartWindow(null);
      setTimeframe(initialChartTimeframe);
      setReplayStartIndex(nextReplayStartIndex);
      setVisibleCount(nextVisibleCount);
      const previousPosition = restoredSession?.activePosition;
      setPosition(previousPosition ? {
        ...previousPosition,
        placedAtIndex: Math.min(previousPosition.placedAtIndex, nextVisibleCount - 1),
        lastEvaluatedIndex: nextVisibleCount - 1,
      } : null);

      if (restoring && restoredSession) {
        activeSessionIdRef.current = restoredSession.id;
        setSessionId(restoredSession.id);
        setSessionSummary(restoredSession.summary);
        setSessionState("saved");
      }
      return true;
    } catch (loadError) {
      if (!isCurrent()) return false;
      if (restoredSession) setSessionState("saved");
      else setSessionState(state => state === "saving" ? "error" : state);
      setError(loadError instanceof Error ? loadError.message : t.loadError);
      return false;
    } finally {
      if (requestId === loadRequestIdRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    const anchor = chartClockRef.current;
    if (loading || !activeReplay || !replayReady || !needsChartWindow || anchor === null) return;
    if (activeReplay.source === "broker" && !canLoadBroker && !canLoadArchive) {
      setChartWindow(null);
      setTimeframe(activeReplay.timeframe);
      return;
    }

    const controller = new AbortController();
    const fallbackTimeframe = displayedTimeframe;
    const params = new URLSearchParams({
      symbol: activeReplay.symbol,
      timeframe,
      endDate: activeReplay.endDate,
      limit: activeReplay.historySize,
      historyDays: String(activeReplay.historyDays),
      anchorTime: new Date(anchor).toISOString(),
    });
    if (activeReplay.source === "broker" || activeReplay.source === "reference") {
      params.set("source", activeReplay.source);
      params.set("accountId", activeReplay.accountId);
      if (activeReplay.referenceDataset) params.set("referenceDataset", activeReplay.referenceDataset);
    } else {
      params.set("source", "provider");
    }
    setChartLoading(true);
    setError("");
    void (async () => {
      try {
        const response = await fetch(`/api/backtest/candles?${params}`, {
          credentials: "include",
          signal: controller.signal,
          cache: "no-store",
        });
        const data = (await response.json().catch(() => null)) as ReplayResponse | null;
        if (!response.ok || !data?.ok || !data.candles?.length) throw new Error(data?.message || t.loadError);
        if (controller.signal.aborted) return;
        setChartWindow({ timeframe, candles: data.candles, refreshAfter: data.refreshAfter ?? null });
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setTimeframe(fallbackTimeframe);
        setError(loadError instanceof Error ? loadError.message : t.loadError);
      } finally {
        if (!controller.signal.aborted) setChartLoading(false);
      }
    })();
    return () => { controller.abort(); setChartLoading(false); };
  }, [activeReplay, canLoadBroker, canLoadArchive, timeframe, displayedTimeframe, needsChartWindow, chartRevision, loading, replayReady, t.loadError]);

  useEffect(() => {
    if (!sessionId || !activeReplay || timeframe !== displayedTimeframe) return;
    try { localStorage.setItem(chartTimeframeKey(sessionId), displayedTimeframe); } catch { /* Browser preference is optional. */ }
  }, [sessionId, activeReplay, timeframe, displayedTimeframe]);

  useEffect(() => {
    if (replayReady && sessionId) rememberReplayView({ accountId, sessionId });
  }, [accountId, replayReady, sessionId]);

  useEffect(() => {
    const controller = new AbortController();
    const remembered = [readReplayLink(), readReplayView()].find(view =>
      view && accounts.some(account => account.id === view.accountId)) ?? null;
    setReturnReplay(remembered);
    if (remembered) setAccountId(remembered.accountId);
    let timer: number;
    let previousIds = "";
    async function poll() {
      let live: string[] = [];
      let history: string[] = [];
      let archive: string[] = [];
      try {
        const response = await fetch("/api/backtest/candles?view=active-accounts", {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9500)]),
        });
        const data = response.ok ? await response.json() : null;
        if (Array.isArray(data?.accountIds)) live = data.accountIds.filter((id: unknown) => typeof id === "string");
        if (Array.isArray(data?.historicalAccountIds)) history = data.historicalAccountIds.filter((id: unknown) => typeof id === "string");
        if (Array.isArray(data?.archivedAccountIds)) archive = data.archivedAccountIds.filter((id: unknown) => typeof id === "string");
      } catch { /* A failed poll only affects availability of new candles. */ }
      if (controller.signal.aborted) return;
      const key = JSON.stringify([live, history, archive]);
      if (previousIds !== key) {
        setAvailableAccounts({ live, history, archive });
        setAccountId(current => current || live[0] || history[0] || accounts[0]?.id || "");
        previousIds = key;
      }
      timer = window.setTimeout(poll, 2000);
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [accounts]);

  useEffect(() => {
    setMode("live");
    setPlaying(false);
    setPickingStart(false);
    setLiveSnapshot(null);
    return () => replayRequestRef.current?.abort();
  }, [accountId]);

  useEffect(() => {
    if (!canLoadBroker || mode !== "live" || returningToReplay) return;
    const controller = new AbortController();
    let timer: number;
    const params = new URLSearchParams({ view: "live", accountId, symbol, timeframe });
    async function pollLive() {
      try {
        const response = await fetch(`/api/backtest/candles?${params}`, {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        const data = (await response.json().catch(() => null)) as ReplayResponse | null;
        if (!response.ok || !data?.ok || !data.candles?.length) throw new Error(data?.message || t.loadError);
        if (!controller.signal.aborted) setLiveSnapshot({ key: liveKey, candles: data.candles });
      } catch (liveError) {
        if (!controller.signal.aborted) setLiveSnapshot({ key: liveKey, candles: [], error: liveError instanceof Error ? liveError.message : t.loadError });
      }
      if (!controller.signal.aborted) timer = window.setTimeout(pollLive, 3000);
    }
    void pollLive();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [accountId, canLoadBroker, liveKey, mode, returningToReplay, symbol, t.loadError, timeframe]);

  useEffect(() => {
    if (!showHistoricalPreview) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ accountId, symbol, timeframe, endDate, limit: historySize, source: "auto" });
    if (!endDateEdited) params.set("allowLatestReference", "1");
    void (async () => {
      try {
        const response = await fetch(`/api/backtest/candles?${params}`, { cache: "no-store", signal: controller.signal });
        const data = (await response.json().catch(() => null)) as ReplayResponse | null;
        if (!response.ok || !data?.candles?.length || !Number.isInteger(data.replayStartIndex)) {
          throw new Error(data?.message || t.loadError);
        }
        const start = Math.max(1, Math.min(data.replayStartIndex!, data.candles.length));
        if (!controller.signal.aborted) setHistoricalSnapshot({
          key: historicalKey, candles: [...(data.chartHistory ?? []), ...data.candles.slice(0, start)],
          referenceDataset: data.referenceDataset, endDate: data.endDate,
        });
      } catch (previewError) {
        if (!controller.signal.aborted) setHistoricalSnapshot({
          key: historicalKey, candles: [], error: previewError instanceof Error ? previewError.message : t.loadError,
        });
      }
    })();
    return () => controller.abort();
  }, [accountId, endDate, endDateEdited, historicalKey, historySize, showHistoricalPreview, symbol, t.loadError, timeframe]);

  useEffect(() => {
    if (!selectedAccount || mode !== "live") return;
    const controller = new AbortController();
    const params = new URLSearchParams({ accountId });
    const target = returnReplay?.accountId === accountId ? returnReplay : null;
    let waitingForBroker = false;
    async function loadSavedReplay() {
      try {
        if (target) await pendingReplaySaves.get(target.sessionId)?.request;
        if (controller.signal.aborted) return;
        const endpoint = target ? `/api/backtest/sessions/${encodeURIComponent(target.sessionId)}` : `/api/backtest/sessions?${params}`;
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          if (target && response.status === 404) rememberReplayView(null);
          return;
        }
        const data = (await response.json()) as BacktestSessionResponse;
        const session = data.session?.accountId === accountId ? data.session : null;
        const file = session ? await getBacktestImport(session.id).catch(() => undefined) : undefined;
        if (controller.signal.aborted) return;
        setSavedReplay(session);
        setSavedFileSessionId(file && session ? session.id : null);
        if (target && session?.id === target.sessionId) {
          waitingForBroker = !canLoadHistory && !file && !session.referenceDataset;
          if (!waitingForBroker) await enterReplayRef.current(session);
        } else if (target) rememberReplayView(null);
      } catch { /* The live chart remains available if the saved session cannot be read. */ }
      finally {
        if (target && !waitingForBroker && !controller.signal.aborted) {
          clearReplayLink();
          setReturnReplay(null);
        }
      }
    }
    void loadSavedReplay();
    return () => controller.abort();
  }, [accountId, canLoadHistory, mode, returnReplay, selectedAccount]);

  useEffect(() => {
    if (!replayReady || !sessionId || !candles.length || sessionState === "restoring" || playing) return;
    const delay = position?.status === "WON" || position?.status === "LOST" ? 0 : 400;
    const timer = window.setTimeout(() => {
      void queueSessionSave(sessionId, position);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    accountId,
    activeReplay,
    currentCandle?.time,
    playbookId,
    playing,
    position,
    replayReady,
    sessionId,
    speed,
  ]);

  useEffect(() => {
    if (!playing || !sessionId || !candles.length) return;
    const timer = window.setInterval(() => latestSessionSaveRef.current(), 1500);
    return () => window.clearInterval(timer);
  }, [candles.length, playing, sessionId]);

  useEffect(() => {
    mountedRef.current = true;
    const saveBeforeLeaving = () => latestSessionSaveRef.current();
    window.addEventListener("pagehide", saveBeforeLeaving);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("pagehide", saveBeforeLeaving);
      saveBeforeLeaving();
    };
  }, []);

  function loadReplay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || returningToReplay || sessionState === "restoring" || !canSubmitReplay) return;
    if (!csvFile && canResumeReplay) resumeReplay();
    else void enterReplay();
  }

  function resumeReplay() {
    if (hasLoadedReplay) { setError(""); setMode("replay"); }
    else if (savedForAccount) void enterReplay(savedForAccount);
  }

  async function enterReplay(saved?: StoredBacktestSession) {
    replayRequestRef.current?.abort();
    const controller = new AbortController();
    replayRequestRef.current = controller;
    const unstarted = saved && !saved.currentCandleTime && !saved.activePosition && !saved.trades.length;
    const success = await requestReplay(saved ? {
      nextSymbol: saved.symbol, nextTimeframe: saved.timeframe, nextEndDate: saved.endDate,
      nextHistorySize: String(saved.historySize), nextAccountId: accountId,
      nextPlaybookId: playbooks.some(playbook => playbook.id === saved.playbookId) ? saved.playbookId ?? "" : "",
      restoredSession: saved, continueDraft: unstarted ? saved.id : null, signal: controller.signal,
    } : { signal: controller.signal });
    if (success && !controller.signal.aborted) {
      clearReplayLink();
      setReturnReplay(null);
      setMode("replay");
    }
  }
  enterReplayRef.current = enterReplay;

  function returnToLive() {
    latestSessionSaveRef.current();
    rememberReplayView(null);
    clearReplayLink();
    setReturnReplay(null);
    setPlaying(false);
    setPickingStart(false);
    setError("");
    setLiveSnapshot(null);
    setMode("live");
  }

  function selectHistoryFile(file: File | null) {
    setCsvFile(file);
    setFileUtcOffset("0");
    setAuthorizedImport(false);
    setError("");
  }

  function changeTimeframe(nextTimeframe: ChartTimeframe) {
    if (pickingReplayStart) return;
    if (replayReady && activeReplay?.source === "broker" && !canLoadBroker && !canLoadArchive && nextTimeframe !== activeTimeframe) {
      setError(t.offlineTimeframe);
      return;
    }
    if (replayReady && activeReplay?.imported && historicalFrameMs[nextTimeframe] < historicalFrameMs[activeTimeframe]) {
      setError("Import a file at the finer timeframe to replay those candles.");
      return;
    }
    if (nextTimeframe !== timeframe && activeReplay) {
      setPlaying(false);
      setError("");
    } else if (needsChartWindow) {
      setChartRevision((revision) => revision + 1);
    }
    setTimeframe(nextTimeframe);
  }

  function toggleReplayStart() {
    setPlaying(false);
    setPickingStart(value => !value);
  }

  async function startReplayAt(selectedTime?: string) {
    if (!activeReplay || !sessionId || loading) return;
    const nextCandles = selectedTime ? allReplayCandles : candles;
    const startTime = selectedTime ?? activeReplay.startTime;
    const startIndex = selectedTime ? nextCandles.findIndex(candle => candle.time === selectedTime) + 1 : replayStartIndex;
    if (!startIndex || (selectedTime && startIndex >= nextCandles.length)) return;

    replayRequestRef.current?.abort();
    const controller = new AbortController();
    replayRequestRef.current = controller;
    setPlaying(false);
    setLoading(true);
    setError("");
    try {
      await queueSessionSave(sessionId);
      controller.signal.throwIfAborted();
      await saveReplaySession({
        nextSymbol: activeSymbol,
        nextTimeframe: activeTimeframe,
        nextEndDate: activeReplay.endDate,
        nextHistorySize: activeReplay.historySize,
        nextHistoryDays: activeReplay.historyDays,
        nextSpeed: speed,
        nextAccountId: activeReplay.accountId,
        currentTime: nextCandles[startIndex - 1].time,
        startTime,
        referenceDataset: activeReplay.referenceDataset,
        imported: activeImport.current,
        signal: controller.signal,
      });
      if (selectedTime) {
        setCandles(nextCandles);
        setChartHistory([]);
        setReplayStartIndex(startIndex);
        setActiveReplay({ ...activeReplay, startTime });
      }
      setVisibleCount(startIndex);
      setChartWindow(null);
      setPosition(null);
      setPickingStart(false);
    } catch (error) {
      if (!controller.signal.aborted) {
        setSessionState("error");
        setError(error instanceof Error ? error.message : t.sessionSaveError);
      }
    } finally {
      if (replayRequestRef.current === controller) setLoading(false);
    }
  }

  function advanceCandle() {
    const candle = candles[visibleCount];
    if (!replayReady || !candle) return;
    const next = position ? evaluatePositionOnCandle(position, candle, visibleCount) : null;
    if (next && next !== position) {
      setPosition(next);
      if (next.status === "WON" || next.status === "LOST") {
        setPlaying(false);
        if (sessionId) void queueSessionSave(sessionId, next, candle.time);
      }
    }
    setVisibleCount(visibleCount + 1);
  }
  advanceCandleRef.current = advanceCandle;

  function nextCandle() {
    setPlaying(false);
    advanceCandle();
  }

  function createPosition(direction: BacktestDirection) {
    if (!currentCandle) return;
    setPlaying(false);
    const entry = normalizeLevel(currentCandle.close, activeSymbol);
    const distance = initialStopDistance(visibleCandles);
    const stopLoss = normalizeLevel(direction === "LONG" ? entry - distance : entry + distance, activeSymbol);
    const takeProfit = normalizeLevel(direction === "LONG" ? entry + distance * 2 : entry - distance * 2, activeSymbol);
    const placedAtIndex = visibleCount - 1;

    setPosition({
      id: `${Date.now()}-${direction}`,
      direction,
      entry,
      stopLoss,
      takeProfit,
      riskAmount: Math.max(Number(((accountEquity ?? 10_000) * 0.01).toFixed(2)), 0.01),
      status: "OPEN",
      placedAtIndex,
      lastEvaluatedIndex: placedAtIndex,
      openedAtIndex: placedAtIndex,
    });
  }

  function changePositionLevel(level: BacktestPriceLevel, price: number) {
    setPosition((current) => {
      if (!current || current.status === "WON" || current.status === "LOST") return current;
      const replayHasAdvanced = current.lastEvaluatedIndex > current.placedAtIndex;
      if (level === "entry" && current.status === "OPEN" && replayHasAdvanced) return current;

      const next = { ...current, [level]: normalizeLevel(price, activeSymbol) };
      if (replayHasAdvanced) {
        return positionLevelsAreValid(next) ? next : current;
      }

      if (!positionLevelsAreValid(next)) {
        return {
          ...next,
          status: "DRAFT",
          openedAtIndex: undefined,
        };
      }

      const marketPrice = currentCandle?.close ?? next.entry;
      const tolerance = Math.max(Math.abs(marketPrice) * 0.0000001, 0.0000001);
      const status = Math.abs(next.entry - marketPrice) <= tolerance ? "OPEN" : "PENDING";
      return {
        ...next,
        status,
        openedAtIndex: status === "OPEN" ? next.placedAtIndex : undefined,
      };
    });
  }

  function changePositionInput(level: BacktestPriceLevel, value: string) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    changePositionLevel(level, parsed);
  }

  function positionStatusText() {
    if (!position) return "";
    if (!levelsValid) return t.invalidLevels;
    if (position.status === "DRAFT") return t.draft;
    if (position.status === "PENDING") return t.pending;
    if (position.status === "OPEN") return t.open;
    if (position.status === "WON") return t.won;
    return t.lost;
  }

  return (
    <div className="flex flex-col gap-3 lg:h-full lg:min-h-0 lg:flex-1 lg:overflow-hidden" dir={direction}>
      <header className="relative shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-950 lg:hidden">
        <div className="pointer-events-none absolute -top-24 end-0 h-56 w-56 rounded-full bg-violet-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 text-white shadow-md shadow-violet-600/20">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="hidden text-[10px] font-bold uppercase tracking-wide text-violet-600 dark:text-violet-300 xl:block">{t.eyebrow}</div>
              <h1 className="text-lg font-semibold tracking-[-0.02em] text-slate-900 dark:text-white">{t.title}</h1>
              <p className="hidden max-w-3xl truncate text-xs text-slate-500 dark:text-slate-400 2xl:block">{t.description}</p>
            </div>
          </div>
          <div className="inline-flex w-fit items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
            {sessionStatusText}
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 items-stretch gap-3 lg:grid-cols-[250px_minmax(0,1fr)]">
        <form onSubmit={loadReplay} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-950 lg:min-h-0 lg:overflow-y-auto">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <div className="rounded-lg bg-violet-50 p-2 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
              <Database className="h-4 w-4" />
            </div>
            <h2 className="font-semibold text-slate-900 dark:text-white">{t.setup}</h2>
          </div>

          <a className="mt-3 block text-sm font-medium text-violet-600 dark:text-violet-300" href="/dashboard/backtest/history">Inguardy Market Data · Replay without MT5 →</a>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{language==="fa"?"بازپخش بدون کسر اجرا یا اعتبار هوش مصنوعی است. بازه واقعی آرشیو را در لینک بالا ببینید.":"Replay uses 0 runs and 0 AI credits. See available archive dates and frames above."}</p>
          <button type="submit" disabled={loading || returningToReplay || sessionState === "restoring" || !canSubmitReplay} className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 px-4 text-sm font-semibold text-white shadow-md shadow-violet-600/20 transition hover:from-violet-500 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-60">
            {loading || returningToReplay ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {returningToReplay ? (language === "fa" ? "بازیابی بازپخش…" : "Restoring replay…") : loading ? t.loading : csvFile ? (language === "fa" ? "شروع بازپخش فایل" : "Start file replay") : canResumeReplay ? (language === "fa" ? "ادامه از آخرین کندل" : "Resume replay") : replayReady ? (language === "fa" ? "شروع بک‌تست جدید" : "Start new replay") : t.load}
          </button>
          {!csvFile && canResumeReplay && canStartNewReplay && <button type="button" disabled={loading || returningToReplay}
            onClick={() => void enterReplay()} className="mt-2 block text-xs font-semibold text-slate-600 hover:text-blue-600 disabled:opacity-40 dark:text-slate-300">
            {language === "fa" ? "شروع بک‌تست جدید" : "Start new replay"}
          </button>}
          <Link className="mt-2 inline-block text-xs font-semibold text-blue-600 underline dark:text-blue-300" href={reportsHref} onClick={() => latestSessionSaveRef.current()}>
            {language === "fa" ? "گزارش‌های ذخیره‌شده" : "Saved backtest reports"}
          </Link>
          <Link href="/dashboard/backtest/ai" onClick={() => latestSessionSaveRef.current()}
            className="mt-3 flex h-9 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 px-3 text-sm font-semibold text-violet-800 hover:bg-violet-100 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">
            {language === "fa" ? "بکتست هوشمند" : "AI Backtest"}
          </Link>
          <details open={!canStartNewReplay || Boolean(csvFile)} className="mt-3 space-y-2 rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
            <summary className="cursor-pointer font-semibold">{t.fileHistory}</summary>
            <label className="block font-semibold">
              {language === "fa" ? "فایل CSV یا خروجی متاتریدر ۵" : "Historical CSV or MetaTrader 5 export"}
              <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" disabled={loading || sessionState === "restoring"}
                className={cn(inputClass, "block max-w-full")} onChange={event => selectHistoryFile(event.target.files?.[0] ?? null)} />
            </label>
            <p className="break-words leading-5 text-slate-500 dark:text-slate-400">{language === "fa"
              ? "در متاتریدر ۵، پنجرهٔ Symbols را باز کنید (Ctrl+U)، در زبانهٔ Bars تاریخچه را بگیرید و Export Bars را بزنید. کندل‌ها در همین مرورگر ذخیره می‌شوند."
              : "In MT5, open Symbols (Ctrl+U), request history on the Bars tab, then use Export Bars. Imported candles stay in this browser."}</p>
            {csvFile && <>
              <label className="block font-semibold">
                {language === "fa" ? "اختلاف ساعت فایل با UTC (ساعت)" : "File’s UTC offset (hours)"}
                <input type="number" min="-12" max="14" step="0.25" value={fileUtcOffset} onChange={event => setFileUtcOffset(event.target.value)}
                  className={inputClass} dir="ltr" aria-describedby="replay-file-offset" />
              </label>
              <p id="replay-file-offset" className="leading-5 text-slate-500 dark:text-slate-400">{language === "fa"
                ? "اگر زمان‌ها منطقهٔ زمانی ندارند، اختلاف ساعت سرور بروکر با UTC را وارد کنید."
                : "For timestamps without a time zone, enter the broker server’s offset from UTC."}</p>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={authorizedImport} onChange={event => setAuthorizedImport(event.target.checked)} />
                {language === "fa" ? "اجازهٔ استفاده از این فایل را دارم." : "I am authorized to use this historical file."}
              </label>
            </>}
          </details>

          {error ? <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <label className="col-span-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.account}
              <select
                value={accountId}
                disabled={loading || returningToReplay}
                onChange={(event) => {
                  latestSessionSaveRef.current();
                  rememberReplayView(null);
                  clearReplayLink();
                  setReturnReplay(null);
                  setAccountId(event.target.value);
                  if (!endDateEdited) setEndDate(yesterdayUtc());
                  setEndDateEdited(false);
                  setError("");
                }}
                className={inputClass}
              >
                <option value="" disabled>{t.noAccount}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {[account.broker || account.name, account.accountSuffix && `••${account.accountSuffix}`, account.accountType || account.platform].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </select>
            </label>
            {selectedAccount && !canLoadBroker && !replayReady && !historical?.referenceDataset && (
              <p className="col-span-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
                {canLoadHistory ? t.savedBrokerHistory : canLoadReference ? t.referenceHistory : t.csvEmpty}
              </p>
            )}

            {selectedAccount ? (
              <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-900/80">
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  <span className="truncate">{selectedAccount.broker || selectedAccount.platform || selectedAccount.name}</span>
                  <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-200">
                    {t.accountType}: {selectedAccount.accountType || selectedAccount.platform || "—"}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10px]">
                  {([
                    [t.balance, selectedAccount.balance, selectedAccount.currency],
                    [t.equity, replayReady ? replayEquity : selectedAccount.equity, selectedAccount.currency],
                    [t.margin, selectedAccount.margin, selectedAccount.currency],
                    [t.freeMargin, replayReady ? replayFreeMargin : selectedAccount.freeMargin, selectedAccount.currency],
                    [t.marginLevel, selectedAccount.marginLevel, "%"],
                  ] as const).map(([label, value, suffix]) => (
                    <div key={label} className="min-w-0 rounded-lg bg-white px-2 py-1.5 dark:bg-slate-800">
                      <div className="truncate text-slate-400">{label}</div>
                      <div className="mt-0.5 truncate font-bold tabular-nums text-slate-800 dark:text-slate-100" dir="ltr">
                        {formatAccountNumber(value)} {value === null ? "" : suffix}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.symbol}
              <select value={symbol} onChange={(event) => setSymbol(event.target.value)} className={inputClass} dir="ltr">
                {SYMBOLS.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.timeframe}
              <select value={timeframe} onChange={(event) => changeTimeframe(event.target.value as ChartTimeframe)} disabled={loading || chartLoading} className={inputClass} dir="ltr">
                {TIMEFRAMES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>

            <label className="col-span-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.endDate}
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute start-3 top-1/2 mt-1 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input type="date" max={todayUtc()} value={endDate} onChange={(event) => {
                  setEndDateEdited(true);
                  setEndDate(event.target.value);
                }} className={cn(inputClass, "ps-10")} required={!csvFile} />
              </div>
              {!csvFile && !canLoadBroker && canLoadReference && endDateEdited && endDate > replayReference.lastDate && historical?.error && (
                <button type="button" className="mt-1 text-xs text-blue-600 underline" onClick={() => setEndDate(replayReference.lastDate)}>
                  {t.useReferenceDate} ({replayReference.lastDate})
                </button>
              )}
              {csvFile && <span className="mt-1 block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                {language === "fa" ? "خالی بگذارید تا تاریخ آخرین کندل کامل فایل استفاده شود." : "Leave blank to use the date of the file’s last complete candle."}
              </span>}
            </label>

            <label className="col-span-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.playbook}
              <select value={playbookId} onChange={(event) => setPlaybookId(event.target.value)} className={inputClass}>
                <option value="">{t.noPlaybook}</option>
                {playbooks.map((playbook) => <option key={playbook.id} value={playbook.id}>{playbook.name}</option>)}
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t.history}
              <select value={historySize} onChange={(event) => setHistorySize(event.target.value)} className={inputClass} dir="ltr">
                {REPLAY_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
          </div>

          {shownHistory?.length ? <p className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            {language === "fa" ? "بازهٔ نمودار" : "Chart dates"}{" "}
            <span dir="ltr" className="inline-block tabular-nums">{shownHistory[0].time.slice(0, 10)} – {shownHistory.at(-1)!.time.slice(0, 10)}</span>
          </p> : null}
          <p className="mt-2 text-[11px] leading-5 text-slate-500 dark:text-slate-400">{t.pastHistory}</p>
          {replayReady && <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            {language === "fa" ? `کندل‌های قبل از شروع: ${chartHistory.length + replayStartIndex}` : `${chartHistory.length + replayStartIndex} candles before replay`}
          </p>}
        </form>

        <section ref={replayPanelRef} className={cn(
          "group/replay grid min-h-0 min-w-0 gap-2 lg:grid-rows-[auto_minmax(0,1fr)_auto]",
          "[&:fullscreen]:grid-cols-1 [&:fullscreen]:grid-rows-[auto_minmax(0,1fr)_auto] [&:fullscreen]:gap-0 [&:fullscreen]:overflow-auto [&:fullscreen]:[direction:ltr]",
          replayReady && position
            ? "lg:grid-cols-[minmax(0,1fr)_250px] [&:fullscreen]:grid-rows-[auto_minmax(20rem,1fr)_auto_auto] md:[&:fullscreen]:grid-cols-[minmax(0,1fr)_250px] md:[&:fullscreen]:grid-rows-[auto_minmax(14rem,1fr)_auto]"
            : "lg:grid-cols-1"
        )}>
          <div dir={direction} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm group-[:fullscreen]/replay:col-start-1 group-[:fullscreen]/replay:row-start-1 group-[:fullscreen]/replay:rounded-none dark:border-slate-800 dark:bg-slate-950 sm:flex-row sm:items-center sm:justify-between lg:col-start-1 lg:row-start-1">
            {replayReady ? <><div className="flex items-center gap-3">
              <div className="rounded-xl bg-slate-100 p-2.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Crosshair className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{t.positionTools}</div>
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{t.chartTools}</p>
                {replayReady && (activeReplay?.imported || activeReplay?.source === "broker") && <p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {activeReplay.source === "broker" ? t.brokerHistory : language === "fa" ? "دادهٔ تاریخی واردشده" : "User-imported historical data"}
                </p>}
                {activeReplay?.source === "broker" && !canLoadBroker && <p role="status" className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t.offlineReplay}</p>}
                {activeReplay?.referenceDataset && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t.referenceHistory} · <a className="underline" href={replayReference.url} target="_blank" rel="noreferrer">{replayReference.name}</a>
                  {" · "}<a className="underline" href={replayReference.licenseUrl} target="_blank" rel="noreferrer">{replayReference.license}</a>
                  {(displayedTimeframe === "H4" || displayedTimeframe === "D1") && <> · {t.referenceDerived}</>}
                </p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => createPosition("LONG")} disabled={!replayReady || !currentCandle || pickingReplayStart || loading} className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40">
                <TrendingUp className="h-4 w-4" />
                {t.longPosition}
              </button>
              <button type="button" onClick={() => createPosition("SHORT")} disabled={!replayReady || !currentCandle || pickingReplayStart || loading} className="inline-flex h-9 items-center gap-2 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-40">
                <TrendingDown className="h-4 w-4" />
                {t.shortPosition}
              </button>
              <button type="button" onClick={() => setPosition(null)} disabled={!replayReady || !position || pickingReplayStart || loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800">
                <Trash2 className="h-4 w-4" />
                {t.clearPosition}
              </button>
              <button type="button" onClick={returnToLive} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-emerald-200 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/10">
                <Activity className="h-4 w-4" />{canLoadBroker
                  ? language === "fa" ? "بازگشت به چارت زنده" : "Back to live chart"
                  : language === "fa" ? "خروج از بازپخش" : "Exit replay"}
              </button>
            </div>
            </> : <>
              <div className="flex min-h-9 items-center gap-2 px-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <Activity className={cn("h-4 w-4", live?.candles.length ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400")} />
                <span>{selectedAccount?.broker || "MetaTrader 5"}</span>
                {showHistoricalPreview && <span className="text-xs font-normal text-slate-500 dark:text-slate-400">{t.historicalPreview}</span>}
                {historical?.referenceDataset && <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  {historical.endDate} · {t.referenceHistory} · <a className="underline" href={replayReference.url} target="_blank" rel="noreferrer">{replayReference.name}</a>
                  {" · "}<a className="underline" href={replayReference.licenseUrl} target="_blank" rel="noreferrer">{replayReference.license}</a>
                  {(timeframe === "H4" || timeframe === "D1") && <> · {t.referenceDerived}</>}
                </span>}
              </div>
              {!returningToReplay && canResumeReplay && <button type="button" disabled={loading}
                onClick={resumeReplay}
                className="hidden h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 group-[:fullscreen]/replay:inline-flex dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                <Play className="h-4 w-4" />{language === "fa" ? "ادامهٔ بازپخش" : "Resume replay"}
              </button>}
            </>}
          </div>

          <ReplayChart
            live={!replayReady && !returningToReplay && !showHistoricalPreview}
            chartKey={!replayReady ? `live:${accountId}` : undefined}
            sessionId={replayReady ? sessionId : null}
            symbol={replayReady ? activeSymbol : symbol}
            timeframe={pickingReplayStart ? activeTimeframe : replayReady ? displayedTimeframe : timeframe}
            candles={pickingReplayStart ? loading ? [] : allReplayCandles : replayReady ? chartCandles : historical?.candles ?? live?.candles ?? []}
            emptyMessage={showHistoricalPreview ? historical?.error || t.empty : canLoadBroker ? live?.error || t.empty : t.csvEmpty}
            loadingMessage={showHistoricalPreview && !loading ? t.loadingHistoricalPreview : loading || returningToReplay || replayReady ? t.chartLoading : language === "fa" ? "دریافت کندل‌های زنده از MT5…" : "Loading live MT5 candles…"}
            loading={loading || returningToReplay || (replayReady ? chartLoading && timeframe !== displayedTimeframe : (canLoadBroker && !live) || (showHistoricalPreview && !historical))}
            language={language}
            onTimeframeChange={changeTimeframe}
            onPause={() => setPlaying(false)}
            startPicker={replayReady && sessionId && allReplayCandles.length > 1 ? {
              active: pickingReplayStart,
              onToggle: toggleReplayStart,
              onSelect: time => void startReplayAt(time),
            } : undefined}
            position={replayReady ? position : null}
            onPositionChange={changePositionLevel}
            entryLocked={positionHasAdvanced}
            fullscreenContainerRef={replayPanelRef}
            className="lg:col-start-1 lg:row-start-2 group-[:fullscreen]/replay:col-start-1 group-[:fullscreen]/replay:row-start-2 group-[:fullscreen]/replay:h-full group-[:fullscreen]/replay:rounded-none group-[:fullscreen]/replay:border-0"
          />

          {replayReady && position && !pickingReplayStart ? (
            <div dir={direction} className={cn(
              "min-w-0 rounded-xl border bg-white p-3 shadow-sm dark:bg-slate-950 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto",
              "group-[:fullscreen]/replay:col-start-1 group-[:fullscreen]/replay:row-start-4 group-[:fullscreen]/replay:rounded-none md:group-[:fullscreen]/replay:col-start-2 md:group-[:fullscreen]/replay:row-span-3 md:group-[:fullscreen]/replay:row-start-1 md:group-[:fullscreen]/replay:min-h-0 md:group-[:fullscreen]/replay:overflow-y-auto",
              levelsValid ? "border-slate-200 dark:border-slate-800" : "border-rose-300 dark:border-rose-500/40"
            )}>
              <div className="flex flex-col gap-3">
                <div className="grid flex-1 grid-cols-2 gap-2.5">
                  {([
                    ["entry", t.entry, position.entry],
                    ["stopLoss", t.stopLoss, position.stopLoss],
                    ["takeProfit", t.takeProfit, position.takeProfit],
                  ] as const).map(([level, label, value]) => (
                    <label key={level} className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {label}
                      <input
                        type="number"
                        step="any"
                        value={value}
                        disabled={position.status === "WON" || position.status === "LOST" || (level === "entry" && position.status === "OPEN" && positionHasAdvanced)}
                        onChange={(event) => changePositionInput(level, event.target.value)}
                        className={cn(inputClass, "tabular-nums", level === "stopLoss" ? "text-rose-600 dark:text-rose-300" : level === "takeProfit" ? "text-emerald-600 dark:text-emerald-300" : "text-blue-600 dark:text-blue-300")}
                        dir="ltr"
                      />
                    </label>
                  ))}
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {t.riskAmount}
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={position.riskAmount}
                      disabled={position.status === "WON" || position.status === "LOST"}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value) && value > 0) setPosition((current) => current ? { ...current, riskAmount: value } : current);
                      }}
                      className={cn(inputClass, "tabular-nums")}
                      dir="ltr"
                    />
                  </label>
                </div>

              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-900">
                  <div className="text-[11px] font-semibold text-slate-500">{t.riskReward}</div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-slate-900 dark:text-white" dir="ltr">1:{riskReward.toFixed(2)}</div>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-900">
                  <div className="text-[11px] font-semibold text-slate-500">{t.liveResult}</div>
                  <div className={cn("mt-1 text-base font-semibold tabular-nums", liveR > 0 ? "text-emerald-600 dark:text-emerald-300" : liveR < 0 ? "text-rose-600 dark:text-rose-300" : "text-slate-900 dark:text-white")} dir="ltr">
                    {resultLabel(liveR)} · {liveAmount > 0 ? "+" : ""}{liveAmount.toFixed(2)} USD
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-900">
                  <div className="text-[11px] font-semibold text-slate-500">Status</div>
                  <div className={cn("mt-1 text-sm font-semibold", position.status === "WON" ? "text-emerald-600" : position.status === "LOST" || !levelsValid ? "text-rose-600" : position.status === "OPEN" ? "text-blue-600" : "text-amber-600")}>{positionStatusText()}</div>
                </div>
              </div>

              <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                {t.noRealOrder}
              </div>
            </div>
          ) : null}

          {replayReady && <div dir={direction} className="rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-950 lg:col-start-1 lg:row-start-3 group-[:fullscreen]/replay:col-start-1 group-[:fullscreen]/replay:row-start-3 group-[:fullscreen]/replay:rounded-none">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setPlaying((value) => !value)} disabled={!replayReady || !candles.length || replayFinished || pickingReplayStart || loading} className="inline-flex h-10 min-w-24 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40">
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {playing ? t.pause : t.play}
                </button>
                <button type="button" onClick={nextCandle} disabled={!replayReady || !candles.length || replayFinished || pickingReplayStart || loading} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                  <StepForward className="h-4 w-4" />
                  {t.next}
                </button>
                <button type="button" onClick={() => void startReplayAt()} disabled={!replayReady || !sessionId || !candles.length || pickingReplayStart || loading} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                  <RotateCcw className="h-4 w-4" />
                  {t.reset}
                </button>
                <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                  {t.speed}
                  <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))} className="bg-transparent text-sm font-semibold outline-none" dir="ltr">
                    <option value="1200">0.5×</option>
                    <option value="700">1×</option>
                    <option value="350">2×</option>
                    <option value="150">4×</option>
                  </select>
                </label>
              </div>

              <div className="min-w-0 text-sm text-slate-600 dark:text-slate-300">
                <div className="font-semibold text-slate-900 dark:text-white">
                  {replayReady && candles.length ? `${t.candle} ${revealedReplayCount} ${t.of} ${replayCandleCount}` : t.noData}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {replayReady && candles.length ? `${t.currentCandle}: ${formatCandleTime(currentCandle?.time, language)}` : t.ready}
                  {activeReplay && displayedTimeframe !== activeTimeframe && <span className="ms-2">{t.replayTimeframe} <bdi>{activeTimeframe}</bdi></span>}
                </div>
              </div>
            </div>

            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-[width] duration-200" style={{ width: `${progress}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <LockKeyhole className="h-3.5 w-3.5 text-emerald-500" />
                {replayFinished ? t.finished : `${hiddenCount} ${t.hidden}`}
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold tabular-nums" dir="ltr">
                <span>{t.trades}: {sessionSummary.totalTrades}</span>
                <span>{t.winRate}: {sessionSummary.winRate.toFixed(0)}%</span>
                <span className={sessionSummary.netProfitLoss > 0 ? "text-emerald-600" : sessionSummary.netProfitLoss < 0 ? "text-rose-600" : ""}>
                  {t.netPnl}: {sessionSummary.netProfitLoss > 0 ? "+" : ""}{sessionSummary.netProfitLoss.toFixed(2)} USD
                </span>
                <span className={sessionSummary.netR > 0 ? "text-emerald-600" : sessionSummary.netR < 0 ? "text-rose-600" : ""}>
                  {t.totalR}: {sessionSummary.netR > 0 ? "+" : ""}{sessionSummary.netR.toFixed(2)}R
                </span>
                <span>{Math.round(progress)}%</span>
              </div>
            </div>
          </div>}

          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800 group-[:fullscreen]/replay:hidden dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200 lg:hidden">
            {t.phaseNote}
          </p>
        </section>
      </div>
    </div>
  );
}

