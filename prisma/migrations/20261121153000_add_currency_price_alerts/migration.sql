CREATE TABLE "PriceAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "targetPrice" DECIMAL(18,8) NOT NULL,
    "upperPrice" DECIMAL(18,8),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "triggeredAt" TIMESTAMP(3),
    "matchedAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "emailSentAt" TIMESTAMP(3),
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "emailRetryAt" TIMESTAMP(3),

    CONSTRAINT "PriceAlert_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PriceAlert_price_check" CHECK ("targetPrice" > 0 AND ("upperPrice" IS NULL OR "upperPrice" > "targetPrice")),
    CONSTRAINT "PriceAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "PriceAlert_userId_triggeredAt_idx" ON "PriceAlert"("userId", "triggeredAt");
CREATE INDEX "PriceAlert_symbol_triggeredAt_idx" ON "PriceAlert"("symbol", "triggeredAt");
CREATE INDEX "PriceAlert_emailEnabled_emailSentAt_emailRetryAt_idx" ON "PriceAlert"("emailEnabled", "emailSentAt", "emailRetryAt");
