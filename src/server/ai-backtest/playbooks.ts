import {canAccessFeature} from "@/server/entitlements"
import {preserve,snapshot} from "@/lib/playbooks/edition"
import { readAiAllowance } from "@/server/ai/daily-quota";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { jobScope } from "./job-scope";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  blueprintSchema,
  directionName,
  ready,
  fromSimulation,
  composeSchema,
  commitSchema,
  pickStrategy,
  sizeLabel,
  type Blueprint,
  type Commit,
} from "@/lib/playbooks/blueprint";
import { rulesSchema, marketSchema, engineVersion, type Rules } from "@/lib/ai-backtest/rules";
import { offers } from "@/server/market/policy";
import { requireFeatureAccess } from "@/lib/subscription";
import { normalizePlaybookPayload, playbookStrategyInclude } from "@/lib/playbooks/api";
import { strategyData } from "@/lib/playbooks/repository";
import { normalizeTemplatePayload, visibleTemplates } from "@/lib/checklists/api";
import { BacktestRequestError, queueComposition } from "./jobs";
type DB = Prisma.TransactionClient;
type Book = Prisma.PlaybookStrategyGetPayload<{ include: typeof playbookStrategyInclude }>;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fail(message: string, status = 422): never {
  throw new BacktestRequestError(message, status);
}
async function owned(db: DB, userId: string, id: string, version?: number) {
  const book = await db.playbookStrategy.findFirst({
    where: { id, userId, archivedAt: null },
    include: playbookStrategyInclude,
  });
  if (!book) fail("Playbook unavailable.", 404);
  if (version !== undefined && version !== book.version)
    fail("This version has changed. Reload the Playbook.", 409);
  return book;
}
function current(db: DB, b: Book) {
  return db.playbookEdition.findUnique({
    where: { strategyId_version: { strategyId: b.id, version: b.version } },
  });
}
export async function compose(userId: string, value: unknown) {
  const input = composeSchema.parse(value);
  if(!await canAccessFeature(userId,'strategy',input.bookId?'advanced':undefined))fail("Revising a strategy requires advanced generation.",403)
  const book = input.bookId ? await owned(prisma, userId, input.bookId, input.version) : null;
  const base = book ? ((await current(prisma, book))?.blueprint ?? snapshot(book)) : undefined;
  return queueComposition(userId, { ...input, version: book?.version, base });
}
export function bookFields(b: Blueprint) {
  const rules: { section: string; title: string; isRequired: boolean }[] = [];
  const add = (section: string, ...items: (string | null)[]) =>
    items.forEach((title) => {
      if (title) rules.push({ section, title, isRequired: true });
    });
  add("CONTEXT", ...b.marketContext);
  add("SETUP", ...b.setupConditions);
  add("ENTRY", ...b.entryRules);
  add("EXIT", ...b.exitRules, b.takeProfit);
  add("RISK", b.stopLoss, sizeLabel(b.extraction));
  add("MANAGEMENT", ...b.managementRules);
  add("INVALIDATION", ...b.invalidationRules);
  if (!rules.length) add("SETUP", b.description);
  return {
    name: b.name,
    description: b.description,
    marketType: b.assetClass,
    symbols: b.symbols.join(", "),
    timeframes: b.timeframes.join(", "),
    direction: b.direction ?? "BOTH",
    tradingStyle: b.tradingStyle,
    riskPerTrade: b.riskPercentage,
    minRiskReward: b.riskRewardRatio,
    maxTradesPerDay: b.dailyTradeLimit,
    maxOpenPositions: b.maxOpenPositions,
    sessionFilter: b.tradingSessions.join(" · "),
    newsFilter: b.newsFilters.join(" · "),
    rules,
    checklistItems: b.confirmationRules.map((title) => ({ title, isRequired: true })),
  };
}
async function draft(userId: string, id: string) {
  const job = await prisma.aiBacktestJob.findFirst({
    where: { id, ...jobScope(userId), kind: { in: ["compose", "run"] } },
    select: { id: true, kind: true, input: true, status: true, error: true, attempt: true },
  });
  if (!job) fail("This analysis is unavailable.", 404);
  const { kind, status, attempt, error } = job;
  let blueprint: Blueprint | undefined;
  if (status === "completed") {
    if (kind === "compose") {
      const saved = await prisma.aiBacktestJob.findUniqueOrThrow({ where: { id }, select: { output: true } });
      blueprint = blueprintSchema.parse(saved.output);
    } else {
      const source = job.input as unknown as { rules: Rules; engineVersion: string };
      if (source.engineVersion !== engineVersion) fail("Repeat the test with the current engine first.");
      blueprint = fromSimulation(rulesSchema.parse(source.rules));
    }
  }
  return { kind, status, attempt, error, blueprint, input: job.input };
}
export async function studioData(userId: string, id: string) {
  const { kind, status, error, attempt, blueprint } = await draft(userId, id);
  return {
    kind,
    status,
    error,
    attempt,
    blueprint,
    allowance: ["queued", "running"].includes(status) ? undefined : await readAiAllowance(userId),
  };
}
function exact(a: Blueprint, b: Blueprint) {
  const strategy = (v: Blueprint) => ({ ...pickStrategy(v.extraction), name: "" });
  return (
    ready(a) &&
    ready(b) &&
    a.symbols[0] === b.symbols[0] &&
    a.timeframes[0] === b.timeframes[0] &&
    isDeepStrictEqual(strategy(a), strategy(b))
  );
}
async function link(tx: DB, editionId: string, runId: string, kind: string) {
  return tx.playbookSimulation.upsert({
    where: { editionId_runId: { editionId, runId } },
    update: {},
    create: { editionId, runId, kind },
  });
}
async function addTemplate(tx: DB, userId: string, input: Commit) {
  if (!input.createChecklist) return;
  const template = normalizeTemplatePayload({
    title: input.checklistTitle,
    category: "Pre Trade",
    items: input.items.map((i) => ({
      title: i.title,
      section: "Custom",
      isCritical: i.importance === "critical",
      isRequired: i.importance !== "optional",
    })),
  });
  if (template.errors.length) fail(template.errors[0]);
  const t = await tx.checklistTemplate.create({
    data: {
      userId,
      title: input.checklistTitle,
      category: "Pre Trade",
      items: {
        create: template.data.items.map(
          ({ title, isRequired, isCritical, allowNA, expectedAnswer, section }, sortOrder) => ({
            title,
            isRequired,
            isCritical,
            allowNA,
            expectedAnswer,
            section,
            sortOrder,
          }),
        ),
      },
    },
  });
  return t.id;
}
export async function savePlaybook(userId: string, data: unknown) {
  const input = commitSchema.parse(data);
  if(!await canAccessFeature(userId,"playbooks") || (input.templateIds.length && !await canAccessFeature(userId,"checklists")))fail("Feature unavailable.",403)
  const source = await draft(userId, input.jobId);
  const b = source.blueprint;
  if (!b) fail("Wait for the analysis to complete.");
  const isRun = source.kind === "run",
    isNew = input.mode === "new",
    onlyChecks = input.mode === "checklist";
  if (!isRun && !isNew) {
    const original = composeSchema.strip().parse(source.input);
    if (original.bookId !== input.bookId || original.version !== input.version)
      fail("Edit the selected version first.", 409);
  }
  if (!isNew && (!input.bookId || !input.version)) fail("Choose a Playbook.");
  if (input.mode === "link" && (!isRun || input.createChecklist)) fail("Select a completed simulation.");
  if (onlyChecks && !input.createChecklist) fail("Confirm the checklist to save it.");
  const origin = hash([userId, input]);
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const saved = await tx.playbookEdition.findUnique({ where: { origin } });
      if (saved && saved.userId === userId) return { id: saved.strategyId, version: saved.version };
      const old = isNew ? null : await owned(tx, userId, input.bookId!, input.version);
      const previous = old ? await preserve(tx, old) : null;
      const existing = previous?.blueprint ? blueprintSchema.parse(previous.blueprint) : null;
      if (input.mode === "link" && previous && old) {
        if (existing && !exact(existing, b))
          fail("The tested rules differ. Save a new version to preserve both strategies.", 409);
        if (
          !existing &&
          ((old.symbols &&
            !old.symbols
              .split(/[,\s]+/)
              .map((s) => s.toUpperCase())
              .includes(b.symbols[0])) ||
            (old.timeframes && !old.timeframes.split(/[,\s]+/).includes(b.timeframes[0])))
        )
          fail("The instrument or timeframe differs. Save as a new version.");
        await link(tx, previous.id, input.jobId, existing ? "exact" : "manual");
        return { id: old.id, version: old.version };
      }
      if (isNew) await requireFeatureAccess(userId, "playbooks");
      if (input.createChecklist) await requireFeatureAccess(userId, "checklists");
      const ids = Array.from(
        new Set([...(old?.checklistLinks.map((l) => l.checklistTemplateId) ?? []), ...input.templateIds]),
      );
      if (
        (await tx.checklistTemplate.count({ where: { id: { in: ids }, ...visibleTemplates(userId) } })) !==
        ids.length
      )
        fail("Checklist unavailable.", 404);
      const added = await addTemplate(tx, userId, input);
      if (added) ids.push(added);
      const options = Object.fromEntries(
        (old?.checklistLinks ?? []).map((l) => [
          l.checklistTemplateId,
          { stage: l.stage, isDefault: l.isDefault },
        ]),
      );
      b.name = input.name;
      b.extraction.name = input.name;
      if (input.createChecklist) b.checklist = input.items;
      const n = normalizePlaybookPayload({
        ...bookFields(b),
        checklistTemplateIds: ids,
        linkOptions: options,
      });
      if (n.errors.length) fail(n.errors[0]);
      const fields = strategyData(n.data);
      const book = old
        ? await tx.playbookStrategy.update({
            where: { id: old.id, userId, version: old.version, updatedAt: old.updatedAt },
            data: {
              ...(!onlyChecks
                ? {
                    ...fields,
                    tags: old.tags,
                    exampleWinningTrade: old.exampleWinningTrade,
                    exampleLosingTrade: old.exampleLosingTrade,
                    htfBias: old.htfBias,
                    maxDailyRisk: old.maxDailyRisk,
                    rules: { deleteMany: {}, ...fields.rules },
                    checklistItems: { deleteMany: {}, ...fields.checklistItems },
                  }
                : {}),
              checklistLinks: { deleteMany: {}, ...fields.checklistLinks },
              version: { increment: 1 },
            },
            include: playbookStrategyInclude,
          })
        : await tx.playbookStrategy.create({ data: { ...fields, userId }, include: playbookStrategyInclude });
      const edition = await preserve(tx, book, onlyChecks ? (existing ?? undefined) : b, origin);
      if (isRun && !onlyChecks) await link(tx, edition.id, input.jobId, "exact");
      return { id: book.id, version: book.version };
    },
    { timeout: 12000 },
  );
}

export async function loadForBacktest(userId: string, id: string) {
  const book = await owned(prisma, userId, id);
  if (!book.isActive || book.isDraft) fail("Activate the Playbook before testing.");
  const edition = await preserve(prisma, book);
  const blueprint = edition.blueprint ? blueprintSchema.parse(edition.blueprint) : null;
  const symbol = blueprint?.symbols[0] || book.symbols?.split(/[,\s]+/)[0] || "";
  const frame = blueprint?.timeframes[0] || book.timeframes?.split(/[,\s]+/)[0];
  const timeframe = marketSchema.shape.timeframe.safeParse(frame);
  const profile = (await offers(userId)).find(
    (o) => o.symbol === symbol && o.frames.some((f) => f === frame),
  );
  const market =
    profile?.profile.market ??
    (book.marketType === "Crypto"
      ? "crypto"
      : book.marketType === "Forex" || book.marketType === "Metals"
        ? "forex"
        : "other");
  const info = {
    name: book.name,
    version: book.version,
    id,
    market,
    symbol,
    timeframe: timeframe.data,
    risk: book.riskPerTrade,
    rr: book.minRiskReward,
  };
  if (!blueprint) return info;
  if (!ready(blueprint) || !timeframe.success) return { ...info, blocked: true };
  const request = {
    source: { market, symbol, timeframe: timeframe.data },
    text: "",
    answers: [],
    playbookId: id,
    language: "auto",
  };
  const sandboxOwner = personalSandbox(userId);
  const requestKey = hash(["edition", edition.id, engineVersion, request.source, ...(sandboxOwner ? [sandboxOwner] : [])]);
  const job = await prisma.aiBacktestJob.upsert({
    where: { userId_kind_requestKey: { userId, kind: "extract", requestKey } },
    update: {},
    create: {
      id: randomUUID(),
      userId,
      requestKey,
      kind: "extract",
      stage: "reused",
      status: "completed",
      input: json({ request, originalText: blueprint.description, editionId: edition.id, sandboxOwner: sandboxOwner ?? undefined }),
      output: json(blueprint.extraction),
    },
    select: { id: true },
  });
  return { ...info, extraction: blueprint.extraction, extractionId: job.id };
}
export async function history(userId: string, bookId?: string, runId?: string) {
  const editions = await prisma.playbookEdition.findMany({
    where: {
      userId,
      strategy: { userId },
      strategyId: bookId,
      ...(runId ? { simulations: { some: { runId, run: jobScope(userId) } } } : {}),
    },
    orderBy: { version: "desc" },
    take: 60,
    include: {
      simulations: {
        where: { run: { ...jobScope(userId), kind: "run", status: "completed" } },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { runId: true, kind: true, run: { select: { input: true, createdAt: true } } },
      },
    },
  });
  return editions.map((e) => {
    const data = e.snapshot as Record<string, unknown>;
    const b = e.blueprint ? blueprintSchema.parse(e.blueprint) : null;
    return {
      version: e.version,
      bookId: e.strategyId,
      name: data.name,
      description: data.description,
      summary: [
        data.symbols,
        data.timeframes,
        directionName(data.direction as Blueprint["direction"]),
        data.riskPerTrade ? data.riskPerTrade + "%" : null,
        b && sizeLabel(b.extraction),
        data.sessionFilter,
      ]
        .filter(Boolean)
        .join(" · "),
      rules: ((data.rules as { title: string }[]) || []).map((r) => r.title),
      ready: b ? ready(b) : null,
      runs: e.simulations.map((l) => {
        const { rules } = l.run.input as unknown as { rules: Rules };
        return {
          id: l.runId,
          kind: l.kind,
          label: [
            rules.symbol,
            rules.timeframe,
            rules.startDate + " → " + rules.endDate,
            { inguardy: "Inguardy Market Data", mt5: "MetaTrader 5", csv: "CSV file" }[rules.dataSource.kind],
          ].join(" · "),
        };
      }),
    };
  });
}
