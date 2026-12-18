CREATE TABLE "ReplayBrokerCandle" (
    "accountId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "time" TIMESTAMP(0) NOT NULL,
    "open" DOUBLE PRECISION NOT NULL,
    "high" DOUBLE PRECISION NOT NULL,
    "low" DOUBLE PRECISION NOT NULL,
    "close" DOUBLE PRECISION NOT NULL,
    "volume" DOUBLE PRECISION,
    CONSTRAINT "ReplayBrokerCandle_pkey" PRIMARY KEY ("accountId", "symbol", "timeframe", "time"),
    CONSTRAINT "ReplayBrokerCandle_accountId_fkey"
        FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
