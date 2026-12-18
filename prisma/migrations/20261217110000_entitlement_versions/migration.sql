-- Additive. No update to Plan, Subscription or the financial ledgers.
BEGIN;
SET LOCAL lock_timeout = '8s';
CREATE TABLE "EntitlementRevision" (
 "scope" text NOT NULL CHECK ("scope" IN ('sandbox','production')),
 "revision" integer NOT NULL CHECK ("revision">=0),
 "policy" jsonb NOT NULL,
 "actor" text NOT NULL,
 "reason" text NOT NULL,
 "restoredFrom" integer,
 "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY ("scope","revision")
);
CREATE TABLE "EntitlementSnapshot" (
 "kind" text NOT NULL CHECK ("kind" IN ('subscription','order')),
 "subject" text NOT NULL,
 "scope" text NOT NULL DEFAULT 'production' CHECK ("scope"='production'),
 "revision" integer NOT NULL,
 "planId" text NOT NULL,
 "slug" text NOT NULL,
 "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY ("kind","subject"),
 FOREIGN KEY ("scope","revision") REFERENCES "EntitlementRevision"("scope","revision")
);
-- v0 preserves the previous offer. v1 applies only to purchases after cutover.
WITH defaults AS (
 SELECT '{"dna":{"mode":"included"},"profile":{"mode":"included"},"recommendations":{"mode":"included"},"followUp":{"mode":"disabled"},"journal":{"mode":"disabled"},"trades":{"mode":"disabled"},"sync":{"mode":"disabled"},"daily":{"mode":"disabled"},"images":{"mode":"disabled"},"playbooks":{"mode":"disabled"},"checklists":{"mode":"disabled"},"risk":{"mode":"disabled"},"tilt":{"mode":"disabled"},"prop":{"mode":"disabled"},"challenges":{"mode":"disabled"},"leaderboard":{"mode":"disabled"},"replay":{"mode":"disabled"},"history":{"mode":"disabled"},"radar":{"mode":"limited"},"analytics":{"mode":"disabled"},"export":{"mode":"disabled"},"credits":{"mode":"disabled"},"assistant":{"mode":"disabled"},"coach":{"mode":"disabled"},"review":{"mode":"disabled"},"chat":{"mode":"disabled"},"strategy":{"mode":"disabled"},"weekly":{"mode":"disabled"},"behavior":{"mode":"disabled"},"scan":{"mode":"disabled"},"zones":{"mode":"disabled"},"backtest":{"mode":"disabled"},"explain":{"mode":"disabled"},"runs":{"mode":"disabled"},"parallel":{"mode":"disabled"},"drafts":{"mode":"disabled"},"monthly":{"mode":"disabled"},"mentor":{"mode":"disabled"},"optimizer":{"mode":"disabled"},"improvement":{"mode":"disabled"},"foundations":{"mode":"disabled"},"technical":{"mode":"disabled"},"modules":{"mode":"disabled"},"foundationQuiz":{"mode":"disabled"},"technicalQuiz":{"mode":"disabled"},"path":{"mode":"disabled"},"certificate":{"mode":"disabled"},"placement":{"mode":"included"}}'::jsonb AS free,
 '{"dna":{"mode":"included"},"profile":{"mode":"included"},"recommendations":{"mode":"included"},"followUp":{"mode":"included"},"journal":{"mode":"unlimited"},"trades":{"mode":"included"},"sync":{"mode":"included"},"daily":{"mode":"included"},"images":{"mode":"included"},"playbooks":{"mode":"unlimited"},"checklists":{"mode":"unlimited"},"risk":{"mode":"included"},"tilt":{"mode":"included"},"prop":{"mode":"included"},"challenges":{"mode":"included"},"leaderboard":{"mode":"included"},"replay":{"mode":"included"},"history":{"mode":"included"},"radar":{"mode":"basic"},"analytics":{"mode":"included"},"export":{"mode":"included"},"credits":{"mode":"quota","limit":3},"assistant":{"mode":"shared"},"coach":{"mode":"shared"},"review":{"mode":"shared"},"chat":{"mode":"shared"},"strategy":{"mode":"limited"},"weekly":{"mode":"basic"},"behavior":{"mode":"basic"},"scan":{"mode":"shared"},"zones":{"mode":"shared"},"backtest":{"mode":"shared"},"explain":{"mode":"shared"},"runs":{"mode":"quota","limit":20},"parallel":{"mode":"quota","limit":3},"drafts":{"mode":"quota","limit":5},"monthly":{"mode":"disabled"},"mentor":{"mode":"disabled"},"optimizer":{"mode":"disabled"},"improvement":{"mode":"disabled"},"foundations":{"mode":"included"},"technical":{"mode":"disabled"},"modules":{"mode":"disabled"},"foundationQuiz":{"mode":"included"},"technicalQuiz":{"mode":"disabled"},"path":{"mode":"disabled"},"certificate":{"mode":"disabled"},"placement":{"mode":"included"}}'::jsonb AS coach,
 '{"dna":{"mode":"included"},"profile":{"mode":"included"},"recommendations":{"mode":"included"},"followUp":{"mode":"included"},"journal":{"mode":"unlimited"},"trades":{"mode":"included"},"sync":{"mode":"included"},"daily":{"mode":"included"},"images":{"mode":"included"},"playbooks":{"mode":"unlimited"},"checklists":{"mode":"unlimited"},"risk":{"mode":"included"},"tilt":{"mode":"included"},"prop":{"mode":"included"},"challenges":{"mode":"included"},"leaderboard":{"mode":"included"},"replay":{"mode":"included"},"history":{"mode":"included"},"radar":{"mode":"advanced"},"analytics":{"mode":"included"},"export":{"mode":"included"},"credits":{"mode":"quota","limit":3},"assistant":{"mode":"shared"},"coach":{"mode":"shared"},"review":{"mode":"shared"},"chat":{"mode":"shared"},"strategy":{"mode":"advanced"},"weekly":{"mode":"advanced"},"behavior":{"mode":"advanced"},"scan":{"mode":"shared"},"zones":{"mode":"shared"},"backtest":{"mode":"shared"},"explain":{"mode":"shared"},"runs":{"mode":"quota","limit":20},"parallel":{"mode":"quota","limit":3},"drafts":{"mode":"quota","limit":5},"monthly":{"mode":"disabled"},"mentor":{"mode":"disabled"},"optimizer":{"mode":"disabled"},"improvement":{"mode":"disabled"},"foundations":{"mode":"included"},"technical":{"mode":"disabled"},"modules":{"mode":"disabled"},"foundationQuiz":{"mode":"included"},"technicalQuiz":{"mode":"disabled"},"path":{"mode":"included"},"certificate":{"mode":"disabled"},"placement":{"mode":"included"}}'::jsonb AS previous,
 '{"dna":{"mode":"included"},"profile":{"mode":"included"},"recommendations":{"mode":"included"},"followUp":{"mode":"included"},"journal":{"mode":"unlimited"},"trades":{"mode":"included"},"sync":{"mode":"included"},"daily":{"mode":"included"},"images":{"mode":"included"},"playbooks":{"mode":"unlimited"},"checklists":{"mode":"unlimited"},"risk":{"mode":"included"},"tilt":{"mode":"included"},"prop":{"mode":"included"},"challenges":{"mode":"included"},"leaderboard":{"mode":"included"},"replay":{"mode":"included"},"history":{"mode":"included"},"radar":{"mode":"advanced"},"analytics":{"mode":"included"},"export":{"mode":"included"},"credits":{"mode":"quota","limit":3},"assistant":{"mode":"shared"},"coach":{"mode":"shared"},"review":{"mode":"shared"},"chat":{"mode":"shared"},"strategy":{"mode":"advanced"},"weekly":{"mode":"advanced"},"behavior":{"mode":"advanced"},"scan":{"mode":"shared"},"zones":{"mode":"shared"},"backtest":{"mode":"shared"},"explain":{"mode":"shared"},"runs":{"mode":"quota","limit":20},"parallel":{"mode":"quota","limit":3},"drafts":{"mode":"quota","limit":5},"monthly":{"mode":"disabled"},"mentor":{"mode":"disabled"},"optimizer":{"mode":"disabled"},"improvement":{"mode":"disabled"},"foundations":{"mode":"included"},"technical":{"mode":"included"},"modules":{"mode":"included"},"foundationQuiz":{"mode":"included"},"technicalQuiz":{"mode":"included"},"path":{"mode":"included"},"certificate":{"mode":"included"},"placement":{"mode":"included"}}'::jsonb AS fullpath
), seed AS (
 SELECT rev, tier || '_' || days || 'D' AS slug,
 (CASE WHEN tier='FULL_PATH' THEN fullpath WHEN rev=0 THEN previous ELSE coach END)
 || jsonb_build_object('credits',jsonb_build_object('mode','quota','limit',CASE WHEN days=365 THEN 10 ELSE 3 END)) AS rules
 FROM defaults CROSS JOIN unnest(ARRAY[0,1]) rev CROSS JOIN unnest(ARRAY['COACH','FULL_PATH']) tier CROSS JOIN unnest(ARRAY[30,90,180,365]) days
 UNION ALL SELECT rev,'FREE',free FROM defaults CROSS JOIN unnest(ARRAY[0,1]) rev
)
INSERT INTO "EntitlementRevision"("scope","revision","policy","actor","reason")
SELECT env,rev,jsonb_object_agg(slug,rules),'migration',CASE WHEN rev=0 THEN 'Protected original terms' ELSE 'Initial feature matrix' END
FROM seed CROSS JOIN unnest(ARRAY['sandbox','production']) env GROUP BY env,rev;

CREATE FUNCTION inguardy_freeze_rights() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rev int; code text;
BEGIN
 SELECT slug INTO STRICT code FROM "Plan" WHERE id=NEW."planId";
 SELECT max(revision) INTO rev FROM "EntitlementRevision" WHERE scope='production';
 INSERT INTO "EntitlementSnapshot"(kind,subject,revision,"planId",slug)
 VALUES (TG_ARGV[0], NEW.id, CASE WHEN code LIKE 'COACH_%' OR code LIKE 'FULL_PATH_%' THEN rev ELSE 0 END,NEW."planId",code);
 RETURN NEW;
END $$;
-- Lock before the backfill to avoid a checkout between the scan and trigger creation.
LOCK TABLE "CheckoutOrder","Subscription" IN SHARE ROW EXCLUSIVE MODE;
CREATE TRIGGER freeze_order AFTER INSERT ON "CheckoutOrder" FOR EACH ROW EXECUTE FUNCTION inguardy_freeze_rights('order');
CREATE TRIGGER freeze_subscription AFTER INSERT ON "Subscription" FOR EACH ROW EXECUTE FUNCTION inguardy_freeze_rights('subscription');
INSERT INTO "EntitlementSnapshot"(kind,subject,revision,"planId",slug)
SELECT 'order',o.id,0,p.id,p.slug FROM "CheckoutOrder" o JOIN "Plan" p ON o."planId"=p.id
UNION ALL SELECT 'subscription',s.id,0,p.id,p.slug FROM "Subscription" s JOIN "Plan" p ON s."planId"=p.id;
CREATE FUNCTION inguardy_immutable_rights() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Entitlement history is append-only'; END $$;
CREATE TRIGGER preserve_versions BEFORE UPDATE OR DELETE ON "EntitlementRevision" FOR EACH ROW EXECUTE FUNCTION inguardy_immutable_rights();
CREATE TRIGGER preserve_snapshots BEFORE UPDATE OR DELETE ON "EntitlementSnapshot" FOR EACH ROW EXECUTE FUNCTION inguardy_immutable_rights();
COMMIT;

