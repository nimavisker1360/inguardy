import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  checklistTemplateInclude,
  normalizeTemplatePayload,
  serializeChecklistTemplate,
} from "@/lib/checklists/api";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const DEFAULT_TEMPLATES = [
  {
    title: "Pre Trade Checklist",
    description: "Core checks before entering a trade.",
    category: "Pre Trade",
    isDefault: false,
    items: [
      { title: "Trend direction is clear", section: "Market Context" },
      { title: "Setup matches my strategy", section: "Setup" },
      { title: "Entry level is valid", section: "Entry" },
      { title: "Stop Loss is defined", section: "Risk" },
      { title: "Take Profit is defined", section: "Risk" },
      { title: "Risk/Reward is at least 1:2", section: "Risk" },
      { title: "Lot size is calculated correctly", section: "Risk" },
      { title: "No high-impact news nearby", section: "News" },
      { title: "I am not entering because of FOMO", section: "Psychology" },
      { title: "I accept the risk before entering", section: "Psychology" },
    ],
  },
  {
    title: "Risk Management Checklist",
    description: "Position sizing and account protection checks.",
    category: "Risk Management",
    isDefault: false,
    items: [
      { title: "Risk per trade is within my limit", section: "Risk" },
      { title: "Daily loss limit is not reached", section: "Risk" },
      { title: "No over-leveraging", section: "Risk" },
      { title: "Stop Loss is placed before entry", section: "Entry" },
      { title: "Trade does not violate my plan", section: "Setup" },
    ],
  },
  {
    title: "Psychology Checklist",
    description: "Mental state review before and during execution.",
    category: "Psychology",
    isDefault: true,
    items: [
      { title: "I feel calm", section: "Psychology" },
      { title: "I am not revenge trading", section: "Psychology" },
      { title: "I am not chasing the market", section: "Psychology" },
      { title: "I can accept a loss", section: "Psychology" },
      { title: "This trade follows my plan", section: "Setup" },
    ],
  },
];

function validationResponse(errors: string[]) {
  return NextResponse.json(
    { success: false, message: "Validation failed", errors },
    { status: 400 }
  );
}

async function seedDefaultTemplatesIfEmpty() {
  const count = await prisma.checklistTemplate.count();

  if (count > 0) {
    return;
  }

  await prisma.$transaction(
    DEFAULT_TEMPLATES.map((template) =>
      prisma.checklistTemplate.create({
        data: {
          title: template.title,
          description: template.description,
          category: template.category,
          isDefault: template.isDefault,
          items: {
            create: template.items.map((item, index) => ({
              title: item.title,
              section: item.section,
              isRequired: index < 5,
              isCritical: false,
              sortOrder: index,
            })),
          },
        },
      })
    )
  );
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get("includeInactive") === "true";
    const category = searchParams.get("category");
    const search = searchParams.get("search");

    await seedDefaultTemplatesIfEmpty();

    const templates = await prisma.checklistTemplate.findMany({
      where: {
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
      checklists: templates.map(serializeChecklistTemplate),
    });
  } catch {

    return NextResponse.json(
      { success: false, message: "Failed to load checklist templates" },
      { status: 500 }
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

    const body = (await request.json()) as Record<string, unknown>;
    const normalized = normalizeTemplatePayload(body);
    const title = normalized.data.title;

    if (normalized.errors.length > 0 || !title) {
      return validationResponse(normalized.errors);
    }

    const template = await prisma.$transaction(async (tx) => {
      if (normalized.data.isDefault) {
        await tx.checklistTemplate.updateMany({
          where: { isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.checklistTemplate.create({
        data: {
          title,
          description: normalized.data.description,
          category: normalized.data.category,
          isActive: normalized.data.isActive,
          isDefault: normalized.data.isDefault,
          items: {
            create: normalized.data.items.map((item, index) => ({
              title: item.title,
              description: item.description,
              section: item.section,
              isRequired: item.isRequired,
              isCritical: item.isCritical,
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
      { status: 201 }
    );
  } catch (error) {
    const accessResponse = subscriptionAccessResponse(error);

    if (accessResponse) {
      return accessResponse;
    }


    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    ) {
      return validationResponse(["Checklist relation is invalid"]);
    }

    return NextResponse.json(
      { success: false, message: "Failed to create checklist template" },
      { status: 500 }
    );
  }
}
