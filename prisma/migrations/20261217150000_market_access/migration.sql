-- Version the existing matrix. CheckoutOrder and Subscription bindings are immutable.
BEGIN;
SET LOCAL lock_timeout = '8s';
ALTER TABLE "AiBacktestJob" ADD COLUMN "runReservedAt" timestamptz(3);
CREATE INDEX market_runs_by_owner ON "AiBacktestJob" ("userId", (coalesce("runReservedAt", "createdAt" AT TIME ZONE 'UTC'))) WHERE kind='run';
LOCK TABLE "EntitlementRevision" IN SHARE ROW EXCLUSIVE MODE;
WITH recent AS (
 SELECT DISTINCT ON (scope) scope, revision, policy FROM "EntitlementRevision" ORDER BY scope, revision DESC
), next_policy AS (
 SELECT scope,revision,key,
 CASE WHEN key ~ '^(COACH|FULL_PATH)_(30|90|180|365)D$'
  AND value->'backtest'->>'mode'='shared' AND value->'history'->>'mode'='included'
  AND value->'runs'='{"mode":"quota","limit":20}'::jsonb
 THEN value || jsonb_build_object(
 'runs',jsonb_build_object('mode','quota','limit',CASE WHEN key LIKE 'FULL_PATH_%' THEN 50 ELSE 20 END),
 'history',jsonb_build_object('mode','quota','limit',CASE WHEN key LIKE 'FULL_PATH_%' THEN 5 ELSE 1 END),
 'backtest',jsonb_build_object('mode',CASE WHEN key LIKE 'FULL_PATH_%' THEN 'advanced' ELSE 'basic' END))
 ELSE value END AS benefit
 FROM recent CROSS JOIN LATERAL jsonb_each(policy)
)
INSERT INTO "EntitlementRevision"(scope,revision,policy,actor,reason)
SELECT scope,revision+1,jsonb_object_agg(key,benefit),'migration','Market access for new purchases. Historical availability varies by symbol and frame.'
FROM next_policy GROUP BY scope,revision;
COMMIT;
