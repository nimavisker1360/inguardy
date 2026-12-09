DO $$
BEGIN
  -- Prisma replays migrations in a shadow database without deployment history.
  IF to_regclass('_prisma_migrations') IS NULL THEN
    RETURN;
  END IF;

  -- Restore eligibility only for users skipped by the original backfill.
  UPDATE "User" AS u
  SET "accountSetupPromptHandledAt" = NULL
  FROM "_prisma_migrations" AS backfill
  WHERE backfill.migration_name = '20261129100000_add_dashboard_account_setup_prompt'
    AND backfill.rolled_back_at IS NULL
    AND u."accountSetupPromptHandledAt" BETWEEN backfill.started_at::timestamp(3) AND backfill.finished_at::timestamp(3)
    AND NOT EXISTS (
      SELECT 1 FROM "TradingAccount" AS account WHERE account."userId" = u.id
    );
END $$;
