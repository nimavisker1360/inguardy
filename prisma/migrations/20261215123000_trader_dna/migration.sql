-- CreateTable
CREATE TABLE "DnaRevision" (
    "id" SERIAL NOT NULL,
    "bank" TEXT NOT NULL DEFAULT 'initial-v1',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "source" INTEGER,
    "form" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DnaRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DnaAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "revisionId" INTEGER NOT NULL,
    "algorithm" TEXT NOT NULL,
    "sample" JSONB NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "excluded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "DnaAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DnaClick" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DnaClick_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DnaRevision_bank_published_id_idx" ON "DnaRevision"("bank", "published", "id");

-- CreateIndex
CREATE INDEX "DnaAttempt_userId_kind_submittedAt_idx" ON "DnaAttempt"("userId", "kind", "submittedAt");

-- CreateIndex
CREATE INDEX "DnaAttempt_startedAt_idx" ON "DnaAttempt"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DnaClick_attemptId_slug_key" ON "DnaClick"("attemptId", "slug");

-- AddForeignKey
ALTER TABLE "DnaAttempt" ADD CONSTRAINT "DnaAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DnaAttempt" ADD CONSTRAINT "DnaAttempt_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "DnaRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DnaClick" ADD CONSTRAINT "DnaClick_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "DnaAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "DnaAttempt_open" ON "DnaAttempt" ("userId","kind") WHERE "submittedAt" IS NULL;
ALTER TABLE "DnaAttempt" ADD CHECK (("submittedAt" IS NULL) = (result IS NULL)),
 ADD CHECK (jsonb_typeof(answers)='object'),
 ADD CHECK (kind IN ('initial_assessment','supplement','monthly'));
CREATE FUNCTION dna_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Immutable assessment snapshot'; END $$;
CREATE TRIGGER dna_version BEFORE UPDATE OR DELETE ON "DnaRevision" FOR EACH ROW EXECUTE FUNCTION dna_immutable();
CREATE TRIGGER dna_final BEFORE UPDATE ON "DnaAttempt" FOR EACH ROW WHEN (OLD."submittedAt" IS NOT NULL) EXECUTE FUNCTION dna_immutable();
