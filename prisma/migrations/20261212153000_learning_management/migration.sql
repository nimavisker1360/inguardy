-- AlterTable
ALTER TABLE "AcademyLesson" ADD COLUMN     "completion" TEXT,
ADD COLUMN     "objectives" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "quizSize" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "resources" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "retryLimit" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AcademyProgress" ADD COLUMN     "exempted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "resetAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AcademyCourse" ADD COLUMN     "access" TEXT[] DEFAULT ARRAY['ACTIVE']::TEXT[],
ADD COLUMN     "allowReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cover" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "difficulty" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "grants" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "sort" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
ADD COLUMN     "watermark" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "AcademyEnrollment" ADD COLUMN     "categories" JSONB,
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "level" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "resetAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AcademyVideoVersion" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "percent" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AcademyPlayback" ADD COLUMN     "heartbeat" TIMESTAMP(3),
ADD COLUMN     "state" TEXT NOT NULL DEFAULT 'idle';

-- CreateTable
CREATE TABLE "AcademyModule" (
    "courseId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "objectives" TEXT NOT NULL DEFAULT '',
    "difficulty" TEXT NOT NULL DEFAULT '',
    "prerequisite" INTEGER,
    "sort" INTEGER NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "exam" JSONB,

    CONSTRAINT "AcademyModule_pkey" PRIMARY KEY ("courseId","number")
);

-- CreateTable
CREATE TABLE "AcademyActivity" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lessonId" TEXT,
    "actor" TEXT,
    "event" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademyActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademyWatchDay" (
    "userId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "ms" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademyWatchDay_pkey" PRIMARY KEY ("userId","versionId","day")
);

-- CreateIndex
CREATE INDEX "AcademyModule_courseId_sort_idx" ON "AcademyModule"("courseId", "sort");

-- CreateIndex
CREATE INDEX "AcademyActivity_userId_courseId_createdAt_idx" ON "AcademyActivity"("userId", "courseId", "createdAt");

-- CreateIndex
CREATE INDEX "AcademyActivity_event_createdAt_idx" ON "AcademyActivity"("event", "createdAt");

-- CreateIndex
CREATE INDEX "AcademyWatchDay_day_idx" ON "AcademyWatchDay"("day");

-- CreateIndex
CREATE UNIQUE INDEX "AcademyCourse_slug_key" ON "AcademyCourse"("slug");

-- AddForeignKey
INSERT INTO "AcademyModule" ("courseId","number","title","sort")
SELECT DISTINCT "courseId","moduleNumber",'Module ' || "moduleNumber","moduleNumber"
FROM "AcademyLesson" WHERE "courseId" IS NOT NULL AND "moduleNumber" IS NOT NULL;
UPDATE "AcademyVideoVersion" SET active=true WHERE id IN (SELECT "liveVersionId" FROM "AcademyLesson" WHERE published);
ALTER TABLE "AcademyLesson" ADD CONSTRAINT "AcademyLesson_courseId_moduleNumber_fkey" FOREIGN KEY ("courseId", "moduleNumber") REFERENCES "AcademyModule"("courseId", "number") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AcademyModule" ADD CONSTRAINT "AcademyModule_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "AcademyCourse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyWatchDay" ADD CONSTRAINT "AcademyWatchDay_userId_versionId_fkey" FOREIGN KEY ("userId", "versionId") REFERENCES "AcademyPlayback"("userId", "versionId") ON DELETE CASCADE ON UPDATE CASCADE;
