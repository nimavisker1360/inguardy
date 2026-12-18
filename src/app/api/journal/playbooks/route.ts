import { preserve } from "@/lib/playbooks/edition";
import { validLinks } from "@/lib/checklists/api";
import { analyticsFor, strategyData } from "@/lib/playbooks/repository";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { calculateStrategyAnalytics } from "@/lib/playbooks/calculateStrategyAnalytics";
import {
  normalizePlaybookPayload,
  playbookStrategyInclude,
  serializePlaybookStrategy,
} from "@/lib/playbooks/api";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId, unauthorizedResponse } from "@/lib/server-auth";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";

export const dynamic = "force-dynamic";

function validationResponse(errors: string[]) {
  return NextResponse.json({ success: false, message: "Validation failed", errors }, { status: 400 });
}

export async function GET(request: Request) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const active = searchParams.get("active");
    const where: Prisma.PlaybookStrategyWhereInput = {
      userId,
      ...(active === "true" ? { isActive: true } : {}),
      ...(active === "false" ? { isActive: false } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { symbols: { contains: search, mode: "insensitive" } },
              { tags: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const strategies = await prisma.playbookStrategy.findMany({
      where,
      include: playbookStrategyInclude,
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
    });
    const analytics = await analyticsFor(
      userId,
      strategies.map((s) => s.id),
    );

    return NextResponse.json({
      success: true,
      playbooks: strategies.map((strategy) => serializePlaybookStrategy(strategy, analytics(strategy.id))),
    });
  } catch {
    return NextResponse.json({ success: false, message: "Failed to load playbooks" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const userId = await getCurrentUserId();

    if (!userId) {
      return unauthorizedResponse();
    }

    await requireFeatureAccess(userId, "playbooks");

    const body = (await request.json()) as Record<string, unknown>;
    const normalized = normalizePlaybookPayload(body);
    const name = normalized.data.name;

    if (normalized.errors.length > 0 || !name) {
      return validationResponse(normalized.errors);
    }

    if (!(await validLinks(userId, normalized.data.checklistTemplateIds)))
      return validationResponse(["Checklist unavailable"]);
    const strategy = await prisma.$transaction(async (tx) => {
      const saved = await tx.playbookStrategy.create({
        data: { userId, ...strategyData(normalized.data) },
        include: playbookStrategyInclude,
      });
      await preserve(tx, saved);
      return saved;
    });

    return NextResponse.json(
      {
        success: true,
        playbook: serializePlaybookStrategy(strategy, calculateStrategyAnalytics([])),
      },
      { status: 201 },
    );
  } catch (error) {
    const accessResponse = subscriptionAccessResponse(error);

    if (accessResponse) {
      return accessResponse;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return validationResponse(["One or more checklist templates do not exist"]);
    }

    return NextResponse.json({ success: false, message: "Failed to create playbook" }, { status: 500 });
  }
}
