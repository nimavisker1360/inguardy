-- AlterTable
ALTER TABLE "AcademyLesson" ADD COLUMN     "courseId" TEXT,
ADD COLUMN     "liveVersionId" TEXT,
ADD COLUMN     "moduleNumber" INTEGER,
ADD COLUMN     "nextLessonId" TEXT,
ADD COLUMN     "production" JSONB,
ADD COLUMN     "sourceContent" JSONB,
ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourceStatus" TEXT NOT NULL DEFAULT 'UNKNOWN';

-- AlterTable
ALTER TABLE "AcademyProgress" ADD COLUMN     "access" TEXT,
ADD COLUMN     "completedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AcademyCourse" (
    "id" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "titleFa" TEXT NOT NULL,
    "policy" TEXT NOT NULL DEFAULT 'VIDEO_AND_QUIZ',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "placement" JSONB,
    "finalExam" JSONB,
    "source" JSONB,

    CONSTRAINT "AcademyCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademyEnrollment" (
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "startLessonId" TEXT NOT NULL,
    "placementScore" INTEGER NOT NULL,
    "rulesRevision" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademyEnrollment_pkey" PRIMARY KEY ("userId","courseId")
);

-- CreateTable
CREATE TABLE "AcademyFinalAttempt" (
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademyFinalAttempt_pkey" PRIMARY KEY ("userId","courseId","requestId")
);

-- CreateTable
CREATE TABLE "AcademyVideoVersion" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "uploadBytes" INTEGER NOT NULL,
    "receivedBytes" INTEGER NOT NULL DEFAULT 0,
    "state" TEXT NOT NULL DEFAULT 'UPLOADING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "claimId" TEXT,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,
    "durationMs" INTEGER,
    "hls" JSONB,
    "assets" JSONB,
    "review" JSONB,
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademyVideoVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademyPlayback" (
    "userId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "token" TEXT,
    "authSessionId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "positionMs" INTEGER NOT NULL DEFAULT 0,
    "contiguousMs" INTEGER NOT NULL DEFAULT 0,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "sampleAt" TIMESTAMP(3),
    "jitterMs" INTEGER NOT NULL DEFAULT 200,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AcademyPlayback_pkey" PRIMARY KEY ("userId","versionId")
);

-- CreateIndex
CREATE INDEX "AcademyFinalAttempt_userId_courseId_createdAt_idx" ON "AcademyFinalAttempt"("userId", "courseId", "createdAt");

-- CreateIndex
CREATE INDEX "AcademyVideoVersion_state_availableAt_idx" ON "AcademyVideoVersion"("state", "availableAt");

-- CreateIndex
CREATE INDEX "AcademyVideoVersion_lessonId_createdAt_idx" ON "AcademyVideoVersion"("lessonId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AcademyPlayback_token_key" ON "AcademyPlayback"("token");

-- CreateIndex
CREATE INDEX "AcademyLesson_courseId_position_idx" ON "AcademyLesson"("courseId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AcademyLesson_courseId_sourceId_key" ON "AcademyLesson"("courseId", "sourceId");

-- AddForeignKey
ALTER TABLE "AcademyLesson" ADD CONSTRAINT "AcademyLesson_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "AcademyCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyEnrollment" ADD CONSTRAINT "AcademyEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyEnrollment" ADD CONSTRAINT "AcademyEnrollment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "AcademyCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyFinalAttempt" ADD CONSTRAINT "AcademyFinalAttempt_userId_courseId_fkey" FOREIGN KEY ("userId", "courseId") REFERENCES "AcademyEnrollment"("userId", "courseId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyVideoVersion" ADD CONSTRAINT "AcademyVideoVersion_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "AcademyLesson"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyPlayback" ADD CONSTRAINT "AcademyPlayback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyPlayback" ADD CONSTRAINT "AcademyPlayback_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "AcademyVideoVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

