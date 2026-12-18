import { preserve } from "@/lib/playbooks/edition";
import { validLinks } from "@/lib/checklists/api";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { analyticsFor, strategyData, readOwnedPlaybook } from "@/lib/playbooks/repository";
import {
  normalizePlaybookPayload,
  optionalBoolean,
  playbookStrategyInclude,
  serializePlaybookStrategy,
} from "@/lib/playbooks/api";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

function validationResponse(errors: string[]) {
  return NextResponse.json({ success: false, message: "Validation failed", errors }, { status: 400 });
}

async function loadStrategyAnalytics(id: string, userId: string) {
  return (await analyticsFor(userId, [id]))(id);
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const { id } = await context.params;
    const playbook = await readOwnedPlaybook(userId, id);
    if (!playbook)
      return NextResponse.json({ success: false, message: "Playbook not found" }, { status: 404 });
    return NextResponse.json({ success: true, playbook });
  } catch {
    return NextResponse.json({ success: false, message: "Failed to load playbook" }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;

    const existing = await prisma.playbookStrategy.findFirst({
      where: { id, userId },
      include: playbookStrategyInclude,
    });
    if (!existing)
      return NextResponse.json({ success: false, message: "Playbook not found" }, { status: 404 });
    // Guard against stale edit tabs overwriting a newer edit or archive.
    const where = { id, userId, updatedAt: existing.updatedAt };
    if (body.updatedAt && body.updatedAt !== existing.updatedAt.toISOString())
      return NextResponse.json(
        { success: false, message: "This playbook has changed. Reload it before saving." },
        { status: 409 },
      );
    if (body.action) {
      if (!["ARCHIVE", "RESTORE", "SET_ACTIVE"].includes(String(body.action)))
        return validationResponse(["Unknown action"]);
      if (body.action === "SET_ACTIVE" && (existing.isDraft || existing.archivedAt))
        return validationResponse(["Finish or restore the playbook first"]);
      const strategy = await prisma.playbookStrategy.update({
        where,
        data:
          body.action === "ARCHIVE"
            ? { archivedAt: new Date(), isActive: false }
            : body.action === "RESTORE"
              ? { archivedAt: null, isActive: false }
              : { isActive: optionalBoolean(body.isActive, existing.isActive) },
        include: playbookStrategyInclude,
      });
      return NextResponse.json({
        success: true,
        playbook: serializePlaybookStrategy(strategy, await loadStrategyAnalytics(id, userId)),
      });
    }
    if (existing.archivedAt) return validationResponse(["Restore the playbook first"]);
    for (const key of ["rules", "checklistItems", "checklistTemplateIds"]) {
      if (key in body && !Array.isArray(body[key])) return validationResponse(["Expected a list for " + key]);
    }
    const normalized = normalizePlaybookPayload({
      ...existing,
      linkOptions: Object.fromEntries(
        existing.checklistLinks.map((l) => [
          l.checklistTemplateId,
          { stage: l.stage, isDefault: l.isDefault },
        ]),
      ),
      checklistTemplateIds: existing.checklistLinks.map((l) => l.checklistTemplateId),
      ...body,
    });
    if (normalized.errors.length) return validationResponse(normalized.errors);
    if (!(await validLinks(userId, normalized.data.checklistTemplateIds)))
      return validationResponse(["Checklist unavailable"]);
    const data = strategyData(normalized.data);
    // Preserve row IDs for unchanged rules and their historical review references.
    const keepIds = (items: { id?: string }[], previous: { id: string }[]) => {
      const owned = new Set(previous.map((row) => row.id));
      return items.map((item) => item.id).filter((id): id is string => !!id && owned.has(id));
    };
    const ruleIds = keepIds(normalized.data.rules, existing.rules);
    const itemIds = keepIds(normalized.data.checklistItems, existing.checklistItems);
    function changes<T extends object>(rows: T[], input: { id?: string }[], ids: string[]) {
      const keep = new Set(ids);
      const update: { where: { id: string }; data: T }[] = [];
      const create: T[] = [];
      rows.forEach((row, i) => {
        const id = input[i].id;
        if (id && keep.delete(id)) update.push({ where: { id }, data: row });
        else create.push(row);
      });
      return { deleteMany: { id: { notIn: ids } }, update, create };
    }
    const linked = new Set(existing.checklistLinks.map((l) => l.checklistTemplateId));
    const strategy = await prisma.$transaction(async (tx) => {
      await preserve(tx, existing);
      const saved = await tx.playbookStrategy.update({
        where,
        data: {
          ...data,
          version: { increment: 1 },
          rules: changes(data.rules.create, normalized.data.rules, ruleIds),
          checklistItems: changes(data.checklistItems.create, normalized.data.checklistItems, itemIds),
          checklistLinks: {
            deleteMany: { checklistTemplateId: { notIn: normalized.data.checklistTemplateIds } },
            update: data.checklistLinks.create
              .filter((l) => linked.has(l.checklistTemplateId))
              .map(({ checklistTemplateId, ...values }) => ({
                where: { strategyId_checklistTemplateId: { strategyId: id, checklistTemplateId } },
                data: values,
              })),
            create: data.checklistLinks.create.filter((l) => !linked.has(l.checklistTemplateId)),
          },
        },
        include: playbookStrategyInclude,
      });
      await preserve(tx, saved);
      return saved;
    });
    return NextResponse.json({
      success: true,
      playbook: serializePlaybookStrategy(strategy, await loadStrategyAnalytics(id, userId)),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return NextResponse.json({ success: false, message: "Playbook not found" }, { status: 404 });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return validationResponse(["One or more checklist templates do not exist"]);
    }

    return NextResponse.json({ success: false, message: "Failed to update playbook" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const { id } = await context.params;
    const existing = await prisma.playbookStrategy.findFirst({
      where: { id, userId },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, message: "Playbook not found" }, { status: 404 });
    }

    const used = await prisma.trade.findFirst({
      where: { userId, OR: [{ playbookId: id }, { strategyReview: { strategyId: id } }] },
      select: { id: true },
    });
    if (
      used ||
      (await prisma.checklistRun.count({ where: { userId, playbookId: id } })) ||
      (await prisma.dailyJournal.count({ where: { userId, mainPlaybookId: id } })) ||
      (await prisma.backtestSession.count({ where: { playbookId: id } }))
    ) {
      const strategy = await prisma.playbookStrategy.update({
        where: { id },
        data: { isActive: false, archivedAt: new Date() },
        include: playbookStrategyInclude,
      });

      return NextResponse.json({
        success: true,
        message: "Playbook archived to preserve history",
        playbook: serializePlaybookStrategy(strategy, await loadStrategyAnalytics(id, userId)),
      });
    }

    await prisma.playbookStrategy.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: "Playbook deleted",
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return NextResponse.json({ success: false, message: "Playbook not found" }, { status: 404 });
    }

    return NextResponse.json({ success: false, message: "Failed to delete playbook" }, { status: 500 });
  }
}
