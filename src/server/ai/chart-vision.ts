import sharp from "sharp";
import prisma from "@/lib/prisma";
import { flags } from "./router";
import { decideForUser } from "./routing-access";

export const visionTopics = [
  "Market structure",
  "BOS",
  "CHoCH",
  "Liquidity zones",
  "Equal highs and lows",
  "Fair value gaps",
  "Order blocks",
  "Support and resistance",
  "Entry reasoning",
  "Stop loss placement",
  "Risk/reward",
  "Multi-timeframe context",
] as const;

export async function redactForMock(bytes: Uint8Array) {
  const image = sharp(bytes, {
    limitInputPixels: 20_000_000,
    failOn: "warning",
  });
  const { width, height, format, pages } = await image.metadata();
  if (
    !width ||
    !height ||
    width < 640 ||
    height < 360 ||
    (pages ?? 1) > 1 ||
    !["webp", "jpeg", "png"].includes(format ?? "")
  )
    return null;
  // Discard toolbars, account panels and metadata. The mock only receives a coarse greyscale grid.
  const grid = await image
    .extract({
      left: Math.floor(width * 0.15),
      top: Math.floor(height * 0.2),
      width: Math.floor(width * 0.7),
      height: Math.floor(height * 0.6),
    })
    .removeAlpha()
    .grayscale()
    .resize(64, 36, { fit: "fill" })
    .raw()
    .toBuffer();
  if (Math.max(...grid) - Math.min(...grid) < 20) return null;
  return grid;
}
export async function visionPreview(
  userId: string,
  ids: string[],
  confirmed: boolean,
) {
  if (
    !flags().vision ||
    !ids.length ||
    ids.length > 3 ||
    new Set(ids).size !== ids.length
  )
    throw Error("Unavailable");
  const charts = await prisma.privateChart.findMany({
    where: { userId, id: { in: ids } },
    select: { id: true },
  });
  if (charts.length !== ids.length) throw Error("Unavailable");
  const d = await decideForUser(
    {
      prompt: "",
      task: ids.length > 1 ? "complexChart" : "standardChart",
      images: ids.length,
      structured: true,
      maxOutput: 1200,
    },
    userId,
    true,
  );
  const quote = {
    mock: true,
    credits: d.requiredCredits,
    charged: 0,
    model: d.target,
    reason: d.decision,
    ready: d.decision === "image-tokens-unverified",
    paidEnabled: false,
  };
  if (!confirmed || !quote.ready) return { quote };
  const facts = [];
  for (const id of ids) {
    const file = await prisma.privateChart.findFirstOrThrow({
      where: { userId, id },
      select: { bytes: true },
    });
    const grid = await redactForMock(file.bytes);
    if (!grid)
      return {
        quote,
        warning:
          "Please provide a sharper, higher-resolution chart with clear contrast.",
      };
    facts.push({
      contrast: Math.max(...grid) - Math.min(...grid),
      readablePrice: null,
    });
  }
  // Closed vocabulary and no trade/price fields from a model. No image leaves this process.
  return {
    quote,
    facts,
    estimates: visionTopics.map((topic) => ({
      topic,
      status: "unverified" as const,
    })),
    warning:
      "Mock only. Prices are unknown. Potential zones are not orders. No trades, signals or guaranteed returns.",
  };
}
