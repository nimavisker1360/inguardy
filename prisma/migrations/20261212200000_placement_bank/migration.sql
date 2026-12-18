-- CreateTable
CREATE TABLE "AcademyPlacementRevision" (
    "id" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "action" TEXT NOT NULL,
    "source" INTEGER,
    "importHash" TEXT,
    "actor" TEXT NOT NULL,
    "changedIds" TEXT[],
    "form" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademyPlacementRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademyPlacementAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "responses" JSONB NOT NULL DEFAULT '[]',
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademyPlacementAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AcademyPlacementRevision_importHash_key" ON "AcademyPlacementRevision"("importHash");

-- CreateIndex
CREATE INDEX "AcademyPlacementRevision_locale_published_revision_idx" ON "AcademyPlacementRevision"("locale", "published", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "AcademyPlacementRevision_locale_revision_key" ON "AcademyPlacementRevision"("locale", "revision");

-- CreateIndex
CREATE INDEX "AcademyPlacementAttempt_userId_createdAt_idx" ON "AcademyPlacementAttempt"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "AcademyPlacementAttempt" ADD CONSTRAINT "AcademyPlacementAttempt_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "AcademyPlacementRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademyPlacementAttempt" ADD CONSTRAINT "AcademyPlacementAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
