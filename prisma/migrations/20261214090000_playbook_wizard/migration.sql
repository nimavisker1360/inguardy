-- AlterTable
ALTER TABLE "PlaybookStrategy" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "isDraft" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "maxDailyRisk" DOUBLE PRECISION,
ADD COLUMN     "maxOpenPositions" INTEGER,
ADD COLUMN     "maxTradesPerDay" INTEGER,
ADD COLUMN     "tradingStyle" TEXT;

-- AlterTable
ALTER TABLE "PlaybookRule" ADD COLUMN     "descriptionTemplate" TEXT,
ADD COLUMN     "titleTemplate" TEXT;
