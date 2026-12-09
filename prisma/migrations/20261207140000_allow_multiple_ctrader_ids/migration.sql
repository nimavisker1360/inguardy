ALTER TABLE "CtraderOAuthGrant" ADD COLUMN "ctidUserId" TEXT;

CREATE UNIQUE INDEX "CtraderOAuthGrant_userId_ctidUserId_key"
    ON "CtraderOAuthGrant"("userId", "ctidUserId");

DROP INDEX "CtraderOAuthGrant_userId_key";
