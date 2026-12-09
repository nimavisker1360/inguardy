-- The subscription models predate the repository's migration history. They
-- existed in the original database, but fresh/provisioned databases never
-- received them. Keep this migration idempotent so it is also safe for those
-- original databases.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentStatus') THEN
    CREATE TYPE "PaymentStatus" AS ENUM (
      'PENDING',
      'WAITING_TXID',
      'UNDER_REVIEW',
      'CONFIRMED',
      'REJECTED',
      'EXPIRED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SubscriptionStatus') THEN
    CREATE TYPE "SubscriptionStatus" AS ENUM (
      'ACTIVE',
      'EXPIRED',
      'CANCELED',
      'TRIAL',
      'FREE',
      'MANUAL'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentNetwork') THEN
    CREATE TYPE "PaymentNetwork" AS ENUM ('TRC20', 'ERC20', 'BEP20');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "Plan" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "priceUSDT" DECIMAL(18,2) NOT NULL,
  "durationDays" INTEGER NOT NULL,
  "maxTrades" INTEGER,
  "maxScreenshots" INTEGER,
  "maxPlaybooks" INTEGER,
  "maxChecklists" INTEGER,
  "aiAnalysis" BOOLEAN NOT NULL DEFAULT false,
  "advancedAnalytics" BOOLEAN NOT NULL DEFAULT false,
  "exportEnabled" BOOLEAN NOT NULL DEFAULT false,
  "isTrial" BOOLEAN NOT NULL DEFAULT false,
  "isFree" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Payment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USDT',
  "network" "PaymentNetwork" NOT NULL DEFAULT 'TRC20',
  "walletAddress" TEXT NOT NULL,
  "txid" TEXT,
  "status" "PaymentStatus" NOT NULL DEFAULT 'WAITING_TXID',
  "adminNote" TEXT,
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submittedAt" TIMESTAMP(3),
  "confirmedAt" TIMESTAMP(3),
  "rejectedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Subscription" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "paymentId" TEXT,
  "status" "SubscriptionStatus" NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "canceledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdminNote" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "adminId" TEXT,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "JournalConnection" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "tokenPreview" TEXT NOT NULL,
  "name" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "JournalConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Plan_slug_key" ON "Plan"("slug");
CREATE INDEX IF NOT EXISTS "Plan_isActive_idx" ON "Plan"("isActive");
CREATE INDEX IF NOT EXISTS "Plan_priceUSDT_idx" ON "Plan"("priceUSDT");

CREATE UNIQUE INDEX IF NOT EXISTS "Payment_txid_key" ON "Payment"("txid");
CREATE INDEX IF NOT EXISTS "Payment_userId_idx" ON "Payment"("userId");
CREATE INDEX IF NOT EXISTS "Payment_planId_idx" ON "Payment"("planId");
CREATE INDEX IF NOT EXISTS "Payment_status_idx" ON "Payment"("status");
CREATE INDEX IF NOT EXISTS "Payment_createdAt_idx" ON "Payment"("createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "Subscription_paymentId_key" ON "Subscription"("paymentId");
CREATE INDEX IF NOT EXISTS "Subscription_userId_idx" ON "Subscription"("userId");
CREATE INDEX IF NOT EXISTS "Subscription_planId_idx" ON "Subscription"("planId");
CREATE INDEX IF NOT EXISTS "Subscription_status_idx" ON "Subscription"("status");
CREATE INDEX IF NOT EXISTS "Subscription_expiresAt_idx" ON "Subscription"("expiresAt");

CREATE INDEX IF NOT EXISTS "AdminNote_userId_idx" ON "AdminNote"("userId");
CREATE INDEX IF NOT EXISTS "AdminNote_adminId_idx" ON "AdminNote"("adminId");

CREATE UNIQUE INDEX IF NOT EXISTS "JournalConnection_tokenHash_key" ON "JournalConnection"("tokenHash");
CREATE INDEX IF NOT EXISTS "JournalConnection_userId_idx" ON "JournalConnection"("userId");
CREATE INDEX IF NOT EXISTS "JournalConnection_isActive_idx" ON "JournalConnection"("isActive");
CREATE INDEX IF NOT EXISTS "JournalConnection_connectedAt_idx" ON "JournalConnection"("connectedAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Payment_userId_fkey') THEN
    ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Payment_planId_fkey') THEN
    ALTER TABLE "Payment" ADD CONSTRAINT "Payment_planId_fkey"
      FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Subscription_userId_fkey') THEN
    ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Subscription_planId_fkey') THEN
    ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey"
      FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Subscription_paymentId_fkey') THEN
    ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_paymentId_fkey"
      FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdminNote_userId_fkey') THEN
    ALTER TABLE "AdminNote" ADD CONSTRAINT "AdminNote_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AdminNote_adminId_fkey') THEN
    ALTER TABLE "AdminNote" ADD CONSTRAINT "AdminNote_adminId_fkey"
      FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JournalConnection_userId_fkey') THEN
    ALTER TABLE "JournalConnection" ADD CONSTRAINT "JournalConnection_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
