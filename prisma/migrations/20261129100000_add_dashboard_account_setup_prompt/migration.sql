BEGIN;

ALTER TABLE "User" ADD COLUMN "accountSetupPromptHandledAt" TIMESTAMP(3);

UPDATE "User" SET "accountSetupPromptHandledAt" = CURRENT_TIMESTAMP;

COMMIT;
