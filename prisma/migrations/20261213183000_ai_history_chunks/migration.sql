ALTER TABLE "AiBacktestJob" ADD COLUMN "usage" JSONB;
CREATE TABLE "AiHistoryChunk" (
  "key" TEXT PRIMARY KEY,
  "accountId" TEXT NOT NULL REFERENCES "TradingAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "start" TIMESTAMPTZ NOT NULL,
  "end" TIMESTAMPTZ NOT NULL,
  "bars" JSONB NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL
);
CREATE INDEX "AiHistoryChunk_expiresAt_idx" ON "AiHistoryChunk"("expiresAt");
CREATE INDEX "AiHistoryChunk_accountId_idx" ON "AiHistoryChunk"("accountId");
