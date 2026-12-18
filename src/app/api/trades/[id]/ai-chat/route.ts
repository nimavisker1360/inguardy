import { action, billedRequest, invalidResult } from "@/server/ai/meter";
import { detectLanguage, languages } from "@/server/ai/classifier";
import { chatText } from "@/server/ai/journal-language";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { registry } from "@/server/payments/whop-sandbox/store";
import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import {
  requireFeatureAccess,
  subscriptionAccessResponse,
} from "@/lib/subscription";
import { aiQuotaResponse } from "@/server/ai/daily-quota";
import { OpenAiClientError } from "@/server/ai/openai-client";
import {
  answerTradeChat,
  TradeChatNotFoundError,
} from "@/server/ai/trade-chat-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };
const requestSchema = z
  .object({
    language: z.enum(languages).default("en"),
    action: z.enum(["intro", "message", "restart"]),
    content: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((data) => data.action !== "message" || Boolean(data.content), {
    message: "Message required",
  });

async function loadMessages(userId: string, tradeId: string) {
  const owner = personalSandbox(userId);
  if (owner)
    return registry()!.mock(
      owner,
      "chat." + tradeId,
      [] as Array<{
        id: string;
        role: string;
        content: string;
        isIntro: boolean;
        createdAt: Date;
      }>,
    );
  return prisma.tradeAIChatMessage.findMany({
    where: { userId, tradeId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      role: true,
      content: true,
      isIntro: true,
      createdAt: true,
    },
  });
}

function activeSession<T extends { isIntro: boolean }>(messages: T[]) {
  const start = messages.findLastIndex((message) => message.isIntro);
  return start >= 0 ? messages.slice(start) : messages;
}

function errorResponse(error: unknown) {
  const quota = aiQuotaResponse(error);
  if (quota) return quota;
  const auth = authErrorResponse(error);
  if (auth) return auth;
  const access = subscriptionAccessResponse(error);
  if (access) return access;
  if (error instanceof TradeChatNotFoundError) {
    return NextResponse.json(
      { ok: false, error: "Trade not found" },
      { status: 404 },
    );
  }
  if (error instanceof OpenAiClientError) {
    return NextResponse.json(
      { ok: false, error: chatText(action()?.language ?? "en", "unavailable") },
      { status: 502 },
    );
  }
  return NextResponse.json(
    { ok: false, error: "Could not load the trade conversation." },
    { status: 500 },
  );
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const trade = await prisma.trade.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });
    if (!trade) throw new TradeChatNotFoundError();
    return NextResponse.json({
      ok: true,
      messages: activeSession(await loadMessages(user.id, id)),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext){
 return billedRequest(request,()=>runPost(request,context))
}
async function runPost(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const trade = await prisma.trade.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });
    if (!trade) throw new TradeChatNotFoundError();

    const parsed = requestSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid message." },
        { status: 400 },
      );
    }

    const language = detectLanguage(parsed.data.content ?? "", parsed.data.language);
    const scope = action();
    if (scope) scope.language = language;
    const owner = personalSandbox(user.id);
    const history = activeSession(await loadMessages(user.id, id));
    if (parsed.data.action === "intro" && history.length > 0) {
      return NextResponse.json({ ok: true, messages: history });
    }
    await requireFeatureAccess(user.id, "aiAnalysis");

    const recentConversation = history.slice(-9).map((message) => ({
      role:
        message.role === "assistant"
          ? ("assistant" as const)
          : ("user" as const),
      content: message.content,
    }));
    while (recentConversation[0]?.role === "assistant")
      recentConversation.shift();
    const answer = await answerTradeChat({
      userId: user.id,
      tradeId: id,
      language,
      intro: parsed.data.action !== "message",
      interviewTurn:
        parsed.data.action === "message"
          ? history.filter((message) => message.role === "user").length + 1
          : 0,
      previousQuestion:
        parsed.data.action === "message"
          ? (history.filter((message) => message.role === "assistant").at(-1)
              ?.content ?? null)
          : null,
      messages:
        parsed.data.action !== "message"
          ? []
          : [
              ...recentConversation,
              { role: "user", content: parsed.data.content! },
            ],
    });

    if (owner || personalSandbox(user.id)) {
      if (!owner || personalSandbox(user.id) !== owner)
        throw Error("Sandbox changed");
      const createdAt = new Date(registry()!.clock(owner));
      const messages = [
        ...(parsed.data.action === "message"
          ? [
              ...history,
              {
                id: crypto.randomUUID(),
                role: "user",
                content: parsed.data.content!,
                isIntro: false,
                createdAt,
              },
            ]
          : []),
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: answer,
          isIntro: parsed.data.action !== "message",
          createdAt,
        },
      ].slice(-60);
      registry()!.saveMock(owner, "chat." + id, messages);
      return NextResponse.json({ ok: true, messages });
    }
    if (parsed.data.action === "restart") {
      await prisma.$transaction(async (tx) => {
        await tx.tradeAIChatMessage.updateMany({
          where: { tradeId: id, userId: user.id, isIntro: true },
          data: { isIntro: false },
        });
        await tx.tradeAIChatMessage.create({
          data: {
            tradeId: id,
            userId: user.id,
            role: "assistant",
            content: answer,
            isIntro: true,
          },
        });
      });
    } else if (parsed.data.action === "intro") {
      try {
        await prisma.tradeAIChatMessage.create({
          data: {
            tradeId: id,
            userId: user.id,
            role: "assistant",
            content: answer,
            isIntro: true,
          },
        });
      } catch (error) {
        invalidResult()
          // A second tab may have created the unique introduction while the model answered.
        const existing = activeSession(await loadMessages(user.id, id));
        if (existing.length > 0)
          return NextResponse.json({ ok: true, messages: existing });
        throw error;
      }
    } else {
      await prisma.$transaction([
        prisma.tradeAIChatMessage.create({
          data: {
            tradeId: id,
            userId: user.id,
            role: "user",
            content: parsed.data.content!,
          },
        }),
        prisma.tradeAIChatMessage.create({
          data: {
            tradeId: id,
            userId: user.id,
            role: "assistant",
            content: answer,
          },
        }),
      ]);
    }

    return NextResponse.json({
      ok: true,
      messages: activeSession(await loadMessages(user.id, id)),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
