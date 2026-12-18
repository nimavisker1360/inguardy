import { templateChoices } from "@/lib/checklists/choices";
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

function validationResponse(errors: string[]) {
  return NextResponse.json({ success: false, message: "Validation failed", errors }, { status: 400 });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get("includeInactive") === "true";
    const category = searchParams.get("category");
    const search = searchParams.get("search");

    const userId = await getCurrentUserId();
    if (!userId) return unauthorizedResponse();

    const templates = await prisma.checklistTemplate.findMany({
      where: {
        AND: [visibleTemplates(userId)],
        ...(includeInactive ? {} : { isActive: true }),
        ...(category ? { category } : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: "insensitive" } },
                { description: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: checklistTemplateInclude,
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    });

    return NextResponse.json({
      success: true,
      checklists: templateChoices(templates).map(serializeChecklistTemplate),
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to load checklist templates" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    await requireFeatureAccess(userId, "checklists");

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return validationResponse(["Invalid template"]);
    const normalized = normalizeTemplatePayload(body);
    const title = normalized.data.title;

    if (normalized.errors.length > 0 || !title) {
      return validationResponse(normalized.errors);
    }

    const template = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      if (normalized.data.isDefault && normalized.data.isActive) {
        await tx.checklistTemplate.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.checklistTemplate.create({
        data: {
          userId,
          title,
          description: normalized.data.description,
          category: normalized.data.category,
          isActive: normalized.data.isActive,
          isDefault: normalized.data.isDefault && normalized.data.isActive,
          items: {
            create: normalized.data.items.map((item, index) => ({
              title: item.title,
              description: item.description,
              section: item.section,
              isRequired: item.isRequired,
              isCritical: item.isCritical,
              expectedAnswer: item.expectedAnswer,
              allowNA: item.allowNA,
              helpText: item.helpText,
              sortOrder: item.sortOrder ?? index,
            })),
          },
        },
        include: checklistTemplateInclude,
      });
    });

    return NextResponse.json(
      {
        success: true,
        checklist: serializeChecklistTemplate(template),
      },
      { status: 201 },
    );
  } catch (error) {
    const accessResponse = subscriptionAccessResponse(error);

    if (accessResponse) {
      return accessResponse;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return validationResponse(["Checklist relation is invalid"]);
    }

    return NextResponse.json(
      { success: false, message: "Failed to create checklist template" },
      { status: 500 },
    );
  }
}
