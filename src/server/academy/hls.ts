import { z } from "zod";
import { segmentAllowed } from "./rules";

const variantSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  bandwidth: z.number().int().positive(),
  segments: z.array(z.number().positive()).min(1),
});
export const hlsSchema = z.object({
  storage: z.enum(["local", "object"]).optional(),
  directory: z.string().regex(/^hls-[a-f0-9-]+$/),
  variants: z.array(variantSchema).min(1).max(4),
});
export type Hls = z.infer<typeof hlsSchema>;

export function parseVariant(contents: string, variantIndex: number) {
  const lines = contents.trim().split(/\r?\n/);
  if (
    lines[0] !== "#EXTM3U" ||
    !lines.includes("#EXT-X-ENDLIST") ||
    !lines.some((line) => line.startsWith("#EXT-X-KEY:METHOD=AES-128"))
  ) {
    throw new Error("Expected a complete encrypted FFmpeg output");
  }
  const segments: number[] = [];
  lines.forEach((line, index) => {
    if (!line.startsWith("#EXTINF:")) return;
    const duration = Number(line.slice(8).split(",")[0]);
    const name = "v" + variantIndex + "-" + String(segments.length).padStart(5, "0") + ".ts";
    if (!Number.isFinite(duration) || duration <= 0 || duration > 10 || lines[index + 1] !== name)
      throw new Error("Invalid HLS segment");
    segments.push(duration);
  });
  if (!segments.length) throw new Error("No HLS segments");
  return segments;
}

export function mediaEntry(hls: Hls, name: string, contiguousMs: number | null) {
  if (name === "master.m3u8") {
    const lines = ["#EXTM3U", "#EXT-X-VERSION:3"];
    hls.variants.forEach(({ width, height, bandwidth }, i) => {
      lines.push(
        "#EXT-X-STREAM-INF:BANDWIDTH=" + bandwidth + ",RESOLUTION=" + width + "x" + height,
        "v" + i + ".m3u8",
      );
    });
    return { playlist: lines.join("\n") + "\n" };
  }
  const playlist = /^v([0-3])\.m3u8$/.exec(name);
  const variant = playlist ? hls.variants[Number(playlist[1])] : null;
  if (playlist && variant) {
    const durations = variant.segments;
    const lines = [
      "#EXTM3U",
      "#EXT-X-VERSION:3",
      "#EXT-X-TARGETDURATION:" + Math.ceil(Math.max(...durations)),
      "#EXT-X-MEDIA-SEQUENCE:0",
      "#EXT-X-PLAYLIST-TYPE:VOD",
      '#EXT-X-KEY:METHOD=AES-128,URI="v' + playlist[1] + '.key"',
    ];
    durations.forEach((duration, i) => {
      lines.push(
        "#EXTINF:" + duration.toFixed(6) + ",",
        "v" + playlist[1] + "-" + String(i).padStart(5, "0") + ".ts",
      );
    });
    return { playlist: [...lines, "#EXT-X-ENDLIST", ""].join("\n") };
  }
  const key = /^v([0-3])\.key$/.exec(name);
  if (key && hls.variants[Number(key[1])]) return { file: name };
  const segment = /^v([0-3])-(\d{5})\.ts$/.exec(name);
  if (!segment) return null;
  const segments = hls.variants[Number(segment[1])]?.segments;
  const index = Number(segment[2]);
  if (!segments || index >= segments.length) return null;
  const startMs = Math.round(segments.slice(0, index).reduce((sum, duration) => sum + duration, 0) * 1000);
  if (contiguousMs !== null && !segmentAllowed(startMs, contiguousMs)) return { ahead: true };
  return { file: name };
}
