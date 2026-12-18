-- Only use on a maintenance connection after stopping writers and backing up.
BEGIN;

LOCK TABLE "AcademyLesson", "AcademyProgress", "AcademyCourse", "AcademyEnrollment",
  "AcademyFinalAttempt", "AcademyVideoVersion", "AcademyPlayback" IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AcademyCourse")
     OR EXISTS (SELECT 1 FROM "AcademyLesson" WHERE "courseId" IS NOT NULL OR "liveVersionId" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "AcademyProgress" WHERE "access" IS NOT NULL OR "completedAt" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "AcademyEnrollment")
     OR EXISTS (SELECT 1 FROM "AcademyFinalAttempt")
     OR EXISTS (SELECT 1 FROM "AcademyVideoVersion")
     OR EXISTS (SELECT 1 FROM "AcademyPlayback") THEN
    RAISE EXCEPTION 'Managed Academy contains data. Archive or restore a verified pre-migration backup first.';
  END IF;
END;
$$;

DROP TABLE "AcademyPlayback";
DROP TABLE "AcademyVideoVersion";
DROP TABLE "AcademyFinalAttempt";
DROP TABLE "AcademyEnrollment";
ALTER TABLE "AcademyLesson"
  DROP COLUMN "courseId",
  DROP COLUMN "liveVersionId",
  DROP COLUMN "moduleNumber",
  DROP COLUMN "nextLessonId",
  DROP COLUMN "production",
  DROP COLUMN "sourceContent",
  DROP COLUMN "sourceId",
  DROP COLUMN "sourceStatus";
ALTER TABLE "AcademyProgress" DROP COLUMN "access", DROP COLUMN "completedAt";
DROP TABLE "AcademyCourse";

COMMIT;

