import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/server-auth";
import { verifiedSummary } from "@/lib/market-intelligence/analytics";
import { marketTopics, type MarketTopic } from "@/lib/market-intelligence/education";
import { scenarios } from "@/lib/market-intelligence/simulation";
import { simulationWarning } from "@/lib/market-intelligence/types";
import { marketAccess } from "@/server/market-intelligence/access";
import { providerFor } from "@/server/market-intelligence/provider";

const schema = z.object({
  language: z.enum(["en", "fa"]).default("en"),
  topic: z.enum(Object.keys(marketTopics) as [MarketTopic, ...MarketTopic[]]).optional(),
  scenario: z.string().optional(),
  verified: z.literal("1").optional(),
});
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const access = await marketAccess(user);
    if (!access.market) return json({ error: "Market Intelligence access is restricted." }, 403);
    const result = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!result.success) return json({ error: "Select an available market topic." }, 400);
    const { language, topic, scenario, verified } = result.data;
    if (scenario) {
      if (!access.simulation) return json({ error: "Simulation access is restricted." }, 403);
      const item = scenarios.find(entry => entry.id === scenario);
      if (!item) return json({ error: "Scenario unavailable." }, 404);
      return json({ answer: simulationWarning + " " + item.explanation, classification: "SYNTHETIC" });
    }
    if (verified) {
      const { settings } = access;
      const symbol = settings.instruments[0];
      const frame = settings.timeframes.find(item => item === "1h") ?? settings.timeframes[0];
      const provider = providerFor(settings, "market-education");
      const summary = provider && symbol && frame ? verifiedSummary(await provider.series(symbol, frame, 310), 14) : null;
      return json({ summary, frame });
    }
    if (!topic) return json({ error: "Select a market topic." }, 400);
    return json({ answer: language === "fa" ? marketTopics[topic].definitionFa : marketTopics[topic].definition });
  } catch (error) {
    return authErrorResponse(error) ?? json({ error: "Market explanations are temporarily unavailable." }, 503);
  }
}
