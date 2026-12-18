import path from "path";
import { normalizeChart, storeChart } from "@/server/private-chart";

const DEFAULT_SCREENSHOT_TIMEFRAME = "M5";
const DEFAULT_SCREENSHOT_BARS = 120;
const DEFAULT_SCREENSHOT_DIR = "journal_screenshots";
const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export type JournalScreenshotType = "entry" | "exit";

export type JournalScreenshotUploadInput = {
  accountNumber: string;
  broker: string;
  serverName: string;
  positionId: string;
  dealTicket: string;
  type: JournalScreenshotType;
  capturedAt: Date;
  status: string;
  imageBase64: string;
};

export type JournalScreenshotUploadResult = {
  imageUrl: string;
  storage: "private";
};

function readEnv(name: string, fallback = "") {
  return process.env[name]?.trim() || fallback;
}

function readPositiveInteger(name: string, fallback: number) {
  const parsed = Number(readEnv(name));

  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export type JournalScreenshotConfig = {
  uploadEnabled: boolean;
  apiBaseUrl: string;
  uploadSecretConfigured: boolean;
  timeframe: string;
  bars: number;
  directory: string;
};

export function getJournalScreenshotConfig(): JournalScreenshotConfig {
  return {
    uploadEnabled: readEnv("JOURNAL_UPLOAD_ENABLED").toLowerCase() === "true",
    apiBaseUrl: readEnv("JOURNAL_API_BASE_URL"),
    uploadSecretConfigured: readEnv("JOURNAL_UPLOAD_SECRET") !== "",
    timeframe: readEnv(
      "JOURNAL_SCREENSHOT_TIMEFRAME",
      DEFAULT_SCREENSHOT_TIMEFRAME
    ),
    bars: readPositiveInteger("JOURNAL_SCREENSHOT_BARS", DEFAULT_SCREENSHOT_BARS),
    directory: readEnv("JOURNAL_SCREENSHOT_DIR", DEFAULT_SCREENSHOT_DIR),
  };
}

export function buildJournalScreenshotPath(
  symbol: string,
  positionId: string,
  fileName: string
) {
  const config = getJournalScreenshotConfig();
  const safeSymbol = symbol.trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, "");
  const safePositionId = positionId.trim().replace(/[^A-Za-z0-9_.-]/g, "");
  const safeFileName = fileName.trim().replace(/[^A-Za-z0-9_.-]/g, "");

  return path.join(config.directory, safeSymbol, safePositionId, safeFileName);
}

export function decodeBase64Png(imageBase64: string) {
  const normalized = imageBase64
    .replace(/^data:image\/png;base64,/i, "")
    .replace(/\s/g, "");

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error("Screenshot must be valid base64");
  }

  const buffer = Buffer.from(normalized, "base64");

  if (buffer.length === 0) {
    throw new Error("Screenshot image is empty");
  }

  if (buffer.length > MAX_SCREENSHOT_BYTES) {
    throw new Error("Screenshot image is too large");
  }

  if (!buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error("Screenshot must be a PNG image");
  }

  return buffer;
}

export async function uploadJournalScreenshot(input: JournalScreenshotUploadInput, userId: string): Promise<JournalScreenshotUploadResult> {
  const bytes = await normalizeChart(decodeBase64Png(input.imageBase64), "image/png");
  return { imageUrl: await storeChart(userId, bytes), storage: "private" };
}
