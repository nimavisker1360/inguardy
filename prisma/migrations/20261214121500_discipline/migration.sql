BEGIN;
SET LOCAL lock_timeout='5s';
-- AlterTable
ALTER TABLE "Trade" ADD COLUMN     "journalRequestId" TEXT,
ADD COLUMN     "timeframe" TEXT;

-- AlterTable
ALTER TABLE "ChecklistRun" ADD COLUMN     "checkedAt" TIMESTAMP(3),
ADD COLUMN     "checklistSnapshot" JSONB,
ADD COLUMN     "entryAt" TIMESTAMP(3),
ADD COLUMN     "reviewType" TEXT,
ADD COLUMN     "strategySnapshot" JSONB,
ADD COLUMN     "strategyVersion" INTEGER;

-- AlterTable
ALTER TABLE "PlaybookStrategy" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "PlaybookChecklistLink" ADD COLUMN     "isDefault" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'BEFORE';

-- AlterTable
ALTER TABLE "TradeStrategyReview" ADD COLUMN     "strategySnapshot" JSONB,
ADD COLUMN     "strategyVersion" INTEGER;

-- AlterTable
ALTER TABLE "TradeChecklist" ADD COLUMN     "fromDefault" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "stage" TEXT,
ADD COLUMN     "templateVersion" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Trade_userId_journalRequestId_key" ON "Trade"("userId", "journalRequestId");

-- CreateIndex
CREATE INDEX "ChecklistRun_userId_outcome_symbol_direction_idx" ON "ChecklistRun"("userId", "outcome", "symbol", "direction");

ALTER TABLE "PlaybookChecklistLink" ADD CONSTRAINT "link_stage_allowed" CHECK (stage IN ('BEFORE','DURING','AFTER'));
WITH ranks AS (
 SELECT id, row_number() over (partition by "strategyId" order by "createdAt", id)-1 AS pos
 FROM "PlaybookChecklistLink"
)
UPDATE "PlaybookChecklistLink" l SET "sortOrder"=r.pos, "isDefault"=r.pos=0 FROM ranks r WHERE r.id=l.id;

-- Existing saved, unlinked checks have an unambiguous final save time.
UPDATE "ChecklistRun" SET "checkedAt"="updatedAt" WHERE outcome='SAVED' AND completed AND "tradeId" IS NULL;
UPDATE "ChecklistRun" r SET "entryAt"=t."openedAt", "reviewType"='UNKNOWN'
FROM "Trade" t WHERE t.id=r."tradeId" AND r."userId"=t."userId";

-- Broker corrections to entry time must also reclassify linked checks.
CREATE FUNCTION sync_check_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE "ChecklistRun" SET "entryAt"=NEW."openedAt",
 "reviewType"=CASE WHEN NEW."openedAt" IS NULL OR "checkedAt" IS NULL THEN 'UNKNOWN'
 WHEN "checkedAt" <= NEW."openedAt" THEN 'PRE_TRADE' ELSE 'RETROSPECTIVE' END
 WHERE "tradeId"=NEW.id AND "userId"=NEW."userId";
 RETURN NEW;
END $$;
CREATE TRIGGER sync_check_entry_update AFTER UPDATE OF "openedAt" ON "Trade"
FOR EACH ROW WHEN (OLD."openedAt" IS DISTINCT FROM NEW."openedAt") EXECUTE FUNCTION sync_check_entry();
COMMIT;
