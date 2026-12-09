CREATE TABLE "FxOptionExpiryBatch" (
    "id" TEXT NOT NULL,
    "sourceGuid" TEXT,
    "sourceUrl" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "expiryDate" DATE NOT NULL,
    "cutTime" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FxOptionExpiryBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FxOptionExpiryEntry" (
    "batchId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "pair" TEXT NOT NULL,
    "strike" TEXT NOT NULL,
    "volume" TEXT NOT NULL,
    "note" TEXT,
    CONSTRAINT "FxOptionExpiryEntry_pkey" PRIMARY KEY ("batchId", "position"),
    CONSTRAINT "FxOptionExpiryEntry_batchId_fkey" FOREIGN KEY ("batchId")
        REFERENCES "FxOptionExpiryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FxOptionExpiryBatch_sourceGuid_key" ON "FxOptionExpiryBatch"("sourceGuid");
CREATE UNIQUE INDEX "FxOptionExpiryBatch_sourceUrl_key" ON "FxOptionExpiryBatch"("sourceUrl");
CREATE INDEX "FxOptionExpiryBatch_expiryDate_publishedAt_idx" ON "FxOptionExpiryBatch"("expiryDate", "publishedAt");
CREATE INDEX "FxOptionExpiryEntry_batchId_pair_idx" ON "FxOptionExpiryEntry"("batchId", "pair");
