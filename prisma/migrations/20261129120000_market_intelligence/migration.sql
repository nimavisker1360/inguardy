CREATE TABLE "MarketIntelligenceConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "settings" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "MarketWatchlist" (
    "userId" TEXT NOT NULL PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "instruments" TEXT[] NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "MarketDemoState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "payload" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
