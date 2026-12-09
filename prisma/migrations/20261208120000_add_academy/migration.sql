CREATE TABLE "AcademyLesson" (
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL CHECK ("position" > 0),
    "published" BOOLEAN NOT NULL DEFAULT false,
    "titleEn" TEXT NOT NULL,
    "titleFa" TEXT NOT NULL,
    "descriptionEn" TEXT NOT NULL DEFAULT '',
    "descriptionFa" TEXT NOT NULL DEFAULT '',
    "videoKey" TEXT,
    "coverKey" TEXT,
    "captionsEnKey" TEXT,
    "captionsFaKey" TEXT,
    "durationMs" INTEGER CHECK ("durationMs" > 0),
    "watchPercent" INTEGER NOT NULL DEFAULT 90 CHECK ("watchPercent" BETWEEN 1 AND 100),
    "passPercent" INTEGER NOT NULL DEFAULT 80 CHECK ("passPercent" BETWEEN 1 AND 100),
    "questions" JSONB NOT NULL DEFAULT '[]',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AcademyLesson_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AcademyLesson_position_key" ON "AcademyLesson"("position");

CREATE TABLE "AcademyProgress" (
    "userId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "mediaVersion" TEXT,
    "ranges" JSONB NOT NULL DEFAULT '[]',
    "resumeMs" INTEGER NOT NULL DEFAULT 0,
    "ended" BOOLEAN NOT NULL DEFAULT false,
    "passedAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastScore" INTEGER,
    "lastAttemptPassed" BOOLEAN,
    "playbackId" TEXT,
    "playbackSequence" INTEGER NOT NULL DEFAULT 0,
    "playbackPosition" INTEGER NOT NULL DEFAULT 0,
    "playbackAt" TIMESTAMP(3),
    "playbackCreditMs" INTEGER NOT NULL DEFAULT 700,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AcademyProgress_pkey" PRIMARY KEY ("userId", "lessonId"),
    CONSTRAINT "AcademyProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AcademyProgress_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "AcademyLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AcademyProgress_lessonId_idx" ON "AcademyProgress"("lessonId");

CREATE TABLE "AcademyAttempt" (
    "userId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "lessonRevision" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "score" INTEGER NOT NULL CHECK ("score" BETWEEN 0 AND 100),
    "passed" BOOLEAN NOT NULL,
    "feedback" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AcademyAttempt_pkey" PRIMARY KEY ("userId", "lessonId", "requestId"),
    CONSTRAINT "AcademyAttempt_userId_lessonId_fkey" FOREIGN KEY ("userId", "lessonId") REFERENCES "AcademyProgress"("userId", "lessonId") ON DELETE CASCADE ON UPDATE CASCADE
);
