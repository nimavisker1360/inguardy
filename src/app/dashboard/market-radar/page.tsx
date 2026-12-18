import { AIMarketRadar } from "@/components/dashboard/AIMarketRadar";
import { twelveDataLicensed } from "@/server/market/twelve-data-access";

export default async function MarketRadarPage() {

  return (
    <AIMarketRadar
      providerAnalysisAvailable={twelveDataLicensed("ai-market-radar")}
    />
  );
}
