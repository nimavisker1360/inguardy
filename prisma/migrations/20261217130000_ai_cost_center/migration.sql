-- Extend the existing ledger. No user, plan, checkout or entitlement is rewritten.
BEGIN;
SET LOCAL lock_timeout = '8s';
ALTER TABLE "AiUsageEvent"
 ADD COLUMN provider text NOT NULL DEFAULT 'OpenAI',
 ADD COLUMN sku text,
 ADD COLUMN "operationKey" text,
 ADD COLUMN "creditCost" integer NOT NULL DEFAULT 1 CHECK ("creditCost" BETWEEN 0 AND 1000),
 ADD COLUMN "holdUsd" decimal(18,9),
 ADD COLUMN "policyRevision" integer,
 ADD COLUMN "ledgerDay" date,
 ADD COLUMN "trialId" text,
 ADD COLUMN "providerStatus" text,
 ADD COLUMN "httpStatus" integer,
 ADD COLUMN "write30" integer,
 ADD COLUMN "write12" integer,
 ADD COLUMN "reasoningTokens" integer,
 ADD COLUMN "ratedAt" timestamptz(3),
 ADD COLUMN "finishedAt" timestamptz(3);
CREATE UNIQUE INDEX ai_live_operation ON "AiUsageEvent"("userId",feature,"operationKey")
 WHERE "operationKey" IS NOT NULL AND status IN ('PENDING','SUCCESS');
CREATE INDEX ai_unfinished ON "AiUsageEvent"("createdAt") WHERE status='PENDING';
CREATE TABLE "AiCostPolicy" (
 revision serial PRIMARY KEY,
 "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 actor text NOT NULL, reason text NOT NULL,
 config jsonb NOT NULL,
 proposal jsonb NOT NULL,
 "proposalActive" boolean NOT NULL DEFAULT false CHECK (NOT "proposalActive")
);
INSERT INTO "AiCostPolicy"(actor,reason,config,proposal)
VALUES ('migration','Current allowances unchanged. Proposed daily credits require approval.',
'{"weights":{"AI Assistant":1,"Trade Review":1,"Market Zones":1,"Create with AI":1,"AI Backtest":1,"Backtest Report":1,"Trade Chat":1,"AI Coach":1,"Market Radar":1,"Discipline Coach":1,"Weekly Report":1,"AI Trading Mentor":1,"AI Monthly Report":1,"AI Personalized Plan":1,"Other":1},"expensive":["Create with AI","AI Backtest","Backtest Report","Weekly Report","AI Trading Mentor","AI Monthly Report","AI Personalized Plan"],"expensiveDaily":null,"dayUsd":null,"monthUsd":null}','{"COACH_30D":3,"COACH_90D":5,"COACH_180D":7,"COACH_365D":10,"FULL_PATH_30D":10,"FULL_PATH_90D":15,"FULL_PATH_180D":20,"FULL_PATH_365D":30}');
CREATE FUNCTION inguardy_immutable_cost_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Cost policy is append-only'; END $$;
CREATE TRIGGER preserve_cost_policy BEFORE UPDATE OR DELETE ON "AiCostPolicy" FOR EACH ROW EXECUTE FUNCTION inguardy_immutable_cost_policy();

-- Idempotent settlement. A failed application result refunds only its own reservation.
CREATE FUNCTION inguardy_release_ai() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status <> 'PENDING' AND NEW.status <> OLD.status THEN
   RAISE EXCEPTION 'AI event already settled';
 END IF;
 IF OLD.status='PENDING' AND NEW.status='FAILED' AND OLD."policyRevision" IS NOT NULL THEN
   IF OLD."trialId" IS NOT NULL THEN
    UPDATE "Subscription" SET "aiTrialUsedAt"=NULL WHERE id=OLD."trialId" AND "userId"=OLD."userId"
      AND "aiTrialUsedAt"=(OLD."createdAt" AT TIME ZONE 'UTC');
   ELSIF OLD."ledgerDay" IS NOT NULL THEN
    UPDATE "AiDailyUsage" SET used=greatest(0,used-OLD."creditCost") WHERE "userId"=OLD."userId" AND day=OLD."ledgerDay";
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ai_release AFTER UPDATE OF status ON "AiUsageEvent" FOR EACH ROW EXECUTE FUNCTION inguardy_release_ai();

-- Recover documented pre-ledger measurements for reporting only. No prompt or output data.
INSERT INTO "AiUsageEvent"(id,"userId","createdAt",feature,"planName",status,model,input,cached,output,"estimatedUsd","creditCost","providerStatus","finishedAt")
SELECT 'historical.'||j.id,j."userId",j."createdAt",
 CASE kind WHEN 'compose' THEN 'Create with AI' WHEN 'extract' THEN 'AI Backtest' ELSE 'Backtest Report' END,
 'Historical / unknown',CASE WHEN j.status='completed' THEN 'SUCCESS' ELSE 'FAILED' END,
 j.usage->>'model',(j.usage->>'input')::int,(j.usage->>'cached')::int,(j.usage->>'output')::int,
 (j.usage->>'estimatedUsd')::numeric,0,'historical',j."updatedAt"
FROM "AiBacktestJob" j
WHERE kind IN ('compose','extract','explain') AND j.status IN ('completed','failed')
 AND j.usage->>'input' ~ '^[0-9]{1,8}$' AND j.usage->>'output' ~ '^[0-9]{1,8}$'
 AND j.usage->>'cached' ~ '^[0-9]{1,8}$' AND j.usage->>'estimatedUsd' ~ '^[0-9]+([.][0-9]+)?$'
 AND j."updatedAt"<coalesce((SELECT min("createdAt") FROM "AiUsageEvent"),now());
COMMIT;

