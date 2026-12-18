import { z } from "zod";
import { verifyCandles } from "./data-integrity";
import { responseRules, validateResponse } from "./response-integrity";
import {invalidResult} from './meter'
import { generateOpenAiJson } from "@/server/ai/openai-client";
import { AiQuotaError } from "@/server/ai/daily-quota";
import {
  getLatestCandles,
  normalizeMarketSymbol,
  normalizeMarketTimeframe,
  normalizeProviderCandles,
  type Candle as ProviderCandle,
} from "@/server/market/market-data-service";
import {
  detectMarketZones,
  type Candle,
  type ZonesResponse,
} from "@/server/market/market-zones";

export const MARKET_ZONES_SYSTEM_INSTRUCTION = [
  "You are a Persian educational trading chart copilot.",
  "Explain only the structured market zones, levels, current price, timeframe, and bias provided by the server.",
  "Never invent, add, modify, or infer new price levels.",
  "Do not read charts, screenshots, TradingView, iframes, news, or hidden data.",
  "Do not provide buy or sell signals, direct entry instructions, guaranteed targets, or financial advice.",
  "Keep the Persian tone short, clear, trader-friendly, and educational.",
  "Include a concise risk warning.",
  "Return only valid JSON.",
].join(" ");

const aiSummarySchema = z.object({
  aiSummary: z.string().trim().min(1).max(800),
});

function parseAiSummary(text: string) {
  try {
    return aiSummarySchema.parse(JSON.parse(text)).aiSummary;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");

    if (start === -1 || end === -1 || end <= start) {
      throw new Error("AI response was not valid JSON");
    }

    return aiSummarySchema.parse(JSON.parse(text.slice(start, end + 1))).aiSummary;
  }
}

function toNumericCandle(candle: ProviderCandle): Candle {
  return {
    time: Date.parse(candle.time),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
  };
}

type ZonesResultForPrompt = Omit<ZonesResponse, "symbol" | "timeframe" | "aiSummary">;

function buildFallbackSummary(result: ZonesResultForPrompt, language: "fa" | "en") {
  const nearestSupport = findNearestSupport(result);
  const nearestResistance = findNearestResistance(result);
  const closestSupports = nearestSupport ? `${nearestSupport.from} تا ${nearestSupport.to}` : "ثبت نشده";
  const closestResistances = nearestResistance ? `${nearestResistance.from} تا ${nearestResistance.to}` : "ثبت نشده";
  const invalidation = result.structure.invalidation ? String(result.structure.invalidation) : "نامشخص";

  if (language === "en") {
    return [
      `- Bias: ${result.structure.bias}.`,
      `- Nearest resistance/supply: ${closestResistances}.`,
      `- Nearest support/demand: ${closestSupports}.`,
      `- Invalidation: ${invalidation}.`,
      "- Educational only, not a buy or sell signal; manage risk before any decision.",
    ].join("\n");
  }

  return [
    `- بایاس الگوریتمی بازار: ${result.structure.bias}.`,
    `- نزدیک ترین مقاومت/عرضه: ${closestResistances}.`,
    `- نزدیک ترین حمایت/تقاضا: ${closestSupports}.`,
    `- ناحیه ابطال: ${invalidation}.`,
    "- این تحلیل آموزشی است و سیگنال خرید یا فروش نیست؛ مدیریت ریسک الزامی است.",
  ].join("\n");
}

function findNearestResistance(result: ZonesResultForPrompt) {
  return result.zones
    .filter((zone) => ["resistance", "supply"].includes(zone.type) && zone.from >= result.currentPrice)
    .sort((a, b) => a.from - b.from || b.strength - a.strength)[0];
}

function findNearestSupport(result: ZonesResultForPrompt) {
  return result.zones
    .filter((zone) => ["support", "demand"].includes(zone.type) && zone.to <= result.currentPrice)
    .sort((a, b) => b.to - a.to || b.strength - a.strength)[0];
}

function buildZonesPrompt({
  symbol,
  timeframe,
  result,
  historical,
}: {
  symbol: string;
  timeframe: string;
  result: ZonesResultForPrompt;
  historical: boolean;
}) {
  return [
    "Explain this algorithmic zone analysis in Persian.",
    historical ? "The input is user-imported historical data. Explain it as a past snapshot and use the last recorded close, never a current price." : "",
    "Rules:",
    "- Use only the provided currentPrice, nearestSupport, nearestResistance, invalidation, structure, and timeframe.",
    "- Do not create any new number or price level.",
    "- Do not say buy, sell, entry, or signal.",
    "- Do not repeat every zone line by line.",
    "- Return maximum 5 short Persian bullet points.",
    "- Cover only market bias, nearest resistance/supply, nearest support/demand, invalidation, and risk warning.",
    "- Clearly say this is educational analysis only.",
    "",
    "Return this JSON shape only:",
    JSON.stringify({ aiSummary: "" }),
    "",
    "Structured data:",
    JSON.stringify(
      {
        symbol,
        timeframe,
        currentPrice: result.currentPrice,
        structure: result.structure,
        invalidation: result.structure.invalidation,
        nearestSupport: findNearestSupport(result),
        nearestResistance: findNearestResistance(result),
        visibleZoneCount: Math.min(result.zones.length, 6),
      },
      null,
      2
    ),
  ].join("\n");
}

async function explainMarketZonesWithGemini({
  userId,
  language,
  symbol,
  timeframe,
  result,
  historical,
}: {
  userId: string;
  language: "fa" | "en";
  symbol: string;
  timeframe: string;
  result: ZonesResultForPrompt;
  historical: boolean;
}) {
  const prompt = buildZonesPrompt({ symbol, timeframe, result, historical });
  const responseText = await generateOpenAiJson(prompt, { feature:"Market Zones",
    validate:raw=>validateResponse(parseAiSummary(raw),{symbols:[symbol]}),routing:{charts:1,timeframes:1},
    userId,
    language,
    systemInstruction: MARKET_ZONES_SYSTEM_INSTRUCTION+" The server displays levels separately. "+responseRules(),
    timeoutMs: 25_000,
  });

  return parseAiSummary(responseText);
}

export async function analyzeMarketZones({
  userId,
  symbol,
  timeframe,
  language,
  historicalCandles,
}: {
  userId: string;
  symbol: string;
  timeframe: string;
  language: "fa" | "en";
  historicalCandles?: ProviderCandle[];
}): Promise<ZonesResponse & { dataWarning?: string; marketDataProviderConfigured: boolean }> {
  const normalizedSymbol = normalizeMarketSymbol(symbol);
  const normalizedTimeframe = normalizeMarketTimeframe(timeframe);

  if (!normalizedTimeframe) {
    throw new Error("Unsupported timeframe");
  }

  const providerCandles = historicalCandles ??
    normalizeProviderCandles(
        await getLatestCandles({
          symbol: normalizedSymbol,
          timeframe: normalizedTimeframe,
          limit: 220,
        })
      );
  if (providerCandles.length < 40) throw new Error("Insufficient candle data for analysis");
  verifyCandles(providerCandles,normalizedTimeframe,Boolean(historicalCandles));
  const candles = providerCandles.map(toNumericCandle);

  const algorithmicResult = detectMarketZones(candles, { language, maxZones: 14 });
  const resultBase = {
    ...algorithmicResult,
    candles: candles.slice(-180),
    disclaimer: algorithmicResult.disclaimer,
  };
  const aiSummary = await explainMarketZonesWithGemini({
    userId,
    language,
    symbol: normalizedSymbol,
    timeframe: normalizedTimeframe,
    result: resultBase,
    historical: Boolean(historicalCandles),
  }).catch((error: unknown) => {
    if (error instanceof AiQuotaError) throw error;
    invalidResult()
    return buildFallbackSummary(resultBase, language);
  });

  return {
    symbol: normalizedSymbol,
    timeframe: normalizedTimeframe,
    ...resultBase,
    aiSummary,
    marketDataProviderConfigured: !historicalCandles,
    dataWarning: historicalCandles ? (language === "fa"
      ? "دادهٔ تاریخی واردشده. این نمودار وضعیت زندهٔ بازار را نشان نمی‌دهد."
      : "User-imported historical data. The displayed levels describe the file’s last recorded close.") : undefined,
  };
}
