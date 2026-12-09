import { notFound, redirect } from "next/navigation";
import { MarketWorkspace } from "@/components/market-intelligence/MarketWorkspace";
import { getCurrentUser } from "@/lib/server-auth";
import { marketPath, routes, type MarketView } from "@/lib/market-intelligence/types";
import { marketAccess } from "@/server/market-intelligence/access";
import { providerFor, twelveDataChartFeed } from "@/server/market-intelligence/provider";

export const dynamic = "force-dynamic";

export default async function MarketPage({ params, searchParams }: {
  params: Promise<{ view?: string[] }>;
  searchParams: Promise<{ symbol?: string | string[] }>;
}) {
  const [{ view: parts = [] }, query, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  if (!user) redirect("/login?redirect=" + marketPath);
  if (parts.length > 1 || (parts.length && (parts[0] === "overview" || !(routes as readonly string[]).includes(parts[0])))) notFound();
  const view = (parts[0] ?? "overview") as MarketView;
  const access = await marketAccess(user);
  const { settings } = access;
  const chartFeed = access.market && view === "chart" ? twelveDataChartFeed(settings) : null;
  const provider = access.market && view !== "chart" && providerFor(settings, "market-intelligence");
  return <MarketWorkspace view={view} access={access.market} radar={access.radar}
    simulation={access.simulation} demo={access.demo} hours={settings.hours}
    catalog={chartFeed?.instruments ?? (provider ? settings.instruments : [])}
    timeframes={chartFeed?.timeframes ?? (provider ? settings.timeframes : [])}
    twelveDataChart={chartFeed ? "licensed" : null} educationalDemo={settings.simulation}
    initialSymbol={typeof query.symbol === "string" ? query.symbol : undefined} preferenceKey={"inguardy-market-chart:" + user.id} />;
}
