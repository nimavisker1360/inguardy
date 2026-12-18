-- CreateTable
CREATE TABLE "HistoricalCandle" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "timestamp" TIMESTAMPTZ(3) NOT NULL,
    "open" DECIMAL(30,12) NOT NULL,
    "high" DECIMAL(30,12) NOT NULL,
    "low" DECIMAL(30,12) NOT NULL,
    "close" DECIMAL(30,12) NOT NULL,
    "volume" DECIMAL(36,12),
    "tickVolume" BIGINT,
    "spread" DECIMAL(30,12),
    "bid" DECIMAL(30,12),
    "ask" DECIMAL(30,12),
    "priceBasis" TEXT NOT NULL,
    "isComplete" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL,
    "dataVersion" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoricalCandle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketDataSyncJob" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "purpose" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "nextRun" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketDataSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricalDataCoverage" (
    "provider" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,
    "missing" INTEGER NOT NULL,
    "quality" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoricalDataCoverage_pkey" PRIMARY KEY ("provider","symbol","timeframe","start","end")
);

-- CreateIndex
CREATE INDEX "HistoricalCandle_expiresAt_idx" ON "HistoricalCandle"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "HistoricalCandle_providerId_instrumentId_timeframe_timestam_key" ON "HistoricalCandle"("providerId", "instrumentId", "timeframe", "timestamp");

-- CreateIndex
CREATE INDEX "MarketDataSyncJob_status_priority_nextRun_idx" ON "MarketDataSyncJob"("status", "priority", "nextRun");
