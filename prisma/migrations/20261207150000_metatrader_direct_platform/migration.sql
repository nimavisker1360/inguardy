ALTER TYPE "TradingAccountIngestionMode" ADD VALUE 'DIRECT_MT4';
ALTER TABLE "Mt5DirectConnection"
    ADD COLUMN "platform" TEXT NOT NULL DEFAULT 'MT5'
    CHECK ("platform" IN ('MT4', 'MT5'));

CREATE UNIQUE INDEX "Mt5DirectConnection_userId_platform_server_login_key"
    ON "Mt5DirectConnection"("userId", "platform", "server", "login");
DROP INDEX "Mt5DirectConnection_userId_server_login_key";
