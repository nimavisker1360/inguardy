import {advancedReport} from "@/lib/ai-backtest/research"
import {runBalance} from "./allowance"
import { optimize, variant } from "@/lib/ai-backtest/optimizer";
import {getUserEntitlements} from "@/server/entitlements";
import {billedJob,closeExpired,finishScope} from '@/server/ai/meter'
import {jobLimits,canAccessFeature} from "@/server/entitlements";
import { isDeepStrictEqual } from "node:util";
import { blueprintSchema, ready, pickStrategy, type ComposeInput } from "@/lib/playbooks/blueprint";
import { assertStrategyText, composePlaybook } from "./interpret";
import { getActiveSubscription } from "@/lib/active-subscription";
import { getAdminEmails } from "@/lib/subscription-policy";
import {
  authorize,
  planLimits,
  checkLimits,
  marketConfig,
  checkLicense,
  rightsPermit,
} from "@/server/market/policy";
import { MarketDataService } from "@/server/market/history-service";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { checkAction } from "@/server/ai/action-access";
import { jobScope } from "./job-scope";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type AiBacktestJob } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  extractionSchema,
  extractRequestSchema,
  rulesSchema,
  runRequestSchema,
  engineVersion,
  type ExtractRequest,
  type Extraction,
  type Rules,
} from "@/lib/ai-backtest/rules";
import { responseLanguages, type ResponseLanguage } from "@/lib/ai-backtest/options";
import { validateStrategy } from "@/lib/ai-backtest/validation";
import { buildIndicatorSeries, runBacktest, type BacktestReport } from "@/lib/ai-backtest/engine";
import { aiQuotaResponse } from "@/server/ai/daily-quota";
import { OpenAiClientError, type AiUsage } from "@/server/ai/openai-client";
import { explainResult, interpretStrategy } from "./interpret";
import { collectBars, inspectBroker } from "./broker";
import { historicalFrameMs } from "@/lib/historical-csv";
import { loadBacktestHistory, type Dataset } from "./history";

export class BacktestRequestError extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message);
  }
}

// A standalone worker has no Next.js session. Recheck the current entitlement by job owner.
async function requireMarketAccess(userId: string) {
  const subscription = await getActiveSubscription(userId);
  if (subscription?.plan.aiAnalysis) return;
  const owner = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
  if (owner && (owner.role === "ADMIN" || getAdminEmails().includes(owner.email.trim().toLowerCase()))) return;
  throw new BacktestRequestError("AI Backtest is unavailable on the current plan.", 403);
}

const summarySelect = {
  id: true,
  kind: true,
  status: true,
  stage: true,
  error: true,
  attempt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AiBacktestJobSelect;
type Kind = "compose" | "extract" | "run" | "explain";
type ExtractInput = { editionId?: string; request: ExtractRequest; originalText: string };
type RunInput = {
  grid?:boolean;
  editionId?: string;
  parentId?: string;
  alternate?: boolean;
  rules: Rules;
  extractionId: string;
  engineVersion: string;
  responseLanguage?: ResponseLanguage;
};
type ExplainInput = { runId: string; language: ResponseLanguage };
export type RunOutput = {
  optimization?: Awaited<ReturnType<typeof optimize>>;
  elapsedMs?: number;
  validation?: Awaited<ReturnType<typeof validateStrategy>>;
  dataset: Dataset;
  main: BacktestReport;
  evaluation: BacktestReport | null;
  engineVersion: string;
};

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value));
}

function validationError(error: z.ZodError) {
  return new BacktestRequestError(
    error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join(".") || "Rules"} — ${issue.message}`)
      .join("\n"),
  );
}

export function canRunExtraction(extraction: Extraction) {
  return (
    !Object.values(extraction.management ?? {}).some(Boolean) &&
    extraction.unresolvedQuestions.length === 0 &&
    extraction.unsupportedConcepts.length === 0 &&
    extraction.stopLoss !== null &&
    extraction.positionSizing !== null &&
    (extraction.longEntry.length > 0 || extraction.shortEntry.length > 0)
  );
}

function jobFeature(kind:string){
  return kind==="compose"?"strategy":kind==="explain"?"explain":"backtest"
}
async function requireJobAction(userId: string, kind: string) {
  if (kind === "run") return;
  const feature = kind === "compose" ? "Create with AI" : kind === "explain" ? "Backtest Report" : "AI Backtest";
  if (!await checkAction(userId, feature)) throw new BacktestRequestError("AI action unavailable.", 403);
}
async function queue(
  userId: string,
  kind: Kind,
  input: ExtractInput | RunInput | ExplainInput | ComposeInput,
  csv: string | null = null,
) {
  if(!await canAccessFeature(userId,jobFeature(kind))||("rules" in input&&input.rules.dataSource.kind!=="csv"&&!await canAccessFeature(userId,"history")))throw new BacktestRequestError("Feature unavailable.",403)
  await requireJobAction(userId, kind);
  const capacity=await jobLimits(userId);const limits = await planLimits(userId);
  if(kind==="run"&&!capacity.runs)throw new BacktestRequestError("Simulation access unavailable.",403)
  if ("rules" in input)
    try {
      checkLimits(input.rules, limits);
      if (input.rules.dataSource.kind === "inguardy") await authorize(input.rules, userId);
    } catch (error) {
      throw new BacktestRequestError(error instanceof Error ? error.message : "History unavailable.");
    }
  // Stamp queued work so disabling a tester cannot turn a queued simulation into a paid request.
  const sandboxOwner=personalSandbox(userId);
  const payload = json(sandboxOwner?{...input,sandboxOwner}:input);
  // The report language preference is separate from the simulation's inputs.
  const identity =
    "rules" in input
      ? {
          sandboxOwner: sandboxOwner ?? undefined,
          parentId: input.parentId,
          grid: input.grid || undefined,
          rules: input.rules,
          extractionId: input.extractionId,
          engineVersion: input.engineVersion,
        }
      : payload;
  const requestKey = createHash("sha256")
    .update(engineVersion + (kind === "run" ? "" : (process.env.OPENAI_MODEL ?? "default")))
    .update(JSON.stringify(identity))
    .update("\0")
    .update(csv ?? "")
    .digest("hex");
  return prisma.$transaction(async (tx) => {
    // Serialize per-owner submissions so concurrent clicks cannot bypass limits or duplicate work.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-backtest:${userId}`}, 0))`;
    const existing = await tx.aiBacktestJob.findUnique({
      where: { userId_kind_requestKey: { userId, kind, requestKey } },
      select: summarySelect,
    });
    if (existing) return existing;
    if (
      kind === "compose" &&
      (await tx.aiBacktestJob.count({
        where: { ...jobScope(userId), kind, createdAt: { gte: new Date(Date.now() - 60000) } },
      })) >= capacity.draftsPerMinute
    )
      throw new BacktestRequestError("Wait a minute before requesting another draft.", 429);
    const active = await tx.aiBacktestJob.count({ where: { ...jobScope(userId), status: { in: ["queued", "running"] } } });
    if (active >= (Math.min(limits.concurrent??Infinity,capacity.concurrent)))
      throw new BacktestRequestError("Please wait for an existing backtest task to finish.", 429);
    const since = new Date(Date.now() - 86_400_000);
    if (
      kind !== "run" &&
      limits.ai !== undefined &&
      (await tx.aiBacktestJob.count({
        where: {
          ...jobScope(userId),
          kind: { in: ["extract", "explain", "compose"] },
          OR: [{ stage: null }, { stage: { not: "reused" } }],
          createdAt: { gte: since },
        },
      })) >= limits.ai
    )
      throw new BacktestRequestError("AI Backtest plan allowance reached.", 429);
    if(kind==="run" && (await runBalance(tx,userId,Math.min(limits.runs??Infinity,capacity.runs))).remaining===0)
      throw new BacktestRequestError("Rolling 24-hour backtest allowance reached.", 429);
    return tx.aiBacktestJob.create({
      data: {
        id: randomUUID(),
        userId,
        kind,
        requestKey,
        input: payload,
        csv,
        ...("rules" in input && input.editionId
          ? { simulations: { create: { editionId: input.editionId, kind: "exact" } } }
          : {}),
      },
      select: summarySelect,
    });
  });
}

export function queueComposition(userId: string, input: ComposeInput) {
  try {
    assertStrategyText(input);
  } catch {
    throw new BacktestRequestError("Remove credentials, account numbers, links and private information.");
  }
  if (JSON.stringify(input).length > 20000) throw new BacktestRequestError("Shorten the strategy or the answers.");
  return queue(userId, "compose", input);
}
export async function queueExtraction(userId: string, data: unknown) {
  const parsed = extractRequestSchema.safeParse(data);
  if (!parsed.success) throw validationError(parsed.error);
  const request = parsed.data;
  let originalText = request.text;
  let editionId: string | undefined;
  if (request.playbookId) {
    if(!await canAccessFeature(userId,"playbooks"))throw new BacktestRequestError("Playbooks unavailable.",403)
    const strategy = await prisma.playbookStrategy.findFirst({
      where: { id: request.playbookId, userId, isActive: true, archivedAt: null },
      select: {
        version: true,
        name: true,
        description: true,
        marketType: true,
        symbols: true,
        timeframes: true,
        direction: true,
        riskPerTrade: true,
        minRiskReward: true,
        tradingStyle: true,
        maxDailyRisk: true,
        maxTradesPerDay: true,
        maxOpenPositions: true,
        psychologyRules: true,
        entryRules: true,
        exitRules: true,
        riskRules: true,
        setupRules: true,
        managementRules: true,
        sessionFilter: true,
        newsFilter: true,
        htfBias: true,
        rules: {
          orderBy: { sortOrder: "asc" },
          select: { title: true, description: true, isRequired: true, section: true },
        },
      },
    });
    if (!strategy) throw new BacktestRequestError("This Playbook is unavailable.", 404);
    const bookId = request.playbookId;
    const edition = await prisma.playbookEdition.upsert({
      where: { strategyId_version: { strategyId: bookId, version: strategy.version } },
      create: { userId, strategyId: bookId, version: strategy.version, snapshot: json(strategy) },
      update: {},
    });
    if (edition.blueprint && !ready(blueprintSchema.parse(edition.blueprint)))
      throw new BacktestRequestError(
        "Resolve this Playbook's conditions using Edit with AI before running a test.",
      );
    if (!request.text.trim() && !edition.blueprint) editionId = edition.id;
    originalText = `Playbook\n${JSON.stringify(strategy)}${originalText ? `\nUser instructions or overrides\n${originalText}` : ""}`;
  }
  if (originalText.length > 16000)
    throw new BacktestRequestError("Shorten the strategy or Playbook before extracting rules.");
  try {
    assertStrategyText([originalText, request.answers]);
  } catch {
    throw new BacktestRequestError("Remove private information before extraction.");
  }
  return queue(userId, "extract", { request, originalText, editionId });
}

export async function queueRun(userId: string, data: unknown) {
  const parsed = runRequestSchema.safeParse(data);
  if (!parsed.success) throw validationError(parsed.error);
  const { extractionId, settings, strategy, reuseRunId } = parsed.data;
  let csv = parsed.data.csv;
  const extraction = await prisma.aiBacktestJob.findFirst({
    where: { id: extractionId, ...jobScope(userId), kind: "extract", status: "completed" },
    select: { output: true, input: true },
  });
  if (!extraction) throw new BacktestRequestError("Review a completed strategy extraction first.", 404);
  const input = extraction.input as unknown as ExtractInput;
  const result = extractionSchema.parse(extraction.output);
  if (!canRunExtraction(result))
    throw new BacktestRequestError("Resolve all questions and unsupported rules before running the test.");
  if (
    settings.market !== input.request.source.market ||
    settings.symbol !== input.request.source.symbol ||
    settings.timeframe !== input.request.source.timeframe
  ) {
    throw new BacktestRequestError(
      "Market, symbol or timeframe changed. Extract and review the rules for the new instrument first.",
    );
  }
  if (!csv && reuseRunId && settings.dataSource.kind === "csv") {
    const previous = await prisma.aiBacktestJob.findFirst({
      where: { id: reuseRunId, ...jobScope(userId), kind: "run" },
      select: { csv: true, input: true },
    });
    const previousRules = (previous?.input as unknown as RunInput | undefined)?.rules;
    if (
      previousRules?.dataSource.kind === "csv" &&
      previousRules.dataSource.filename === settings.dataSource.filename &&
      previousRules.symbol === settings.symbol &&
      previousRules.timeframe === settings.timeframe
    )
      csv = previous?.csv ?? null;
  }
  if ((settings.dataSource.kind === "csv") !== Boolean(csv))
    throw new BacktestRequestError("Attach the OHLC file for the selected source.");
  if (settings.dataSource.kind === "mt5") {
    const allowed = await prisma.mt5DirectConnection.count({
      where: {
        userId,
        accountId: settings.dataSource.accountId,
        enabled: true,
        platform: "MT5",
        credentialEncrypted: { not: null },
        account: { userId },
      },
    });
    if (!allowed) throw new BacktestRequestError("This MT5 source is unavailable.", 404);
  }
  const rules = rulesSchema.safeParse({
    ...settings,
    ...strategy,
    schemaVersion: 1,
    originalText: input.originalText,
    detectedLanguage: result.detectedLanguage,
    entryTiming: "nextOpenAfterClose",
    orderType: "market",
    maxConcurrentPositions: 1,
    assumptions: result.assumptions,
    unresolvedQuestions: [],
    unsupportedConcepts: [],
  });
  if (!rules.success) throw validationError(rules.error);
  const responseLanguage = parsed.data.responseLanguage ?? input.request.language;
  return queue(
    userId,
    "run",
    {
      rules: rules.data,
      extractionId,
      engineVersion,
      editionId: isDeepStrictEqual(pickStrategy(result), pickStrategy(strategy)) ? input.editionId : undefined,
      ...(responseLanguage === "auto" ? {} : { responseLanguage }),
    },
    csv,
  );
}

export async function compareFrame(userId:string,id:string,timeframe:Rules["timeframe"]){
 if(!await canAccessFeature(userId,"backtest","advanced") || (await planLimits(userId)).advanced===false)
  throw new BacktestRequestError("Advanced analysis required.",403)
 const base=await prisma.aiBacktestJob.findFirst({where:{id,...jobScope(userId),status:"completed",kind:"run"},select:{input:true}})
 if(!base)throw new BacktestRequestError("Report unavailable.",404)
 const source=base.input as unknown as RunInput
 if(source.engineVersion!==engineVersion||source.rules.dataSource.kind!=="inguardy"||source.rules.timeframe===timeframe)
   throw new BacktestRequestError("Select a different timeframe on an archived run.")
 const parsed=rulesSchema.safeParse({...source.rules,timeframe})
 if(!parsed.success)throw validationError(parsed.error)
 return queue(userId,"run",{engineVersion,rules:parsed.data,extractionId:source.extractionId,parentId:id,alternate:true})
}

export async function optimizerAccess(userId:string){
  if(process.env.INGUARDY_OPTIMIZER!=="true")return false;
  const a=await getUserEntitlements(userId);
  return a.sku.startsWith("FULL_PATH_") && await canAccessFeature(userId,"optimizer") &&
    await canAccessFeature(userId,"backtest","advanced") && (await planLimits(userId)).advanced!==false;
}
export async function branchRun(userId: string, id: string, action: "london" | "target" | "repeat" | "optimize" | "grid" | "confirm") {
  const parent = await prisma.aiBacktestJob.findFirst({
    where: { id, ...jobScope(userId), kind: "run", status: "completed" },
    select: { input: true, csv: true },
  });
  if (!parent) throw new BacktestRequestError("Report unavailable.", 404);
  const input = parent.input as unknown as RunInput;
  const rules = rulesSchema.parse(input.rules);
  if (input.engineVersion !== engineVersion)
    throw new BacktestRequestError("Review this legacy run in the current engine first.");
  if(action==="grid"||action==="confirm"){
    if(!await optimizerAccess(userId))throw new BacktestRequestError("Optimizer unavailable.",403);
    const record=await prisma.aiBacktestJob.findFirstOrThrow({where:{id,...jobScope(userId)},select:{output:true}});
    const report=record.output as unknown as RunOutput;
    if(action==="confirm"){
      const choice=report.optimization?.test;
      if(!choice?.count)throw new BacktestRequestError("No held-out trades.");
      return queue(userId,"run",{...input,grid:false,alternate:false,editionId:undefined,parentId:id,rules:variant(rules,choice.factor,choice.reward)},parent.csv);
    }
    if(input.grid||report.dataset.missing||report.dataset.main.candles.length>12000||Date.parse(rules.endDate)-Date.parse(rules.startDate)<11*86400000)
      throw new BacktestRequestError("Choose a complete baseline with 12 or more days and at most 12,000 bars.");
    rules.validation=true;
  }
  if(action==="optimize"){
    if(!await canAccessFeature(userId,"backtest","advanced") || (await planLimits(userId)).advanced===false)throw new BacktestRequestError("Advanced analysis required.",403)
    if(Date.parse(rules.endDate)-Date.parse(rules.startDate)<11*86400000)throw new BacktestRequestError("Choose a longer sample with at least 12 trading days.")
    rules.validation=true
  }
  if (action === "london") {
    rules.timezone = "Europe/London";
    rules.session = { start: "08:00", end: "16:00", closeAtEnd: false };
  }
  if (action === "target") rules.takeProfit = { unit: "R", value: 1.5 };
  const revised = rulesSchema.parse(rules);
  return queue(
    userId,
    "run",
    { ...input, grid:action==="grid", alternate:false, editionId: action === "repeat" ? input.editionId : undefined, parentId: id, rules: revised },
    parent.csv,
  );
}

export async function queueExplanation(userId: string, runId: string, language: ExplainInput["language"]) {
  const run = await prisma.aiBacktestJob.findFirst({
    where: { id: runId, ...jobScope(userId), kind: "run", status: "completed" },
    select: { id: true },
  });
  if (!run) throw new BacktestRequestError("This completed test is unavailable.", 404);
  return queue(userId, "explain", { runId, language });
}

export async function listJobs(userId: string) {
  return prisma.aiBacktestJob
    .findMany({
      where: { ...jobScope(userId), kind: { in: ["extract", "run"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 40,
      select: { ...summarySelect, input: true },
    })
    .then((rows) =>
      rows.map(({ input, ...row }) => {
        const context =
          row.kind === "run"
            ? (input as unknown as RunInput).rules
            : (input as unknown as ExtractInput).request.source;
        const period = row.kind === "run" ? (input as unknown as RunInput).rules : null;
        return {
          ...row,
          grid: row.kind==="run" && !!(input as unknown as RunInput).grid,
          symbol: context.symbol,
          timeframe: context.timeframe,
          source: period?.dataSource.kind,
          days: period ? (Date.parse(period.endDate) - Date.parse(period.startDate)) / 86400000 + 1 : undefined,
        };
      }),
    );
}

export async function changeJob(userId: string, id: string, action: "cancel" | "retry") {
  if (action === "retry") {
    const target = await prisma.aiBacktestJob.findFirst({
      where: { id, ...jobScope(userId) }, select: { kind: true },
    });
    if (!target) throw new BacktestRequestError("This task is unavailable.", 404);
    await requireJobAction(userId, target.kind);
  }
  const capacity=await jobLimits(userId); const limits = await planLimits(userId);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-backtest:${userId}`}, 0))`;
    const job = await tx.aiBacktestJob.findFirst({ where: { id, ...jobScope(userId) }, select: summarySelect });
    if (!job) throw new BacktestRequestError("This task is unavailable.", 404);
    if (action === "retry") {
      if(!await canAccessFeature(userId,jobFeature(job.kind),undefined,tx))throw new BacktestRequestError("Feature unavailable.",403)
      if(job.kind==="run"){
        const [row]=await tx.$queryRaw<{expired:boolean}[]>`SELECT coalesce("runReservedAt","createdAt" AT TIME ZONE 'UTC')<=statement_timestamp()-interval '24 hours' AS expired FROM "AiBacktestJob" WHERE id=${id}::uuid FOR UPDATE`
        if(!capacity.runs||!row||limits.runs===0)throw new BacktestRequestError("Run unavailable.",403)
        if(row.expired){
          if((await runBalance(tx,userId,Math.min(limits.runs??Infinity,capacity.runs))).remaining===0)throw new BacktestRequestError("Rolling 24-hour limit reached.",429)
          await tx.$executeRaw`UPDATE "AiBacktestJob" SET "runReservedAt"=statement_timestamp() WHERE id=${id}::uuid`
        }
      }
      if (!["failed", "cancelled"].includes(job.status) || job.attempt >= 3)
        throw new BacktestRequestError("This task cannot be retried. Create a revised test.", 409);
      const active = await tx.aiBacktestJob.count({ where: { ...jobScope(userId), status: { in: ["queued", "running"] } } });
      if (active >= (Math.min(limits.concurrent??Infinity,capacity.concurrent)))
        throw new BacktestRequestError("Please wait for an existing backtest task to finish.", 429);
    }
    const changed = await tx.aiBacktestJob.updateMany({
      where: { id, userId, status: { in: action === "retry" ? ["failed", "cancelled"] : ["queued", "running"] } },
      data: { status: action === "retry" ? "queued" : "cancelled", stage: null, error: null, leaseUntil: null },
    });
    if (!changed.count) throw new BacktestRequestError("The task already finished.", 409);
  });
}

export async function readJob(
  userId: string,
  id: string,
  options: {
    page: number;
    evaluation: boolean;
    trade: number | null;
    sort?: string;
    filter?: string;
    csv?: boolean;
  },
) {
  const job = await prisma.aiBacktestJob.findFirst({
    where: { id, ...jobScope(userId) },
    select: { ...summarySelect, input: true, output: true },
  });
  if (!job) throw new BacktestRequestError("This task is unavailable.", 404);
  if(!await canAccessFeature(userId,jobFeature(job.kind))||(options.csv&&!await canAccessFeature(userId,"export")))throw new BacktestRequestError("Feature unavailable.",403)
  const { input, output, ...summary } = job;
  if (job.kind === "extract")
    return {
      ...summary,
      draft: (input as unknown as ExtractInput).request,
      extraction: output as Extraction | null,
    };
  if (job.kind === "compose") return { ...summary };
  if (job.kind === "explain") return { ...summary, explanation: output };
  const { rules, parentId, extractionId, responseLanguage = "auto" } = input as unknown as RunInput;
  if (!output) return { ...summary, rules, extractionId, responseLanguage };
  const result = output as unknown as RunOutput;
  let chartAllowed = true,
    exportAllowed = true;
  if (rules.dataSource.kind === "inguardy") {
    await requireMarketAccess(userId);
    const c = await marketConfig(),
      p = rules.dataSource.provider;
    try {
      await checkLicense(c, p);
      checkLimits(rules, await planLimits(userId, c));
    } catch {
      throw new BacktestRequestError("Market report access unavailable.", 403);
    }
    chartAllowed = rightsPermit(c, p, true) && !!result.dataset.main.candles.length;
    exportAllowed = c[p].redistribution && c[p].rawExport;
    if ((options.trade !== null && !chartAllowed) || (options.csv && !exportAllowed))
      throw new BacktestRequestError("This license does not allow that chart or export.", 403);
  }
  const report = options.evaluation ? result.evaluation : result.main;
  const dataset = options.evaluation ? result.dataset.evaluation : result.dataset.main;
  if (!report || !dataset) throw new BacktestRequestError("There is no out-of-sample result for this run.", 404);
  if (options.trade !== null) {
    const trade = report.trades[options.trade];
    if (!trade) throw new BacktestRequestError("This trade is unavailable.", 404);
    const entry = dataset.candles.findIndex((bar) => bar.time === trade.entryBar);
    const exit = dataset.candles.findIndex((bar) => bar.time === trade.exitBar);
    const from = Math.max(0, entry - 30),
      to = exit + 31;
    const span = historicalFrameMs[rules.timeframe];
    const lines =
      result.engineVersion === engineVersion
        ? [
            ...buildIndicatorSeries(
              dataset.candles.map((c) => ({
                ...c,
                openTime: Date.parse(c.time),
                closeTime: c.closeAt ? Date.parse(c.closeAt) : Date.parse(c.time) + span,
              })),
              rules,
              dataset.start,
              result.dataset.instrument.tickSize,
            ),
          ].map(([id, values]) => ({
            id,
            kind: rules.indicators.find((item) => item.id === id)?.kind,
            values: values.slice(from, to),
          }))
        : [];
    const zones = report.zones?.filter(
      (z) =>
        z.confirmed <= dataset.candles[Math.min(to - 1, dataset.candles.length - 1)].time &&
        (!z.invalidated || z.invalidated >= dataset.candles[from].time),
    );
    return { trade, lines, zones, candles: dataset.candles.slice(from, to) };
  }
  const filtered = report.trades
    .map((trade, index) => ({ ...trade, index }))
    .filter(
      (t) =>
        !options.filter ||
        t.signal.side === options.filter ||
        t.reason === options.filter ||
        (options.filter === "win" && t.net > 0) ||
        (options.filter === "loss" && t.net < 0),
    );
  switch (options.sort) {
    case "latest":
      filtered.reverse();
      break;
    case "best":
      filtered.sort((a, b) => b.net - a.net);
      break;
    case "worst":
      filtered.sort((a, b) => a.net - b.net);
      break;
    case "duration":
      filtered.sort((a, b) => b.holdingMinutes - a.holdingMinutes);
      break;
  }
  if (options.csv) {
    const columns =
      "id,entryUTC,exitUTC,exitPrecision,direction,entry,exit,stop,target,lots,gross,net,R,commission,spread,slippageRounding,swap,margin,signalUTC,entryGroups,exitReason,minutes,ambiguous";
    return [
      columns,
      ...filtered.map((t) =>
        [
          t.index + 1,
          t.entryBar,
          t.exitTime,
          t.exitPrecision,
          t.signal.side,
          t.entry,
          t.exit,
          t.stop,
          t.target,
          t.lots,
          t.gross,
          t.net,
          t.r,
          t.commission,
          t.spreadCost,
          t.slippageAndRounding,
          rules.swap ? t.swap : null,
          t.margin,
          t.signal.time,
          t.signal.groups.join("|"),
          t.reason,
          t.holdingMinutes,
          t.ambiguous,
        ].join(","),
      ),
    ].join("\r\n");
  }
  const stride = Math.max(1, Math.ceil(report.equity.length / 750));
  const skipCounts: Record<string, number> = {};
  for (const row of report.skipped) skipCounts[row.reason] = (skipCounts[row.reason] ?? 0) + 1;
  return {
    ...summary,
    rules,
    parentId,
    extractionId,
    responseLanguage,
    result: {
      hasEvaluation: Boolean(result.evaluation),
      engineVersion: result.engineVersion,
      quality: result.dataset.quality,
      missing: result.dataset.missing,
      chartAllowed,
      exportAllowed,
      source: result.dataset.label,
      dataVersion: result.dataset.dataVersion,
      instrument: result.dataset.instrument,
      conversion: result.dataset.conversion,
      testBars: dataset.testBars,
      warmupBars: dataset.warmupBars,
      start: new Date(dataset.start).toISOString(),
      end: new Date(dataset.end).toISOString(),
      elapsedMs: result.elapsedMs,
      charts: report.charts,
      research: await canAccessFeature(userId,"backtest","advanced") && (await planLimits(userId)).advanced!==false ? advancedReport(report.trades):undefined,
      validation: options.evaluation || (await planLimits(userId)).standard ? undefined : result.validation,
      optimization: !options.evaluation && result.optimization && await optimizerAccess(userId) ? result.optimization : undefined,
      evaluationMetrics: result.evaluation?.metrics,
      metrics: report.metrics,
      equity: report.equity.filter((_, i) => i % stride === 0 || i === report.equity.length - 1),
      monthly: report.monthly,
      ambiguous: report.ambiguous,
      skipped: report.skipped.slice(0, 20),
      skipCounts,
      filtered: filtered.length,
      trades: filtered.slice(options.page * 25, (options.page + 1) * 25),
      page: options.page,
    },
  };
}

class LeaseLost extends Error {}
let lastSweep=0
export async function processNextBacktestJob() {
  if(Date.now()-lastSweep>=60000){await closeExpired(prisma);lastSweep=Date.now()}
  // AI calls with an interrupted lease need an explicit retry to avoid an automatic second quota charge.
  await prisma.$executeRaw`
    UPDATE "AiBacktestJob" SET status = CASE WHEN kind = 'run' AND attempt < 2 THEN 'queued' ELSE 'failed' END,
      error = CASE WHEN kind = 'run' AND attempt < 2 THEN NULL ELSE 'The worker was interrupted. You can retry this task.' END,
      stage = NULL, "leaseUntil" = NULL, "updatedAt" = NOW()
    WHERE status = 'running' AND "leaseUntil" < NOW()`;
  const [job] = await prisma.$queryRaw<AiBacktestJob[]>`
    WITH next AS (SELECT id FROM "AiBacktestJob" WHERE status = 'queued' ORDER BY "createdAt", id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE "AiBacktestJob" AS task SET status = 'running', attempt = attempt + 1,
      "leaseUntil" = NOW() + INTERVAL '100 seconds', "updatedAt" = NOW()
    FROM next WHERE task.id = next.id RETURNING task.*`;
  if (!job) return false;
  return billedJob(job.id,async(context)=>{
  const lease = { id: job.id, attempt: job.attempt, status: "running" };
  const stopAt = Date.now() + 210_000;
  async function advance(stage: string) {
    if (Date.now() >= stopAt) throw new Error("The backtest timed out retrieving history. Try a shorter period.");
    const active = await prisma.aiBacktestJob.updateMany({
      where: lease,
      data: { stage, leaseUntil: new Date(Date.now() + 100_000) },
    });
    if (!active.count) throw new LeaseLost();
  }
  try {
    const recordUsage = async (usage: AiUsage) => {
      await prisma.aiBacktestJob.updateMany({
        where: { id: job.id, attempt: job.attempt },
        data: { usage: json(usage) },
      });
    };
    let output: unknown;
    const stamp=(job.input as {sandboxOwner?:string}).sandboxOwner;
    context.sandboxOwner = stamp ?? null;
    if(personalSandbox(job.userId)!==(stamp ?? null))throw Error("Sandbox session changed");
    const required=jobFeature(job.kind)
    if(job.kind==="compose"&&(job.input as unknown as ComposeInput).bookId&&!await canAccessFeature(job.userId,'strategy','advanced'))throw new BacktestRequestError("Revising a strategy requires advanced generation.",403)
    if(!await canAccessFeature(job.userId,required)||!(await jobLimits(job.userId)).concurrent) throw new BacktestRequestError("Feature unavailable",403)
    if (job.kind === "compose") {
      await advance("composing_playbook");
      await requireMarketAccess(job.userId);
      output = await composePlaybook(job.input as unknown as ComposeInput, { userId: job.userId, feature:"Create with AI",recordUsage });
    } else if (job.kind === "extract") {
      await advance("extracting_rules");
      const { request, originalText } = job.input as unknown as ExtractInput;
      output = await interpretStrategy(request, originalText, {
        feature:"AI Backtest",recordUsage,
        userId: job.userId,
        language: request.language === "fa" ? "fa" : "en",
      });
    } else if (job.kind === "run") {
      await advance("connecting");
      const startedAt = Date.now();
      const request = job.input as unknown as RunInput;
      if(request.grid && !await optimizerAccess(job.userId)) throw new BacktestRequestError("Optimizer unavailable.",403);
      if (request.engineVersion !== engineVersion)
        throw new Error("The strategy engine was updated. Review the rules and submit a new run.");
      const rules = rulesSchema.parse(request.rules);
      if(!(await jobLimits(job.userId)).runs || (rules.dataSource.kind!=="csv"&&!await canAccessFeature(job.userId,'history')))throw new BacktestRequestError("History unavailable",403)
      const limits=await planLimits(job.userId)
      if(request.alternate && (!await canAccessFeature(job.userId,"backtest","advanced")||limits.advanced===false))throw new BacktestRequestError("Advanced analysis required.",403)
      checkLimits(rules, limits);
      if (rules.dataSource.kind === "inguardy") await requireMarketAccess(job.userId);
      const market =
        rules.dataSource.kind === "inguardy" ? await MarketDataService.shared(rules, job.userId) : null;
      const parent = !request.alternate && request.parentId
        ? await prisma.aiBacktestJob.findFirst({
            where: { ...jobScope(job.userId), id: request.parentId, status: "completed", kind: "run" },
            select: { output: true },
          })
        : null;
      if (!request.alternate && request.parentId && !parent?.output) throw new Error("The original historical snapshot is unavailable.");
      const reuse = parent && (parent.output as unknown as RunOutput).dataset.main.candles.length;
      const dataset =
        parent && reuse
          ? (parent.output as unknown as RunOutput).dataset
          : await loadBacktestHistory(job.userId, rules, job.csv, advance);
      const simulate = async (period: Dataset["main"]) => {
        const run = () =>
          runBacktest(
            period.candles,
            rules,
            dataset.instrument,
            dataset.conversion,
            period.start,
            period.end,
            period.minutes,
          );
        await advance("indicators");
        await advance("simulating");
        const initial = run();
        if (
          !reuse &&
          initial.ambiguous &&
          market?.access.e.provider === "reference" &&
          rules.timeframe !== "M1" &&
          market.access.e.frames.includes("M1")
        ) {
          await advance("checking_minutes");
          for (const trade of initial.trades.filter((t) => t.ambiguous).slice(0, 100)) {
            const start = Date.parse(trade.exitBar);
            const minutes = await market.provider.getHistoricalCandles(
              { frame: "M1", start, end: start + historicalFrameMs[rules.timeframe] },
              advance,
            );
            if (minutes.length === historicalFrameMs[rules.timeframe] / 60000)
              period.minutes[trade.exitBar] = minutes;
          }
          return run();
        }
        if (
          parent ||
          !initial.ambiguous ||
          rules.dataSource.kind !== "mt5" ||
          ["M1", "W1"].includes(rules.timeframe)
        )
          return initial;
        await advance("checking_minutes");
        const broker = await inspectBroker(
          job.userId,
          rules.dataSource.accountId,
          rules.symbol,
          rules.timeframe,
          rules.startDate,
        ).catch(() => null);
        if (!broker || broker.preview.clock !== dataset.clock) return initial;
        for (const trade of initial.trades.filter((item) => item.ambiguous).slice(0, 12)) {
          await advance("checking_minutes");
          const from = Date.parse(trade.exitBar);
          try {
            period.minutes[trade.exitBar] = await collectBars(
              broker,
              { ...rules, timeframe: "M1" },
              from,
              from + historicalFrameMs[rules.timeframe],
              advance,
            );
          } catch (error) {
            if (error instanceof LeaseLost) throw error;
            console.warn("Minute resolution unavailable", job.id);
            break;
          }
        }
        await advance("simulating");
        return run();
      };
      if(request.grid && (dataset.missing || dataset.main.candles.length>12000))throw Error("Incomplete or excessive sample.");
      const main = await simulate(dataset.main);
      const evaluation = dataset.evaluation ? await simulate(dataset.evaluation) : null;
      const optimization=request.grid ? await optimize(dataset.main,rules,dataset.instrument,dataset.conversion,advance) : undefined;
      if (!reuse)
        dataset.dataVersion = createHash("sha256")
          .update(dataset.dataVersion)
          .update(JSON.stringify([dataset.main.minutes, dataset.evaluation?.minutes]))
          .digest("hex");
      const validation = rules.validation
        ? await validateStrategy(dataset.main, main, rules, dataset.instrument, dataset.conversion, () =>
            advance("validation"),
          )
        : undefined;
      if (market) {
        if (
          parent &&
          !reuse &&
          dataset.dataVersion !== (parent.output as unknown as RunOutput).dataset.dataVersion
        )
          throw Error("The original dataset version is no longer available.");
        await authorize(rules, job.userId);
        if (
          !market.rights.storage ||
          market.rights.retentionDays ||
          !market.rights.charts ||
          !market.rights.redistribution
        )
          for (const segment of [dataset.main, dataset.evaluation])
            if (segment) {
              segment.candles = [];
              segment.minutes = {};
            }
      }
      output = {
        optimization,
        dataset,
        elapsedMs: Date.now() - startedAt,
        engineVersion,
        main,
        evaluation,
        validation,
      } satisfies RunOutput;
    } else {
      await advance("explaining_result");
      const { runId, language } = job.input as unknown as ExplainInput;
      const run = await prisma.aiBacktestJob.findFirst({
        where: { id: runId, ...jobScope(job.userId), kind: "run", status: "completed" },
        select: { input: true, output: true },
      });
      if (!run?.output) throw new Error("The completed run is unavailable.");
      const { rules } = run.input as unknown as RunInput;
      if (rules.dataSource.kind === "inguardy") await authorize(rules, job.userId);
      const result = run.output as unknown as RunOutput;
      output = await explainResult(
        {
          main: result.main,
          evaluation: result.evaluation,
          currency: rules.accountCurrency,
          language: language === "auto" ? rules.detectedLanguage : responseLanguages[language].name,
          assumptions: rules.assumptions,
          coverage: {
            source: rules.dataSource.kind,
            testBars: result.dataset.main.testBars,
            warmupBars: result.dataset.main.warmupBars,
            fixedConversion: result.dataset.instrument.quoteCurrency !== rules.accountCurrency,
          },
        },
        { feature:"Backtest Report",recordUsage, userId: job.userId, language: language === "fa" ? "fa" : "en" },
      );
    }
    await advance("saving");
    await prisma.$transaction(async tx=>{
    const result=await tx.aiBacktestJob.updateMany({
      where: lease,
      data: { status: "completed", stage: null, leaseUntil: null, output: json(output) },
    });
    if(!result.count)throw new LeaseLost()
    await finishScope(context,true,tx)
    })
  } catch (error) {
    await finishScope(context,false)
    if (error instanceof LeaseLost) return true;
    console.warn("Backtest job failed", job.id, job.kind, error instanceof Error ? error.name : "Unknown");
    const quota = aiQuotaResponse(error);
    const message = quota
      ? (await quota.json()).message
      : error instanceof z.ZodError
        ? "Invalid rule or broker data. Check the selected symbol, timeframe and prices."
        : error instanceof OpenAiClientError
          ? "AI is temporarily unavailable. Try again later."
          : error instanceof Error &&
              !(error instanceof Prisma.PrismaClientKnownRequestError) &&
              !(error instanceof Prisma.PrismaClientUnknownRequestError)
            ? error.message.slice(0, 600)
            : "The worker could not complete this task.";
    await prisma.aiBacktestJob.updateMany({
      where: lease,
      data: { status: "failed", stage: null, leaseUntil: null, error: message },
    });
  }
  return true;
  })
}
