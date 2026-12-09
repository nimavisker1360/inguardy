ALTER TABLE "DailyJournal"
ADD COLUMN "liquidityObservations" JSONB NOT NULL DEFAULT '[]'::jsonb;
