-- Existing sessions keep their 200-bar context so stored position indices remain valid.
ALTER TABLE "BacktestSession" ADD COLUMN "historyDays" INTEGER NOT NULL DEFAULT 0;
