CREATE TABLE "ReplayBrokerHistory" (
    "accountId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "endDate" DATE NOT NULL,
    "candles" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReplayBrokerHistory_pkey" PRIMARY KEY ("accountId", "symbol", "timeframe", "endDate"),
    CONSTRAINT "ReplayBrokerHistory_accountId_fkey"
        FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
