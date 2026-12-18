-- CreateTable
CREATE TABLE "CheckoutOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "original" DECIMAL(18,2) NOT NULL,
    "discount" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fulfilledAt" TIMESTAMP(3),
    "subscriptionId" TEXT,
    "fulfilledBy" TEXT,
    "noticeStatus" TEXT,

    CONSTRAINT "CheckoutOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckoutAttempt" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "providerId" TEXT,
    "invoiceId" TEXT,
    "payCurrency" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "fixedRate" BOOLEAN NOT NULL,
    "expected" DECIMAL(36,18),
    "paid" DECIMAL(36,18),
    "address" TEXT,
    "txHash" TEXT,
    "status" TEXT NOT NULL,
    "providerStatus" TEXT,
    "expiresAt" TIMESTAMP(3),
    "detectedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "review" TEXT,
    "failure" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "nextCheck" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "failures" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CheckoutAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckoutKey" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,

    CONSTRAINT "CheckoutKey_pkey" PRIMARY KEY ("userId","key")
);

-- CreateTable
CREATE TABLE "CheckoutEvent" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT,
    "fingerprint" TEXT,
    "kind" TEXT NOT NULL,
    "detail" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutOrder_subscriptionId_key" ON "CheckoutOrder"("subscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutOrder_fulfilledBy_key" ON "CheckoutOrder"("fulfilledBy");

-- CreateIndex
CREATE INDEX "CheckoutOrder_userId_planId_fulfilledAt_idx" ON "CheckoutOrder"("userId", "planId", "fulfilledAt");

-- CreateIndex
CREATE INDEX "CheckoutOrder_noticeStatus_idx" ON "CheckoutOrder"("noticeStatus");

-- CreateIndex
CREATE INDEX "CheckoutAttempt_orderId_createdAt_idx" ON "CheckoutAttempt"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "CheckoutAttempt_environment_provider_nextCheck_idx" ON "CheckoutAttempt"("environment", "provider", "nextCheck");

-- CreateIndex
CREATE INDEX "CheckoutAttempt_status_createdAt_idx" ON "CheckoutAttempt"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutAttempt_provider_environment_providerId_key" ON "CheckoutAttempt"("provider", "environment", "providerId");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutEvent_fingerprint_key" ON "CheckoutEvent"("fingerprint");

-- CreateIndex
CREATE INDEX "CheckoutEvent_attemptId_createdAt_idx" ON "CheckoutEvent"("attemptId", "createdAt");

-- AddForeignKey
ALTER TABLE "CheckoutOrder" ADD CONSTRAINT "CheckoutOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutOrder" ADD CONSTRAINT "CheckoutOrder_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutOrder" ADD CONSTRAINT "CheckoutOrder_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutOrder" ADD CONSTRAINT "CheckoutOrder_fulfilledBy_fkey" FOREIGN KEY ("fulfilledBy") REFERENCES "CheckoutAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutAttempt" ADD CONSTRAINT "CheckoutAttempt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CheckoutOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutKey" ADD CONSTRAINT "CheckoutKey_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "CheckoutAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutEvent" ADD CONSTRAINT "CheckoutEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "CheckoutAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CheckoutOrder" ADD CONSTRAINT "valid_quote" CHECK
 ("durationDays">0 AND "original">0 AND "discount">=0 AND "total"="original"-"discount" AND "total">0);
ALTER TABLE "CheckoutOrder" ADD CONSTRAINT "atomic_receipt" CHECK
 (num_nonnulls("fulfilledBy","subscriptionId","fulfilledAt") IN (0,3));
ALTER TABLE "CheckoutAttempt" ADD CONSTRAINT "valid_amounts" CHECK
 ("expected">0 AND "paid">=0);
CREATE UNIQUE INDEX "one_open_attempt" ON "CheckoutAttempt" ("orderId")
 WHERE "status" NOT IN ('failed','expired','refunded','finished','review');
