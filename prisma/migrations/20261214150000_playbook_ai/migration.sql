BEGIN;
CREATE TABLE "PlaybookEdition" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "userId" TEXT NOT NULL,
 "strategyId" TEXT NOT NULL REFERENCES "PlaybookStrategy"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "version" INTEGER NOT NULL,
 "snapshot" JSONB NOT NULL,
 "blueprint" JSONB,
 "origin" TEXT UNIQUE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("strategyId", "version")
);
CREATE INDEX "PlaybookEdition_userId_createdAt_idx" ON "PlaybookEdition" ("userId", "createdAt");
CREATE TABLE "PlaybookSimulation" (
 "editionId" TEXT NOT NULL REFERENCES "PlaybookEdition"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "runId" UUID NOT NULL REFERENCES "AiBacktestJob"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "kind" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("editionId", "runId")
);
CREATE INDEX "PlaybookSimulation_runId_idx" ON "PlaybookSimulation" ("runId");
COMMIT;
