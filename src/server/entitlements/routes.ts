import type { Key } from "@/lib/entitlements";
// Both page and API requests are checked. Resource ownership remains with the handler.
const gates: [RegExp, ...Key[]][] = [
  [/^\/(?:api\/)?dashboard\/growth-plan/, "improvement"],
  [/^\/(?:api\/)?dashboard\/challenges/, "challenges"],
  [/^\/dashboard\/tilt-check/, "tilt"],
  [/^\/dashboard\/academy\/certificate/, "certificate"],
  [
    /^\/api\/(?:integrations|downloads|journal\/connection)|^\/api\/trading-accounts\/(?:connect|mt5-quick-connect|[^/]+\/(?:sync|ctrader-sync|tradelocker-sync|journal-))/,
    "sync",
  ],
  [/^\/(?:api\/trading-accounts|dashboard\/accounts)/, "trades"],
  [/^\/(?:api|dashboard)\/(?:daily-journal|pre-trade-check)/, "daily"],
  [/^\/(?:api|dashboard)\/risk-guardian/, "risk"],
  [/^\/(?:api|dashboard)\/prop-firms/, "prop"],
  [/^\/(?:api|dashboard)\/backtest\/ai/, "backtest", "parallel"],
  [/^\/(?:api|dashboard)\/backtest\/history/, "history", "replay"],
  [/^\/api\/backtest\/candles/, "history", "replay"],
  [/^\/(?:api|dashboard)\/backtest/, "replay"],
  [/^\/api\/market-radar\/zones/, "zones"],
  [/^\/api\/market-radar\/analyze/, "scan"],
  [/^\/(?:api\/dashboard\/ai-chat|dashboard\/ai-reader)/, "assistant"],
  [/^\/(?:api\/)?journal\/analytics\/weekly-report/, "weekly"],
  [/^\/(?:api\/)?journal\/analytics\/discipline/, "behavior"],
  [
    /^\/(?:api\/)?journal\/(?:analytics|stats|summary|calendar)|^\/(?:api|dashboard)\/reports/,
    "analytics",
  ],
  [/^\/(?:api\/)?journal\/playbooks\/ai/, "strategy", "parallel"],
  [/^\/(?:api\/)?journal\/playbooks/, "playbooks"],
  [
    /^\/(?:api\/)?journal\/checklists|^\/api\/journal\/trades\/[^/]+\/checklists/,
    "checklists",
  ],
  [
    /^\/(?:api\/(?:trade-screenshots|journal\/charts|journal\/screenshot-file|journal\/trades\/[^/]+\/screenshots)|journal_screenshots)/,
    "images",
  ],
  [/^\/api\/trades\/[^/]+\/ai-chat/, "trades", "chat"],
  [/^\/api\/trades\/[^/]+\/ai-review/, "trades", "review"],
  [/^\/api\/trades\/[^/]+\/coach/, "trades", "coach"],
  [
    /^\/(?:api\/journal\/trades|api\/trades|dashboard\/trades|api\/tags)/,
    "trades",
  ],
  [/^\/(?:api\/)?journal(?:\/|$)/, "journal"],
];
export function routeFeatures(path: string, query: URLSearchParams): Key[] {
  const names = gates.find(([pattern]) => pattern.test(path))?.slice(1) as
    Key[] | undefined;
  const need = names ?? [];
  if (/^\/api\/journal\/trades\/[^/]+\/strategy-review/.test(path))
    need.push("playbooks");
  if (/^\/api\/journal\/trades\/[^/]+\/discipline/.test(path))
    need.push("behavior");
  if (/^\/api\/prop-firms\/[^/]+\/guard/.test(path)) need.push("risk");
  if (path === "/api/reports/journal" && query.get("format") === "csv")
    need.push("export");
  if (path.endsWith("/analytics") && path.includes("/playbooks/"))
    need.push("analytics");
  return need;
}
