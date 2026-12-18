BEGIN;
SET LOCAL lock_timeout='8s';
CREATE TABLE "GrowthPlan" (
 id text PRIMARY KEY,
 "userId" text NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
 scope text NOT NULL CHECK(scope IN ('production','sandbox')),
 "startedAt" timestamptz(3) NOT NULL DEFAULT now(),
 "archivedAt" timestamptz(3),
 version integer NOT NULL DEFAULT 1,
 paused boolean NOT NULL DEFAULT false,
 reminder text NOT NULL CHECK(reminder IN ('off','daily','weekly')),
 focus text NOT NULL,
 baseline jsonb NOT NULL,
 schedule jsonb NOT NULL CHECK(jsonb_array_length(schedule)=30),
 entries jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_array_length(entries)<=30)
);
CREATE UNIQUE INDEX growth_current ON "GrowthPlan"("userId",scope) WHERE "archivedAt" IS NULL;
CREATE INDEX growth_history ON "GrowthPlan"("userId",scope,"startedAt");
LOCK TABLE "EntitlementRevision" IN SHARE ROW EXCLUSIVE MODE;
WITH last AS (SELECT DISTINCT ON(scope) * FROM "EntitlementRevision" ORDER BY scope,revision DESC)
INSERT INTO "EntitlementRevision"(scope,revision,policy,actor,reason)
SELECT scope,revision+1,jsonb_object_agg(key,CASE WHEN key ~ '^FULL_PATH_(30|90|180|365)D$'
 THEN jsonb_set(value,'{improvement}','{"mode":"included"}') ELSE value END),
 'migration','Full Path growth plan release'
FROM last CROSS JOIN LATERAL jsonb_each(policy) GROUP BY scope,revision;
COMMIT;
