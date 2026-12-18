import { linkedRules, newRule } from "./rules";
import type { PlaybookChecklistItemDto } from "@/types/playbooks";

type Template = {
  name: string;
  description: string;
  marketType: string;
  direction: string;
  symbols: string;
  timeframes: string;
  riskPerTrade: string;
  minRiskReward: string;
  entryRules: string;
  exitRules: string;
  riskRules: string;
  checklistItems: PlaybookChecklistItemDto[];
  sessionFilter?: string;
  newsFilter?: string;
  tradingStyle?: string;
};

const original: Template[] = [
  {
    name: "EMA Pullback",
    description: "Look for a pullback into the 20 and 50 EMA zone within a higher-timeframe trend.",
    newsFilter: "Do not enter within 15 minutes of high-impact news",
    marketType: "Forex, Metals",
    direction: "BOTH",
    riskPerTrade: "1",
    minRiskReward: "1.5",
    symbols: "EURUSD, GBPUSD, XAUUSD",
    timeframes: "M15, H1",
    entryRules: [
      "Price is aligned with the higher-timeframe trend",
      "20 EMA and 50 EMA are sloping in trade direction",
      "Pullback holds near the EMA zone",
      "Enter after bullish/bearish confirmation candle",
    ].join("\n"),
    exitRules: [
      "Take partial profit at 1R",
      "Move stop to breakeven after structure confirms",
      "Exit if price closes beyond the EMA zone against the trade",
    ].join("\n"),
    riskRules: [
      linkedRules.riskPerTrade,
      linkedRules.minimumRR,
      "Stop goes beyond the pullback swing",
      linkedRules.newsFilter,
    ].join("\n"),
    checklistItems: [
      { title: "Higher-timeframe trend confirmed", description: "", isRequired: true, sortOrder: 0 },
      { title: "EMA pullback zone respected", description: "", isRequired: true, sortOrder: 1 },
      { title: "Confirmation candle printed", description: "", isRequired: true, sortOrder: 2 },
      { title: "Minimum R:R met", description: "", isRequired: true, sortOrder: 3 },
    ],
  },
  {
    name: "London Breakout",
    description: "Mark the Asian range and watch for a confirmed break during the opening window.",
    sessionFilter: "London open window",
    marketType: "Forex",
    direction: "BOTH",
    riskPerTrade: "1",
    minRiskReward: "",
    symbols: "GBPUSD, EURUSD, GBPJPY",
    timeframes: "M5, M15",
    entryRules: [
      "Mark the Asian session high and low",
      linkedRules.session,
      "Enter after a clean break and retest or strong momentum break",
      "Avoid entries directly into nearby higher-timeframe resistance/support",
    ].join("\n"),
    exitRules: [
      "Target first liquidity level or 2R",
      "Trail after price makes a new structure point",
      "Exit if breakout fails back inside the range",
    ].join("\n"),
    riskRules: [
      linkedRules.riskPerTrade,
      "Maximum one breakout attempt per direction",
      "Stop goes inside or beyond the opposite side of the trigger structure",
      "No trade after the selected window closes",
    ].join("\n"),
    checklistItems: [
      { title: "Asian range marked", description: "", isRequired: true, sortOrder: 0 },
      { title: "Selected session active", description: "", isRequired: true, sortOrder: 1 },
      { title: "Breakout has confirmation", description: "", isRequired: true, sortOrder: 2 },
      { title: "No high-impact news conflict", description: "", isRequired: true, sortOrder: 3 },
    ],
  },
  {
    name: "SMC / Order Block",
    description: "Look for displacement after a liquidity sweep and wait for mitigation of the order block.",
    marketType: "Forex, Metals, Indices",
    direction: "BOTH",
    riskPerTrade: "1",
    minRiskReward: "2",
    symbols: "EURUSD, GBPUSD, XAUUSD, NAS100",
    timeframes: "M15, H1, H4",
    entryRules: [
      "Higher-timeframe bias is defined",
      "Liquidity sweep or displacement confirms intent",
      "Valid order block or fair value gap is identified",
      "Enter on mitigation with lower-timeframe confirmation",
    ].join("\n"),
    exitRules: [
      "Target opposing liquidity or imbalance",
      "Take partials at 1R or first reaction level",
      "Exit if market structure invalidates the idea",
    ].join("\n"),
    riskRules: [
      linkedRules.riskPerTrade,
      "Stop goes beyond the order block or invalidation point",
      linkedRules.minimumRR,
      "Skip if entry is too far from invalidation",
    ].join("\n"),
    checklistItems: [
      { title: "HTF bias documented", description: "", isRequired: true, sortOrder: 0 },
      { title: "Liquidity sweep or displacement present", description: "", isRequired: true, sortOrder: 1 },
      { title: "Valid order block selected", description: "", isRequired: true, sortOrder: 2 },
      { title: "Invalidation and target defined", description: "", isRequired: true, sortOrder: 3 },
    ],
  },
];

function example(
  name: string,
  marketType: string,
  symbols: string,
  timeframes: string,
  description: string,
  entry: string,
  exit: string,
  stop: string,
  confirmation: string,
  sessionFilter = "",
  tradingStyle = "Day Trading",
): Template {
  return {
    name,
    marketType,
    symbols,
    timeframes,
    description,
    direction: "BOTH",
    riskPerTrade: "0.5",
    minRiskReward: "2",
    tradingStyle,
    sessionFilter,
    entryRules: entry,
    exitRules: exit,
    riskRules: [
      linkedRules.riskPerTrade,
      linkedRules.minimumRR,
      stop,
      sessionFilter ? linkedRules.session : "",
    ]
      .filter(Boolean)
      .join("\n"),
    checklistItems: [confirmation, "Invalidation and target marked"].map((title, sortOrder) => ({
      title,
      sortOrder,
      isRequired: true,
    })),
  };
}
export const templates = [
  ...original,
  example(
    "Liquidity Sweep",
    "Forex, Metals",
    "EURUSD, XAUUSD",
    "M5, M15",
    "Study failed breaks of the prior session range.",
    "Wait for a sweep and a close back inside the range.",
    "Exit at the opposite side of the range or on a second break.",
    "Mark invalidation beyond the sweep extreme.",
    "Price reclaimed the swept level",
  ),
  example(
    "Fair Value Gap",
    "Forex, Indices",
    "GBPUSD, NAS100",
    "M15, H1",
    "Track the first revisit of a three-candle imbalance.",
    "Wait for rejection inside an unfilled gap.",
    "Exit at the impulse high or low.",
    "Invalidate on a close through the far edge of the gap.",
    "First and third candle wicks do not overlap",
  ),
  example(
    "Break of Structure",
    "Forex",
    "EURUSD, USDJPY",
    "H1, H4",
    "Follow a confirmed close beyond a significant swing.",
    "Enter on the first higher low or lower high after the break.",
    "Exit on an opposing structure break.",
    "Define the stop beyond the protected swing.",
    "Break confirmed by a candle close",
  ),
  example(
    "Breakout and Retest",
    "Indices, Stocks",
    "US500, AAPL",
    "M15, H1",
    "Observe a level changing from resistance to support or the reverse.",
    "Wait for the broken level to hold on a retest.",
    "Exit at the next marked level.",
    "Cancel on a close back inside the previous range.",
    "Retest held on the closing price",
  ),
  example(
    "Trend Following",
    "Futures, Forex",
    "ES, EURUSD",
    "H4, D1",
    "Follow a sequence of higher highs or lower lows.",
    "Enter on a continuation close in the dominant direction.",
    "Trail behind confirmed swing points.",
    "Invalidate when the prior swing breaks.",
    "Two consecutive swings agree with direction",
    "",
    "Swing Trading",
  ),
  example(
    "Support and Resistance",
    "Stocks, Forex",
    "AAPL, GBPUSD",
    "H1, D1",
    "Map prior reactions around a horizontal zone.",
    "Wait for rejection of a tested zone.",
    "Exit near the next opposing zone.",
    "Place invalidation outside the reaction zone.",
    "Zone has at least two prior reactions",
  ),
  example(
    "Range Trading",
    "Crypto",
    "BTCUSD, ETHUSD",
    "M15, H1",
    "Compare reversals between established range boundaries.",
    "Wait for a failed push out of the range.",
    "Reassess at the midpoint and exit at the far edge.",
    "Invalidate on a sustained break outside the range.",
    "Both boundaries have been tested",
  ),
  example(
    "Gold Scalping",
    "Metals",
    "XAUUSD",
    "M1, M5",
    "Study short moves around intraday gold levels.",
    "Wait for a rejection candle at the marked level.",
    "Exit at the nearest intraday pivot.",
    "Skip when the spread exceeds the planned allowance.",
    "Spread and nearby news checked",
    "",
    "Scalping",
  ),
  example(
    "New York Session",
    "Forex, Indices",
    "EURUSD, NAS100",
    "M5, M15",
    "Study the opening range in a selected trading session.",
    "Wait for an opening range break and retest.",
    "Exit before the selected session ends.",
    "Invalidate if price returns to the range midpoint.",
    "Opening range and session clock checked",
    "New York",
  ),
  example(
    "Multi-Timeframe Confirmation",
    "Forex, Crypto",
    "EURUSD, SOLUSD",
    "M15, H1, H4",
    "Compare higher-timeframe direction with a lower-timeframe trigger.",
    "Wait for an M15 trigger aligned with the H1 and H4 bias.",
    "Exit if the H1 bias reverses.",
    "Keep invalidation beyond the trigger swing.",
    "All three timeframes reviewed",
  ),
];
export function templateRules(t: Template) {
  return (["ENTRY", "EXIT", "RISK"] as const).flatMap((section) => {
    const text = section === "ENTRY" ? t.entryRules : section === "EXIT" ? t.exitRules : t.riskRules;
    return text.split("\n").map((title) => newRule(section, title));
  });
}
