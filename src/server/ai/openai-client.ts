import { action, evidence, requestKey } from "./meter";
import { inputCeiling, costHold, metered, price, sol } from "@/lib/ai-cost";
import { consumeUsage } from "@/server/entitlements/usage";
import { personalSandbox } from "@/server/payments/whop-sandbox/personal";
import { type AiRequestOwner } from "@/server/ai/daily-quota";
import { TRADE_REVIEW_SYSTEM_INSTRUCTION } from "@/server/ai/trade-review-prompt";

export type AiUsage = {
  model: string;
  input: number;
  cached: number;
  output: number;
  estimatedUsd: number | null;
};
export type AiOptions = AiRequestOwner & {
  schema?: object;
  maxOutputTokens?: number;
  recordUsage?: (usage: AiUsage) => Promise<void>;
};
type OpenAiResponse = {
  model?: string;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    input_tokens_details?: { cached_tokens?: number };
  };
  status?: string;
  output?: Array<{
    type: string;
    content?: Array<{ type: string; text?: string }>;
  }>;
};

export type OpenAiTextMessage = {
  role: "user" | "assistant";
  text: string;
};

export class OpenAiClientError extends Error {
  constructor(
    message: string,
    readonly status: 500 | 502 = 502,
  ) {
    super(message);
    this.name = "OpenAiClientError";
  }
}

async function requestOpenAi(
  messages: OpenAiTextMessage[],
  options: AiOptions & { systemInstruction: string; timeoutMs: number },
  format: "json" | "text",
) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const test = personalSandbox(options.userId);
  if (!apiKey && !test) {
    throw new OpenAiClientError("OPENAI_API_KEY is not configured", 500);
  }

  const ctx = action();
  // Scheduled tasks cannot silently charge an account. Only interactive handlers and user jobs establish a scope.
  if (!ctx || ctx.id || options.scheduled)
    throw new OpenAiClientError("An interactive AI action is required", 500);
  const model = process.env.OPENAI_MODEL?.trim() || sol;
  const maxOutput =
    format === "text" ? 1200 : (options.maxOutputTokens ?? 8192);
  const body = JSON.stringify({
    model,
    instructions: options.systemInstruction,
    input: messages.map(({ role, text }) => ({ role, content: text })),
    store: false,
    max_output_tokens: maxOutput,
    service_tier: "default",
    ...(model.startsWith("gpt-6.2-") ? { reasoning: { effort: "low" } } : {}),
    ...(format === "json"
      ? {
          text: {
            format: options.schema
              ? {
                  type: "json_schema",
                  name: "backtest",
                  schema: options.schema,
                  strict: true,
                }
              : { type: "json_object" },
          },
        }
      : {}),
  });
  const op = await requestKey(options.feature ?? "Other");
  const id = await consumeUsage({
    ...options,
    meter: {
      ...op,
      model,
      input: inputCeiling(Buffer.byteLength(body)),
      output: maxOutput,
      images: 0,
      hold: costHold(model, Buffer.byteLength(body), maxOutput),
    },
  });
  ctx.id = id;
  if (id.startsWith("sandbox.")) {
    ctx.delivered = true;
    const summary =
      options.language === "fa"
        ? "پاسخ آزمایشی · برنامه و احساس خود را پیش از معامله ثبت کنید."
        : "Sandbox sample · Record your plan and mood before the trade, then review whether you followed your checklist.";
    if (format === "text") return summary;
    if (options.feature === "AI Coach" && options.systemInstruction.startsWith("Educational reflection only"))
      return JSON.stringify({setupSummary:0,riskWarnings:0,missingConfirmations:0,emotionalRisk:0,strategyCompliance:0,suggestedReview:0,questionsBeforeEntry:0});
    if (options.feature === "Backtest Report")
      return JSON.stringify({
        observation: summary,
        risk: "Sandbox sample. Review sample size.",
        evidence: ["count"],
        experiment: "none",
      });
    if (
      options.feature === "Create with AI" ||
      options.feature === "AI Backtest"
    ) {
      const question = "Sandbox · What conditions define an entry?";
      const extraction = {
        name: "Sandbox example",
        indicators: [],
        longEntry: [],
        shortEntry: [],
        exitRules: { long: [], short: [] },
        stopLoss: null,
        positionSizing: null,
        takeProfit: null,
        timezone: "UTC",
        session: null,
        maxTradesPerDay: 1,
        detectedLanguage: "en",
        assumptions: [],
        unresolvedQuestions: [{ prompt: question, options: [] }],
        unsupportedConcepts: [],
      };
      if (options.feature === "AI Backtest") return JSON.stringify(extraction);
      return JSON.stringify({
        schemaVersion: 1,
        name: extraction.name,
        description: summary,
        assetClass: null,
        symbols: [],
        timeframes: [],
        direction: null,
        tradingStyle: null,
        marketContext: [],
        setupConditions: [],
        entryRules: [],
        exitRules: [],
        stopLoss: null,
        takeProfit: null,
        riskPercentage: null,
        riskRewardRatio: null,
        dailyTradeLimit: null,
        maxOpenPositions: null,
        tradingSessions: [],
        newsFilters: [],
        managementRules: [],
        invalidationRules: [],
        confirmationRules: [],
        checklist: [
          { title: "Record the trading plan", importance: "required" },
        ],
        missingInformation: [question],
        ambiguousConditions: [],
        unsupportedBacktestRules: [],
        extraction,
      });
    }
    const category =
      messages[0]?.text.match(/Choose category ONLY from: ([a-z]+)/)?.[1] ??
      "documentation";
    return JSON.stringify({
      summary,
      category,
      score: 70,
      confidence: 0,
      aiSummary: summary,
      riskReview: summary,
      psychologyReview: summary,
      playbookReview: summary,
      improvementPlan: ["Record risk", "Check the plan", "Review the outcome"],
      tags: ["Sandbox"],
      overallBias: "NEUTRAL",
      marketStructure: summary,
      trendAnalysis: summary,
      momentumAnalysis: summary,
      volatilityAnalysis: summary,
      bullishScenario: summary,
      bearishScenario: summary,
      neutralScenario: summary,
    });
  }

  if (test || personalSandbox(options.userId))
    throw new OpenAiClientError("Sandbox changed");
  const signal = AbortSignal.timeout(options.timeoutMs);
  let http: number | null = null;
  let data: OpenAiResponse;
  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      redirect: "error",
      signal,
      body,
    });
    http = response.status;
    data = (await response.json()) as OpenAiResponse;
    if (!data || typeof data !== "object") throw Error();
  } catch {
    await evidence(
      id,
      model,
      signal.aborted ? "timeout" : http ? "unreadable" : "network",
      http,
    );
    throw new OpenAiClientError("OpenAI response unavailable");
  }
  const u = metered(data.usage);
  const actual =
    typeof data.model === "string" && /^[a-zA-Z0-9._-]{1,100}$/.test(data.model)
      ? data.model
      : model;
  const estimatedUsd = u ? price(actual, u) : null;
  const state =
    http >= 400
      ? "http_error"
      : data.status === "completed"
        ? "completed"
        : data.status === "incomplete"
          ? "incomplete"
          : "failed";
  await evidence(id, actual, state, http, u, estimatedUsd);
  if (u) await options.recordUsage?.({ ...u, model: actual, estimatedUsd });
  if (state !== "completed")
    throw new OpenAiClientError("OpenAI response did not complete");
  const text = data.output
    ?.filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text")
    .map((part) => part.text)
    .join("")
    .trim();

  if (!text) {
    throw new OpenAiClientError("OpenAI returned an empty response");
  }
  ctx.delivered = true;
  return text;
}
export function generateOpenAiJson(
  prompt: string,
  options: AiOptions & { systemInstruction?: string; timeoutMs?: number },
) {
  return requestOpenAi(
    [{ role: "user", text: prompt }],
    {
      ...options,
      systemInstruction:
        options.systemInstruction ?? TRADE_REVIEW_SYSTEM_INSTRUCTION,
      timeoutMs: options.timeoutMs ?? 30_000,
    },
    "json",
  );
}

export function generateOpenAiText(
  messages: OpenAiTextMessage[],
  options: AiOptions & { systemInstruction: string; timeoutMs?: number },
) {
  return requestOpenAi(
    messages,
    { ...options, timeoutMs: options.timeoutMs ?? 40_000 },
    "text",
  );
}
