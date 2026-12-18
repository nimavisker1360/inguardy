import { localClock } from "./ai-backtest/calendar";
import { historicalFrameMs } from "./historical-csv";
import type { Settings } from "./ai-backtest/rules";
const dayMs = 86400000;
export function calendarFor(
  rules: Pick<Settings, "market" | "customMarketHours" | "extraHours" | "marketClosures" | "timeframe">,
) {
  const span = historicalFrameMs[rules.timeframe];
  const ny = localClock("America/New_York");
  const sessions = [rules.customMarketHours, ...(rules.extraHours ?? [])].flatMap((hours) =>
    hours ? [{ ...hours, locate: localClock(hours.timezone) }] : [],
  );
  const closures = rules.marketClosures.map((closure) => [Date.parse(closure.from), Date.parse(closure.to)]);
  return (opening: number) => {
    // Daily sessions are identified by the trading day around the bar midpoint.
    const time = span === dayMs ? opening + span / 2 : opening;
    if (closures.some(([from, to]) => from <= time && time < to)) return false;
    if (span === dayMs * 7) return true;
    if (sessions.length)
      return sessions.some(({ locate, days, start, end }) => {
        const { day, clock } = locate(time);
        if (span === dayMs) return days.includes(start > end ? (day + 6) % 7 : day);
        return start < end
          ? days.includes(day) && clock >= start && clock < end
          : (clock >= start && days.includes(day)) || (clock < end && days.includes((day + 6) % 7));
      });
    if (rules.market === "crypto") return true;
    if (rules.market === "forex") {
      const { day, clock } = ny(time);
      return day === 0 ? clock >= "17:00" : day === 5 ? clock < "17:00" : day !== 6;
    }
    return false;
  };
}
