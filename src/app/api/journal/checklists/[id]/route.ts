import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  visibleTemplates,
  checklistTemplateInclude,
  normalizeTemplatePayload,
  serializeChecklistTemplate,
} from "@/lib/checklists/api";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

function validationResponse(errors: string[]) {
  return NextResponse.json({ success: false, message: "Validation failed", errors }, { status: 400 });
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const userId = await getCurrentUserId();
    if (!userId) return unauthorizedResponse();
    const template = await prisma.checklistTemplate.findFirst({
      where: { id, ...visibleTemplates(userId) },
      include: checklistTemplateInclude,
    });

    if (!template) {
      return NextResponse.json({ success: false, message: "Checklist template not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      checklist: serializeChecklistTemplate(template),
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to load checklist template" },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    await requireFeatureAccess(userId, "checklists");

    const { id } = await context.params;
    const body = await request.json().catch(()=>null);
    if(!body || typeof body!=="object" || Array.isArray(body))return validationResponse(["Invalid template"]);
    const normalized = normalizeTemplatePayload(body, { partial: true });

    if (normalized.errors.length > 0) {
      return validationResponse(normalized.errors);
    }

    const template = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const existing = await tx.checklistTemplate.findUnique({
        where: { id, userId },
        select: { id: true, version: true, isActive: true, items: { select: { id: true } } },
      });

      if (!existing) {
        throw new Error("Checklist template not found");
      }

      if (body.version !== undefined && body.version !== existing.version) throw Error("Stale");
      const active = body.isActive === undefined ? existing.isActive : normalized.data.isActive;
      if (active && normalized.data.isDefault) {
        await tx.checklistTemplate.updateMany({
          where: { userId, id: { not: id }, isDefault: true },
          data: { isDefault: false },
        });
      }

      await tx.checklistTemplate.update({
        where: { id, userId, version: existing.version },
        data: {
          version: { increment: 1 },
          ...(body.title !== undefined && normalized.data.title ? { title: normalized.data.title } : {}),
          ...(body.description !== undefined ? { description: normalized.data.description } : {}),
          ...(body.category !== undefined ? { category: normalized.data.category } : {}),
          ...(body.isActive !== undefined ? { isActive: normalized.data.isActive } : {}),
          ...(!active || body.isDefault !== undefined
            ? { isDefault: active && normalized.data.isDefault }
            : {}),
        },
      });

      if (body.items !== undefined) {
        const available = new Set(existing.items.map((i) => i.id));
        const create = [];
        for (const { id: itemId, ...record } of normalized.data.items) {
          if (itemId && available.delete(itemId))
            await tx.checklistItem.update({ where: { id: itemId, checklistId: id }, data: record });
          else create.push({ ...record, checklistId: id });
        }
        if (available.size)
          await tx.checklistItem.deleteMany({ where: { checklistId: id, id: { in: [...available] } } });
        if (create.length) await tx.checklistItem.createMany({ data: create });
      }

      return tx.checklistTemplate.findUniqueOrThrow({
        where: { id },
        include: checklistTemplateInclude,
      });
    });

    return NextResponse.json({
      success: true,
      checklist: serializeChecklistTemplate(template),
    });
  } catch (error) {
    const accessResponse = subscriptionAccessResponse(error);

    if (accessResponse) {
      return accessResponse;
    }

    if (error instanceof Error && error.message === "Stale")
      return NextResponse.json({ message: "Template changed. Reload before editing." }, { status: 409 });
    const message = error instanceof Error ? error.message : "";

    if (
      message === "Checklist template not found" ||
      (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
    ) {
      return NextResponse.json({ success: false, message: "Checklist template not found" }, { status: 404 });
    }

    return NextResponse.json(
      { success: false, message: "Failed to update checklist template" },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    await requireFeatureAccess(userId, "checklists");

    const { id } = await context.params;
    const result = await prisma.checklistTemplate.updateMany({
      where: { userId, id },
      data: { isActive: false, isDefault: false, version: { increment: 1 } },
    });
    if (!result.count) return NextResponse.json({ message: "Template not found" }, { status: 404 });
    return NextResponse.json({ success: true, removedFromTrades: 0 });
  } catch (error) {
    return (
      subscriptionAccessResponse(error) ??
      NextResponse.json({ message: "Could not archive template" }, { status: 500 })
    );
  }
}
