-- AlterTable
ALTER TABLE "TradeChecklistAnswer" ADD COLUMN     "recordedAnswer" TEXT;

-- CreateTable
CREATE TABLE "DisciplinePolicy" (
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "settings" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisciplinePolicy_pkey" PRIMARY KEY ("userId","version")
);

-- CreateTable
CREATE TABLE "DisciplineReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisciplineReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DisciplineReport_userId_createdAt_idx" ON "DisciplineReport"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "DisciplinePolicy" ADD CONSTRAINT "DisciplinePolicy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisciplineReport" ADD CONSTRAINT "DisciplineReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
