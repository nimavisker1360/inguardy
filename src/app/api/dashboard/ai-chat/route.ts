import { action, billedRequest } from "@/server/ai/meter";
import { aiRules } from "@/server/ai/feature-rules";
import { getUserEntitlements } from "@/server/entitlements";
import { allowed } from "@/lib/entitlements";
import { canUse } from "@/server/ai/router";
import { classify } from "@/server/ai/classifier";
import { detectLanguage, languages, type Language } from "@/server/ai/classifier";
import { chatText } from "@/server/ai/journal-language";
import { InvalidJournalPeriod } from "@/server/ai/journal-period";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFeatureAccess, subscriptionAccessResponse } from "@/lib/subscription";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { aiQuotaResponse } from "@/server/ai/daily-quota";
import { OpenAiClientError } from "@/server/ai/openai-client";
import {
  answerJournalQuestion,
  JournalChatAccountError,
} from "@/server/ai/journal-chat-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2_000),
});

const requestSchema = z.object({
  approvedCredits:z.number().int().min(0).max(1000).optional(),
  accountId: z.string().trim().min(1).max(100).nullable().optional(),
  language: z.enum(languages).default("en"),
  timeZone: z.string().max(80).optional(),
  messages: z.array(messageSchema).min(1).max(10).superRefine((messages, context) => {
    if (messages[0]?.role !== "user") {
      context.addIssue({ code: "custom", message: "Conversation must start with a user message" });
    }
    for (let index = 1; index < messages.length; index += 1) {
      if (messages[index].role === messages[index - 1].role) {
        context.addIssue({ code: "custom", message: "Conversation roles must alternate" });
        break;
      }
    }
  }),
});

export async function POST(request: Request){
 return billedRequest(request,()=>runPost(request))
}
async function runPost(request: Request) {
  let responseLanguage: Language = "en";

  try {
    const user = await requireUser();
    const body = await request.json().catch(() => null);
    responseLanguage = languages.find(l => l === body?.language) ?? "en";
    const parsed = requestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: chatText(responseLanguage, "invalid") },
        { status: 400 }
      );
    }

    if (parsed.data.messages.at(-1)?.role !== "user") {
      return NextResponse.json(
        { ok: false, error: chatText(responseLanguage, "lastUser") },
        { status: 400 }
      );
    }

    responseLanguage = detectLanguage(parsed.data.messages.at(-1)!.content, parsed.data.language);
    const scope = action();
    if (scope) {scope.language = responseLanguage;scope.requireQuote=true;scope.approvedCredits=parsed.data.approvedCredits;}
    const access = await requireFeatureAccess(user.id, "aiAnalysis");
    const {rights} = await getUserEntitlements(user.id);
    const plan = access.subscription?.plan;
    const rules = plan?.aiAnalysis ? aiRules.parse(plan.aiRules) : {};
    const disabled = Object.entries(rules).filter(([, rule]) => !rule?.enabled).map(([name]) => name);
    const intent = classify({feature:"AI Assistant",prompt:parsed.data.messages.at(-1)!.content});
    if (!allowed(rights, "assistant") || (plan && !plan.aiAnalysis) ||
      disabled.includes("AI Assistant") || !canUse(rights,intent,disabled))
      return NextResponse.json({ok:false,error:chatText(responseLanguage,"blocked")},{status:403});
    const result = await answerJournalQuestion({
      userId: user.id,
      accountId: parsed.data.accountId,
      language: responseLanguage,
      timeZone: parsed.data.timeZone,
      messages: parsed.data.messages,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const quotaResponse = aiQuotaResponse(error);
    if (quotaResponse) return quotaResponse;

    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;

    const accessResponse = subscriptionAccessResponse(error);
    if (accessResponse) return accessResponse;

    if (error instanceof InvalidJournalPeriod) {
      return NextResponse.json({ ok: false, error: chatText(responseLanguage, "period") }, { status: 400 });
    }
    if (error instanceof JournalChatAccountError) {
      return NextResponse.json({ ok: false, error: chatText(responseLanguage, "account") }, { status: 404 });
    }

    if (error instanceof OpenAiClientError) {
      const status = error.status;
      return NextResponse.json(
        { ok: false, error: chatText(responseLanguage, "unavailable") },
        { status }
      );
    }

    return NextResponse.json(
      { ok: false, error: chatText(responseLanguage, "unavailable") },
      { status: 500 }
    );
  }
}
