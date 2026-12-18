import { blueprintSchema } from "@/lib/playbooks/blueprint";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { legacySections } from "@/lib/playbooks/rules";
import { playbookStrategyInclude } from "@/lib/playbooks/api";
import { checklistTemplateInclude, visibleTemplates, inferChecklistItemSection } from "./api";
import { mergeRules, score, type Item, type Rule } from "./run";

const sectionMap: Record<string, string> = {
  CONTEXT: "Market Context",
  SETUP: "Setup",
  ENTRY: "Entry",
  EXIT: "Exit",
  INVALIDATION: "Risk",
  MANAGEMENT: "Management",
  RISK: "Risk",
  PSYCHOLOGY: "Psychology",
};
export const summaryFields = {
  checkedAt: true,
  entryAt: true,
  reviewType: true,
  strategyVersion: true,
  playbookId: true,
  id: true,
  revision: true,
  accountId: true,
  playbookName: true,
  templateName: true,
  symbol: true,
  direction: true,
  timeframe: true,
  session: true,
  tradeId: true,
  status: true,
  outcome: true,
  reason: true,
  completion: true,
  compliance: true,
  criticalFailures: true,
  failures: true,
  completed: true,
  updatedAt: true,
} as const;
export const bookFilter = (userId: string) => ({ userId, isActive: true, isDraft: false, archivedAt: null });

export async function startRun(
  userId: string,
  data: Record<string, unknown>,
  db: Prisma.TransactionClient = prisma,
  requestId?: string,
) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = (key: string) => (typeof data[key] === "string" ? data[key].trim() : "");
  const accountId = value("accountId") || null,
    playbookId = value("playbookId") || null,
    templateId = value("templateId");
  const symbol = value("symbol").toUpperCase(),
    direction = value("direction"),
    timeframe = value("timeframe"),
    session = value("session");
  if (
    !symbol ||
    !timeframe ||
    !session ||
    [symbol, timeframe, session].some((v) => v.length > 80) ||
    !["BUY", "SELL"].includes(direction)
  )
    return null;
  const [account, book, template] = await Promise.all([
    accountId
      ? db.tradingAccount.findFirst({ where: { userId, id: accountId }, select: { id: true } })
      : null,
    playbookId
      ? db.playbookStrategy.findFirst({
          where: { ...bookFilter(userId), id: playbookId },
          include: playbookStrategyInclude,
        })
      : null,
    templateId
      ? db.checklistTemplate.findFirst({
          where: { id: templateId, isActive: true, ...visibleTemplates(userId) },
          include: checklistTemplateInclude,
        })
      : null,
  ]);
  if ((accountId && !account) || (playbookId && !book) || (templateId && !template)) return null;
  const groups: { source: string; items: Item[] }[] = [];
  if (book && data.playbookVersion != null && book.version !== data.playbookVersion) return null;
  const stages = new Map(book?.checklistLinks.map((l) => [l.checklistTemplateId, l]) || []);
  const snapshots = [];
  const templates = new Map((book?.checklistLinks ?? []).map(({ checklistTemplate: t }) => [t.id, t]));
  if (template) templates.set(template.id, template);
  const names: string[] = [];
  for (const t of templates.values()) {
    if (!t.isActive || (t.userId && t.userId !== userId)) continue;
    const link = stages.get(t.id);
    const stage = link?.stage || "BEFORE";
    snapshots.push({
      id: t.id,
      title: t.title,
      description: t.description,
      category: t.category,
      version: t.version,
      stage,
      isDefault: link?.isDefault ?? false,
      items: t.items,
    });
    if (stage !== "BEFORE") continue;
    names.push(t.title);
    groups.push({
      source: t.title + " · v" + t.version,
      items: t.items.map(
        ({ id, title, description, section, isRequired, isCritical, allowNA, expectedAnswer, helpText }) => ({
          id,
          title,
          description,
          section: section || inferChecklistItemSection(title, t.category),
          isRequired,
          isCritical,
          allowNA,
          expectedAnswer,
          helpText,
        }),
      ),
    });
  }
  if (book) {
    const items: Item[] = [];
    function add(
      title: string,
      section: string,
      isRequired: boolean,
      description?: string | null,
      id?: string,
    ) {
      if (title.trim())
        items.push({
          ...(id ? { id } : {}),
          title: title.trim(),
          description: description ?? null,
          section: sectionMap[section] || "Custom",
          isRequired,
          isCritical: false,
          allowNA: true,
          expectedAnswer: "YES",
        });
    }
    for (const r of book.rules) add(r.title, r.section, r.isRequired, r.description, r.id);
    for (const [field, section] of Object.entries(legacySections))
      if (!book.rules.some((r) => r.section === section)) {
        const direct = book[field as keyof typeof legacySections];
        for (const title of direct?.split("\n") || [])
          add(title, section, ["ENTRY", "EXIT", "RISK"].includes(section));
      }
    groups.push({ source: book.name + " · v" + book.version + " · Strategy", items: items.splice(0) });
    for (const r of book.checklistItems) add(r.title, "SETUP", r.isRequired, r.description, r.id);
    groups.push({ source: book.name + " · v" + book.version + " · Confirmation", items });
  }
  const rules = mergeRules(groups);
  if (!rules.length) return null;
  // Freeze only the applicable planned size. An old decision must never pull the latest edition.
  const edition = book
    ? await db.playbookEdition.findFirst({
        where: { userId, strategyId: book.id, version: book.version },
        select: { blueprint: true },
      })
    : null;
  const stored = blueprintSchema.safeParse(edition?.blueprint);
  const size =
    stored.success && stored.data.symbols.some((s) => s.toUpperCase() === symbol)
      ? stored.data.extraction.positionSizing
      : null;
  const plannedLots = size?.type === "fixedLots" ? size.value : undefined;
  return db.checklistRun.create({
    data: {
      id: requestId,
      userId,
      accountId,
      playbookId,
      playbookName: book?.name,
      strategyVersion: book?.version,
      strategySnapshot: book
        ? JSON.parse(JSON.stringify({ ...book, plannedLots, checklistLinks: book.checklistLinks.map(({checklistTemplateId,stage,isDefault,sortOrder})=>({checklistTemplateId,stage,isDefault,sortOrder})), _count: undefined }))
        : undefined,
      checklistSnapshot: JSON.parse(JSON.stringify(snapshots)),
      templateName: names.join(" · ") || book?.name || "",
      symbol,
      direction,
      timeframe,
      session,
      rules,
      ...score(rules),
    },
  });
}
export async function journalCheck(userId: string, id: string) {
  const check = await prisma.checklistRun.findFirst({
    where: { id, userId, outcome: { in: ["DRAFT", "SAVED"] }, tradeId: null },
    select: { ...summaryFields, rules: true, strategySnapshot: true, checklistSnapshot: true },
  });
  if (!check) return null;
  const { rules, updatedAt, ...summary } = check;
  return {
    ...summary,
    checkedAt: summary.checkedAt?.toISOString(),
    entryAt: summary.entryAt?.toISOString(),
    updatedAt: updatedAt.toISOString(),
    missing: (rules as Rule[]).filter((r) => r.isRequired && !r.answer).map((r) => r.title),
  };
}
