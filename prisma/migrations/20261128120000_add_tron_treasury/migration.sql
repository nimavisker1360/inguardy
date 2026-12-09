CREATE TABLE "TronTreasuryAddress" (
  "address" TEXT NOT NULL PRIMARY KEY,
  "derivationIndex" INTEGER NOT NULL UNIQUE,
  "destination" TEXT,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "balanceUnits" BIGINT,
  "receivedUnits" BIGINT,
  "sweptUnits" BIGINT,
  "outgoingUnits" BIGINT,
  "paidFeeSun" BIGINT,
  "estimatedFeeSun" BIGINT,
  "latestSweepTxid" TEXT,
  "checkedAt" TIMESTAMP(3),
  "nextCheckAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkFailed" BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX "TronTreasuryAddress_nextCheckAt_idx" ON "TronTreasuryAddress" ("nextCheckAt");

INSERT INTO "TronTreasuryAddress" ("address", "derivationIndex", "issuedAt")
SELECT "walletAddress", "tronAddressIndex", "createdAt"
FROM "Payment" WHERE "tronAddressIndex" IS NOT NULL;
