BEGIN;
-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "aiRules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "displayOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "methods" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "popular" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "syncAt" TIMESTAMP(3),
ADD COLUMN     "syncError" TEXT,
ADD COLUMN     "tier" TEXT,
ADD COLUMN     "whopProduct" TEXT,
ADD COLUMN     "whopVariant" TEXT;

-- AlterTable
ALTER TABLE "CheckoutAttempt" ADD COLUMN     "checkedAt" TIMESTAMP(3),
ADD COLUMN     "dispute" TEXT,
ADD COLUMN     "method" TEXT,
ADD COLUMN     "net" DECIMAL(18,2),
ADD COLUMN     "refunded" DECIMAL(18,2),
ADD COLUMN     "whopProduct" TEXT,
ADD COLUMN     "whopVariant" TEXT;

-- AlterTable
ALTER TABLE "CheckoutEvent" ADD COLUMN     "processedAt" TIMESTAMP(3),
ADD COLUMN     "retries" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "retryAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "BillingNotice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "mail" TEXT NOT NULL DEFAULT 'queued',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillingNotice_userId_createdAt_idx" ON "BillingNotice"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "BillingNotice_mail_dueAt_idx" ON "BillingNotice"("mail", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_whopVariant_key" ON "Plan"("whopVariant");

-- CreateIndex
CREATE INDEX "CheckoutEvent_retryAt_idx" ON "CheckoutEvent"("retryAt");

-- The existing price column stores the nominal USD quote, as for prior USD checkouts.
INSERT INTO "Plan" ("id","slug","tier","name","durationDays","priceUSDT","whopProduct","whopVariant","popular","displayOrder","aiAnalysis","advancedAnalytics","exportEnabled","syncError","updatedAt") VALUES
('whop_COACH_30D','COACH_30D','COACH','Inguardy Coach',30,49,'prod_uwT0MrzEQbKjS','plan_vLeQXC7n4oNtJ',false,1,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_COACH_90D','COACH_90D','COACH','Inguardy Coach',90,129,'prod_uwT0MrzEQbKjS','plan_5Rn5c2raPm7P3',false,1,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_COACH_180D','COACH_180D','COACH','Inguardy Coach',180,239,'prod_uwT0MrzEQbKjS','plan_MNiQlArjJV4mk',true,1,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_COACH_365D','COACH_365D','COACH','Inguardy Coach',365,419,'prod_uwT0MrzEQbKjS','plan_GqIYOiOWaWZbN',false,1,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_FULL_PATH_30D','FULL_PATH_30D','FULL_PATH','Inguardy Full Path',30,149,'prod_ySma47giDT2Sx','plan_xWj6dwgA9kLpk',false,2,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_FULL_PATH_90D','FULL_PATH_90D','FULL_PATH','Inguardy Full Path',90,399,'prod_ySma47giDT2Sx','plan_qrr9d91GgMa0U',false,2,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_FULL_PATH_180D','FULL_PATH_180D','FULL_PATH','Inguardy Full Path',180,749,'prod_ySma47giDT2Sx','plan_iSvfE6K2Z2uyX',false,2,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP),
('whop_FULL_PATH_365D','FULL_PATH_365D','FULL_PATH','Inguardy Full Path',365,1299,'prod_ySma47giDT2Sx','plan_mQNxuOW6pPiZx',false,2,TRUE,TRUE,TRUE,'Sync required',CURRENT_TIMESTAMP);
COMMIT;
