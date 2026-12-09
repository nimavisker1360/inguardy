CREATE SEQUENCE "TronPaymentAddressIndex" MINVALUE 1 MAXVALUE 2147483647 NO CYCLE;

ALTER TABLE "Payment"
  ADD COLUMN "tronAddressIndex" INTEGER,
  ADD COLUMN "tronVerifiedTxid" TEXT,
  ADD COLUMN "nextVerificationAt" TIMESTAMP(3),
  ADD COLUMN "quotedDurationDays" INTEGER;

CREATE UNIQUE INDEX "Payment_tronAddressIndex_key" ON "Payment" ("tronAddressIndex");
CREATE UNIQUE INDEX "Payment_automatic_wallet_key" ON "Payment" ("walletAddress")
  WHERE "tronAddressIndex" IS NOT NULL;
CREATE INDEX "Payment_status_nextVerificationAt_idx" ON "Payment" ("status", "nextVerificationAt");
