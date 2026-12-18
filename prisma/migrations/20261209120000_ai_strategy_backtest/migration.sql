CREATE TABLE "AiBacktestJob" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "stage" TEXT,
    "requestKey" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "csv" TEXT,
    "output" JSONB,
    "error" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiBacktestJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AiBacktestJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AiBacktestJob_userId_kind_requestKey_key" ON "AiBacktestJob"("userId", "kind", "requestKey");
CREATE INDEX "AiBacktestJob_userId_createdAt_idx" ON "AiBacktestJob"("userId", "createdAt" DESC);
CREATE INDEX "AiBacktestJob_status_createdAt_idx" ON "AiBacktestJob"("status", "createdAt");
