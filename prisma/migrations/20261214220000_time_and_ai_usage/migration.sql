-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "aiUnlimited" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "TimePreference" (
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "zone" TEXT,
    "hourCycle" TEXT NOT NULL,
    "dateFormat" TEXT NOT NULL,
    "seconds" BOOLEAN NOT NULL,

    CONSTRAINT "TimePreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AiQuotaPolicy" (
    "revision" SERIAL NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mode" TEXT NOT NULL,
    "zone" TEXT NOT NULL,

    CONSTRAINT "AiQuotaPolicy_pkey" PRIMARY KEY ("revision")
);

-- CreateTable
CREATE TABLE "AiUsageEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "feature" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "model" TEXT,
    "input" INTEGER,
    "cached" INTEGER,
    "output" INTEGER,
    "estimatedUsd" DECIMAL(18,9),

    CONSTRAINT "AiUsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiUsageEvent_userId_createdAt_idx" ON "AiUsageEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageEvent_createdAt_idx" ON "AiUsageEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "TimePreference" ADD CONSTRAINT "TimePreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageEvent" ADD CONSTRAINT "AiUsageEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
