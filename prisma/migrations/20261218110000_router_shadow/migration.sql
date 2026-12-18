-- No user, operation, subscription, event or provider identifiers.
CREATE TABLE "AiRouterShadow" (
  "recordedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  report jsonb NOT NULL
);
CREATE INDEX "AiRouterShadow_recordedAt_idx" ON "AiRouterShadow" ("recordedAt");
