BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE "VerifiedChallengeEntry" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "accountId" TEXT NOT NULL UNIQUE REFERENCES "TradingAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "week" DATE NOT NULL,
  "alias" TEXT NOT NULL UNIQUE
);
CREATE INDEX "VerifiedChallengeEntry_week_idx" ON "VerifiedChallengeEntry"("week");
COMMIT;
