ALTER TABLE "TradeScreenshot" ADD COLUMN notes TEXT;
CREATE TABLE "PrivateChart" (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  bytes BYTEA NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 8388608),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PrivateChart_userId_createdAt_idx" ON "PrivateChart"("userId","createdAt");
CREATE TABLE "PreTradeDraft" (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "tradeId" TEXT REFERENCES "Trade"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "chartId" TEXT REFERENCES "PrivateChart"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  setup JSONB NOT NULL, metrics JSONB NOT NULL, coaching JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PreTradeDraft_userId_createdAt_idx" ON "PreTradeDraft"("userId","createdAt");
CREATE INDEX "PreTradeDraft_tradeId_idx" ON "PreTradeDraft"("tradeId");
-- Remove private bytes also on broker replacement and cascading trade deletion.
CREATE FUNCTION release_trade_chart() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.url LIKE '/api/journal/charts/%' AND (TG_OP = 'DELETE' OR NEW.url <> OLD.url) THEN
    DELETE FROM "PrivateChart" c WHERE c."userId"=OLD."userId"
      AND OLD.url='/api/journal/charts/'||c.id
      AND NOT EXISTS (SELECT FROM "TradeScreenshot" WHERE url=OLD.url AND "userId"=OLD."userId");
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER release_trade_chart AFTER DELETE OR UPDATE OF url ON "TradeScreenshot"
FOR EACH ROW EXECUTE FUNCTION release_trade_chart();
