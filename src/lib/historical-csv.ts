import type { Candle, MarketTimeframe } from "@/server/market/market-data-service";

type HistoricalFrame = MarketTimeframe | "M1" | "M30" | "W1";
export const historicalFrameMs: Record<HistoricalFrame, number> = {
  M1: 60_000, M30: 1_800_000, W1: 604_800_000,
  M5: 300_000, M15: 900_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
};

export function historicalCandlesFitFrame(candles: Candle[], frame: HistoricalFrame) {
  const interval = historicalFrameMs[frame];
  let matching = false;
  for (let index = 1; index < candles.length; index++) {
    const gap = Date.parse(candles[index].time) - Date.parse(candles[index - 1].time);
    if (!Number.isFinite(gap) || gap <= 0 || gap % interval && gap !== interval + 3_600_000 && !(frame === "D1" && gap === interval - 3_600_000)) return false;
    if (gap === interval) matching = true;
  }
  return matching;
}

type HistoricalCsvOptions = {
  maxCandles?: number;
  utcOffsetMinutes?: number;
  skipFormingCandle?: boolean;
};

function readCandleTime(source: string, frame: HistoricalFrame, offsetMs: number) {
  let stamp = source.replace(/^(\d{4})\.(\d{2})\.(\d{2})/, "$1-$2-$3").replace(/\s+/, "T");
  if ((frame === "D1" || frame === "W1") && /^\d{4}-\d{2}-\d{2}$/.test(stamp)) stamp += "T00:00:00";
  const parts = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/i.exec(stamp);
  if (!parts) return NaN;
  const calendar = new Date(`${parts[1]}T00:00:00Z`);
  if (!Number.isFinite(calendar.getTime()) || !calendar.toISOString().startsWith(parts[1])) return NaN;
  return parts[2] ? Date.parse(stamp) : Date.parse(stamp + "Z") - offsetMs;
}

export function parseHistoricalCsv(content: string, frame: HistoricalFrame, options: HistoricalCsvOptions = {}) {
  const lines = content.replace(/^\uFEFF/, "").trim().split(/\r?\n/).filter(line => line.trim());
  const header = lines.shift() ?? "";
  const delimiter = header.includes("\t") ? "\t" : header.includes(";") ? ";" : ",";
  const split = (line: string) => line.split(delimiter).map(cell => cell.trim().replace(/^"(.*)"$/, "$1"));
  const columns = split(header).map(cell => cell.toLowerCase().replace(/^<([^>]+)>$/, "$1"));
  const timeIndex = columns.findIndex(cell => ["time", "timestamp", "datetime", "date"].includes(cell));
  const dateIndex = columns.indexOf("date");
  const clockIndex = columns.indexOf("time");
  const [openIndex, highIndex, lowIndex, closeIndex] = ["open", "high", "low", "close"].map(col => columns.indexOf(col));
  const spreadIndex = columns.findIndex(cell => ["spread", "spread_points"].includes(cell));
  const volumeIndex = columns.findIndex(cell => ["volume", "tickvol", "tick_volume"].includes(cell));
  if (Math.min(timeIndex, openIndex, highIndex, lowIndex, closeIndex) < 0) throw new Error("Use a CSV with time, open, high, low and close columns. Volume is optional.");
  const maxCandles = options.maxCandles ?? 5_000;
  if (lines.length < 40 || lines.length > maxCandles) throw new Error(`The CSV must contain 40–${maxCandles.toLocaleString("en-US")} candles.`);
  const offset = (options.utcOffsetMinutes ?? 0) * 60_000;
  const interval = historicalFrameMs[frame];
  const now = Date.now();
  const candles: Candle[] = lines.map((line, index) => {
    const cells = split(line);
    const source = dateIndex >= 0 && clockIndex >= 0
      ? `${cells[dateIndex] ?? ""}T${cells[clockIndex] ?? ""}`
      : cells[timeIndex] ?? "";
    const timestamp = readCandleTime(source, frame, offset);
    const [open, high, low, close] = [openIndex, highIndex, lowIndex, closeIndex].map(column => Number(cells[column]));
    const volume = cells[volumeIndex] ? Number(cells[volumeIndex]) : undefined;
    const spreadPoints = cells[spreadIndex] ? Number(cells[spreadIndex]) : undefined;
    if (spreadPoints !== undefined && (!Number.isFinite(spreadPoints) || spreadPoints < 0)) throw new Error("Invalid spread on CSV row " + (index + 2));
    if (!Number.isFinite(timestamp) || timestamp > now || (!options.skipFormingCandle && timestamp + interval > now) ||
      ![open, high, low, close].every(value => Number.isFinite(value) && value > 0) ||
      high < Math.max(open, close) || low > Math.min(open, close) ||
      (volume !== undefined && (!Number.isFinite(volume) || volume < 0))) {
      throw new Error("Invalid historical candle on CSV row " + (index + 2) + ".");
    }
    return { time: new Date(timestamp).toISOString(), open, high, low, close, ...(spreadPoints === undefined ? {} : { spreadPoints }), ...(volume === undefined ? {} : { volume }) };
  }).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (!historicalCandlesFitFrame(candles, frame)) throw new Error("The candles must be unique and match the selected timeframe.");
  const last = candles.at(-1);
  if (options.skipFormingCandle && last && Date.parse(last.time) + interval > now) candles.pop();
  if (candles.length < 40) throw new Error("The CSV must contain at least 40 complete candles.");
  return candles;
}

export async function readHistoricalCsv(file: File, frame: HistoricalFrame, options?: HistoricalCsvOptions) {
  const maxMegabytes = options?.maxCandles ? 10 : 2;
  if (file.size > maxMegabytes * 1_000_000) throw new Error(`Choose a CSV no larger than ${maxMegabytes} MB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let encoding = "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = "utf-16be";
  return parseHistoricalCsv(new TextDecoder(encoding).decode(bytes), frame, options);
}

export function aggregateHistoricalCandles(candles: Candle[], frame: HistoricalFrame) {
  const interval = historicalFrameMs[frame];
  const buckets = new Map<number, Candle>();
  for (const bar of candles) {
    const slot = Math.floor(Date.parse(bar.time) / interval) * interval;
    const bucket = buckets.get(slot);
    if (!bucket) {
      buckets.set(slot, { ...bar, time: new Date(slot).toISOString() });
      continue;
    }
    bucket.high = Math.max(bucket.high, bar.high);
    bucket.low = Math.min(bucket.low, bar.low);
    bucket.close = bar.close;
    bucket.volume = bucket.volume === undefined || bar.volume === undefined ? undefined : bucket.volume + bar.volume;
  }
  return [...buckets.values()];
}
