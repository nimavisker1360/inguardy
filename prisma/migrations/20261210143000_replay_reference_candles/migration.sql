ALTER TABLE "BacktestSession" ADD COLUMN "referenceDataset" TEXT;

CREATE TABLE "ReplayReferenceCandle" (
    "dataset" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "time" TIMESTAMP(0) NOT NULL,
    "open" DOUBLE PRECISION NOT NULL,
    "high" DOUBLE PRECISION NOT NULL,
    "low" DOUBLE PRECISION NOT NULL,
    "close" DOUBLE PRECISION NOT NULL,
    "volume" DOUBLE PRECISION,
    CONSTRAINT "ReplayReferenceCandle_pkey" PRIMARY KEY ("dataset", "symbol", "timeframe", "time")
);
