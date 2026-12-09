import Link from "next/link";
import { verifiedSummary } from "@/lib/market-intelligence/analytics";
import { marketPath } from "@/lib/market-intelligence/types";
import { marketAccess } from "@/server/market-intelligence/access";
import { providerFor } from "@/server/market-intelligence/provider";
import { Panel, SourceBadge } from "./shared";

const price = (value?: number | null) => value == null ? "—" : Intl.NumberFormat("en", { maximumFractionDigits: 5 }).format(value);

export async function RiskMarketContext({ user }: { user: { id: string; role?: string | null; email?: string | null } }) {
  const access = await marketAccess(user).catch(() => null);
  if (!access?.market) return null;
  const { settings } = access;
  const provider = providerFor(settings, "risk-guardian");
  const instrument = settings.instruments[0];
  if (!provider || !instrument) return null;
  const [quote, summary] = await Promise.all([
    provider.quote(instrument),
    settings.timeframes.includes("1h") ? provider.series(instrument, "1h", 310).then(series => verifiedSummary(series, 14)) : null,
  ]);
  const source = quote?.source ?? summary?.source;
  if (!source) return null;
  const spread = quote?.ask != null && quote.bid != null ? quote.ask - quote.bid : null;
  return <div className="market-workspace mt-4">
    <Panel title="Verified market context" aside={<SourceBadge source={source} />}>
      <p className="px-4 py-3 text-sm text-[var(--mi-muted)]">
        <Link className="font-semibold underline" href={marketPath + "/chart?symbol=" + encodeURIComponent(instrument)}>{instrument}</Link>
        {" · 1h ATR " + price(summary?.volatility?.atr) + " · Spread " + price(spread)}
        {source.freshness === "stale" ? " · Observations are stale" : ""}
        {" · "}<a className="underline" href="https://twelvedata.com" rel="noopener" target="_blank">Twelve Data</a>
      </p>
    </Panel>
  </div>;
}
