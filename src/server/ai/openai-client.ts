import { type Action } from "@/lib/ai-cost";
import { registered, type ModelId } from "@/lib/ai-models";
import { classify, type Signals } from "./classifier";
import { chatText } from "./journal-language";
import { authorizationTasks, flags, retryable, shadowRecord, type RouteInput } from "./router";
import { decideForUser, previewForUser } from "./routing-access";
import { validateClaims } from "./response-integrity";
import prisma from "@/lib/prisma";
import { action, evidence, invalidResult, requestKey, settle } from "./meter";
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
  routing?: Partial<Omit<Signals, "feature">>;
  validate?: (text: string) => unknown;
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

class ProviderFailure extends OpenAiClientError {
  constructor(
    readonly http: number | null,
    readonly kind: string,
  ) {
    super("OpenAI response unavailable");
  }
}
export function validateOutput(
  text: string,
  format: "text" | "json",
  validate?: AiOptions["validate"],
) {
  if (!text.trim()) throw Error("empty");
  if (format === "json") {
    const data = JSON.parse(text);
    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      !Object.keys(data).length
    )
      throw Error("invalid");
    validateClaims(data);
  } else validateClaims(text);
  validate?.(text);
}
async function requestOpenAi(
  messages: OpenAiTextMessage[],
  options: AiOptions & { systemInstruction: string; timeoutMs: number },
  format: "json" | "text",
) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!options.feature || options.feature === "Other")
    throw new OpenAiClientError("A billable AI feature is required");
  const test = personalSandbox(options.userId);
  if (!apiKey && !test) {
    throw new OpenAiClientError("OPENAI_API_KEY is not configured", 500);
  }

  const ctx = action();
  if (ctx?.sandboxOwner !== undefined && ctx.sandboxOwner !== test)
    throw new OpenAiClientError("AI scope changed");
  // Scheduled tasks cannot silently charge an account. Only interactive handlers and user jobs establish a scope.
  if (!ctx || ctx.id || options.scheduled)
    throw new OpenAiClientError("An interactive AI action is required", 500);
  const f = flags();
  const smart = f.enabled && !f.shadow && !test;
  const legacy = process.env.OPENAI_MODEL?.trim() || sol;
  const maxOutput =
    format === "text" ? 1200 : (options.maxOutputTokens ?? 8192);
  const payload = (model: string) =>
    JSON.stringify({
      model,
      instructions: options.systemInstruction,
      input: messages.map(({ role, text }) => ({ role, content: text })),
      store: false,
      max_output_tokens: maxOutput,
      service_tier: "default",
      ...(registered(model) ? { reasoning: { effort: "low" } } : {}),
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
  const last = messages.filter((m) => m.role === "user").at(-1)?.text ?? "";
  const q: RouteInput = {
    prompt: format === "text" ? last : "",
    language: options.language,
    historyBytes:
      Buffer.byteLength(options.systemInstruction) + Buffer.byteLength(last),
    ...options.routing,
    feature: (options.feature ?? "Other") as Action,
    structured: format === "json",
    maxOutput,
    bytes: (id) => Buffer.byteLength(payload(id)),
  };
  if (f.shadow && !test) {
    try {
      ctx.shadow = shadowRecord(
        await previewForUser(q, options.userId),
        legacy,
      );
    } catch {
      console.info({ event: "ai-router-shadow", decision: "unavailable" });
    }
  }
  const d = smart ? await decideForUser(q, options.userId) : null;
  if (d && (d.decision !== "allowed" || d.selected === "LOCAL")) {
    ctx.blocked = d.selected === "LOCAL" ? "local-only" : d.decision;
    throw new OpenAiClientError("AI route blocked");
  }
  if (
    d &&
    (ctx.requireQuote || ctx.route === "/api/dashboard/ai-chat") &&
    (ctx.approvedCredits == null || ctx.approvedCredits < d.requiredCredits)
  ) {
    ctx.quote = { model: d.selected, credits: d.requiredCredits };
    throw new OpenAiClientError("Confirmation required");
  }
  const ceiling = Math.min(
    d?.requiredCredits ?? Infinity,
    ctx.approvedCredits ?? Infinity,
  );
  const models = d
    ? [
        d.selected,
        ...d.fallback.filter((model) =>
          d.comparison.some(
            (c) => c.model === model && c.requiredCredits <= ceiling,
          ),
        ),
      ]
    : [legacy];
  for (const [index, model] of models.entries()) {
    if (
      !registered(model) ||
      (!test &&
        !smart &&
        model !== sol &&
        !(model === "gpt-6-luna" ? f.luna : f.astra))
    ) {
      ctx.blocked = "unpriced";
      throw new OpenAiClientError("Unknown or disabled model");
    }
    const check = index ? await decideForUser(q, options.userId) : d;
    if (index && check) {
      if (
        check.decision !== "allowed" ||
        ![check.selected, ...check.fallback].includes(model as ModelId)
      ) {
        ctx.blocked =
          check.decision === "allowed" ? "unavailable" : check.decision;
        throw new OpenAiClientError("Fallback blocked");
      }
    }
    const quote = check?.comparison.find(
      (item) => item.model === model,
    )?.requiredCredits;
    if (quote != null && quote > ceiling) {
      ctx.blocked = "price-changed";
      throw new OpenAiClientError("Price exceeds confirmation");
    }
    const body = payload(model);
    const id = await consumeUsage({
      ...options,
      meter: {
        ...op,
        sandboxOwner: test,
        tasks: authorizationTasks(q, check?.task ?? classify(q).task),
        model,
        quotedCredits: quote,
        band: check?.band,
        input: inputCeiling(Buffer.byteLength(body)),
        output: maxOutput,
        images: 0,
        hold: costHold(model, Buffer.byteLength(body), maxOutput),
      },
    });
    ctx.id = id;
    if (!!test !== id.startsWith("sandbox.") || personalSandbox(options.userId) !== test) {
      ctx.blocked = "scope-changed";
      throw new OpenAiClientError("AI scope changed");
    }
    ctx.started = performance.now();
    try {
      return await attempt(id, body, model);
    } catch (error) {
      if (
        !(error instanceof ProviderFailure) ||
        index + 1 >= models.length ||
        !retryable(error.http, error.kind)
      )
        throw error;
      // The existing failed-settlement trigger refunds only this reservation.
      // Keep its usage (or unknown-cost hold) and re-enter atomic admission with the same operation key.
      await settle(prisma, id, false);
      ctx.id = undefined;
    }
  }
  throw new OpenAiClientError("No qualified route");
  async function attempt(id: string, body: string, model: string) {
    if (id.startsWith("sandbox.")) {
      ctx!.delivered = true;
      const summary =
        options.language === "fa"
          ? "پاسخ آزمایشی · برنامه و احساس خود را پیش از معامله ثبت کنید."
          : "Sandbox sample · Record your plan and mood before the trade, then review whether you followed your checklist.";
      if (format === "text")
        return chatText(options.language ?? "en", "sandbox");
      if (
        options.feature === "AI Coach" &&
        options.systemInstruction.startsWith("Educational reflection only")
      )
        return JSON.stringify({
          setupSummary: 0,
          riskWarnings: 0,
          missingConfirmations: 0,
          emotionalRisk: 0,
          strategyCompliance: 0,
          suggestedReview: 0,
          questionsBeforeEntry: 0,
        });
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
        if (options.feature === "AI Backtest")
          return JSON.stringify(extraction);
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
        improvementPlan: [
          "Record risk",
          "Check the plan",
          "Review the outcome",
        ],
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
    } catch (error) {
      const timedOut =
        signal.aborted ||
        (error instanceof Error && error.name === "TimeoutError");
      await evidence(
        id,
        model,
        timedOut ? "timeout" : http ? "unreadable" : "network",
        http,
      );
      throw new ProviderFailure(
        http,
        timedOut ? "timeout" : http ? "invalid" : "network",
      );
    }
    const u = metered(data.usage);
    const reported =
      typeof data.model === "string" &&
      /^[a-zA-Z0-9._-]{1,100}$/.test(data.model)
        ? data.model
        : undefined;
    const actual = reported ?? model;
    const estimatedUsd = u && reported ? price(reported, u) : null;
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
      throw new ProviderFailure(http, http >= 400 ? "http" : "invalid");
    let text: string | undefined;
    try {
      text = data.output
        ?.filter((item) => item.type === "message")
        .flatMap((item) => item.content ?? [])
        .filter((part) => part.type === "output_text")
        .map((part) => part.text)
        .join("")
        .trim();

      if (!text) throw Error("empty");
      if (smart) {
        if (
          !reported ||
          !u ||
          u.output === 0 ||
          estimatedUsd == null ||
          actual.replace(/-\d{4}-\d\d-\d\d$/, "") !== model
        )
          throw Error("inconsistent usage");
      }
      validateOutput(text, format, options.validate);
    } catch {
      invalidResult();
      await evidence(id, actual, "invalid", http, u, estimatedUsd);
      throw new ProviderFailure(http, "invalid");
    }
    ctx!.delivered = true;
    return text;
  }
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
