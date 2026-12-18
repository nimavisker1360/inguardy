import { prisma } from "@/lib/prisma";
import { calendarFor } from "@/lib/market-calendar";
import { historicalFrameMs } from "@/lib/historical-csv";
import { ranges, day, referenceId, type Offer } from "@/lib/market-history";

// Scan only discontinuities in the immutable archive, then classify each against the feed calendar.
// A preset is a convenience. The worker always validates every requested slot and the actual seed.
const scans = new Map<string, { until: number; value: Promise<number[]> }>();
async function discontinuities(o: Offer, frame: "M1" | "M5", start: number, end: number) {
  const step = historicalFrameMs[frame],
    key = [o.version, frame, start, end].join(":");
  const cached = scans.get(key);
  if (cached && cached.until > Date.now()) return cached.value;
  const check = async () => {
    const gaps = await prisma.$queryRaw<{ a: Date; b: Date }[]>`
 WITH ordered AS (SELECT time,lag(time,1,${new Date(start - step)}::timestamp) OVER(ORDER BY time) AS prev FROM "ReplayReferenceCandle"
 WHERE dataset=${referenceId(o.symbol)} AND symbol=${o.symbol} AND timeframe=${frame} AND time>=${new Date(start)} AND time<${new Date(end)})
 SELECT prev AS a,time AS b FROM ordered WHERE EXTRACT(EPOCH FROM time-prev) * 1000 > ${step}
 UNION ALL SELECT COALESCE(max(time),${new Date(start - step)}::timestamp),${new Date(end)}::timestamp FROM ordered`;
    const open = calendarFor({ ...o.profile, timeframe: frame });
    const bad: number[] = [];
    for (const row of gaps) {
      for (let t = +row.a + step; t < +row.b; t += step) {
        if (open(t)) {
          bad.push(t);
          t = Math.min(+row.b - step, Math.floor(t / day) * day + day - step);
        }
      }
    }
    return bad;
  };
  if (scans.size > 64) scans.clear();
  const value = check().catch((err) => {
    scans.delete(key);
    throw err;
  });
  scans.set(key, { until: Date.now() + 300000, value });
  return value;
}
export async function archiveRanges(o: Offer) {
  const bad: Offer["unavailable"] = {};
  for (const base of ["M1", "M5"] as const) {
    const frames = o.frames.filter((f) => (o.symbol === "BTCUSD" || f === "M1" ? "M1" : "M5") === base);
    const checks = frames.flatMap((f) =>
      ranges(o, f)
        .filter((r) => r.allowed)
        .map((r) => ({ ...r, f })),
    );
    if (!checks.length) continue;
    const start = Math.max(Date.parse(o.first), Math.min(...checks.map((r) => Date.parse(r.startDate))) - 4 * day);
    const gaps = await discontinuities(o, base, start, Date.parse(o.last) + day);
    for (const r of checks)
      if (gaps.some((t) => t >= Date.parse(r.startDate) && t < Date.parse(r.endDate) + day)) {
        (bad[r.f] ??= []).push(r.n);
      }
  }
  return bad;
}
