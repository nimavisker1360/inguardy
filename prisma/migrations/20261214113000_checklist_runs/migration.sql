BEGIN;
SET LOCAL lock_timeout = '5s';
-- AlterTable
ALTER TABLE "ChecklistTemplate" ADD COLUMN     "libraryKey" TEXT,
ADD COLUMN     "userId" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ChecklistItem" ADD COLUMN     "allowNA" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "expectedAnswer" TEXT NOT NULL DEFAULT 'YES',
ADD COLUMN     "helpText" TEXT;

-- AlterTable
ALTER TABLE "TradeChecklistAnswer" ADD COLUMN     "expectedAnswerSnapshot" TEXT NOT NULL DEFAULT 'YES';

-- CreateTable
CREATE TABLE "ChecklistRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tradeId" TEXT,
    "accountId" TEXT,
    "playbookId" TEXT,
    "playbookName" TEXT,
    "templateName" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "timeframe" TEXT NOT NULL,
    "session" TEXT NOT NULL,
    "rules" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'DRAFT',
    "reason" TEXT,
    "completion" DOUBLE PRECISION,
    "compliance" DOUBLE PRECISION,
    "criticalFailures" INTEGER NOT NULL,
    "failures" TEXT[],
    "completed" BOOLEAN NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChecklistRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistRun_tradeId_key" ON "ChecklistRun"("tradeId");

-- CreateIndex
CREATE INDEX "ChecklistRun_userId_updatedAt_idx" ON "ChecklistRun"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "ChecklistTemplate_userId_idx" ON "ChecklistTemplate"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ChecklistTemplate_libraryKey_version_key" ON "ChecklistTemplate"("libraryKey", "version");

-- AddForeignKey
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistRun" ADD CONSTRAINT "ChecklistRun_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "Trade"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Existing unchecked boxes do not imply a negative answer.
UPDATE "ChecklistItem" SET "isRequired" = TRUE WHERE "isCritical" AND NOT "isRequired";
UPDATE "ChecklistItem" SET "allowNA" = TRUE WHERE NOT "isCritical";
-- Versioned library. New editions get new IDs to keep existing links stable.
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-general-v1','General Pre-Trade Checklist','Pre Trade','general',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-general-v1-0','library-general-v1','I have reviewed the market context.','Market Context',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-general-v1-1','library-general-v1','This setup matches my playbook.','Setup',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-general-v1-2','library-general-v1','I can identify my entry trigger.','Entry',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-general-v1-3','library-general-v1','I have defined my maximum loss.','Risk',TRUE,true,false,3,CURRENT_TIMESTAMP),
('library-general-v1-4','library-general-v1','I have checked scheduled events.','News',TRUE,false,true,4,CURRENT_TIMESTAMP),
('library-general-v1-5','library-general-v1','I can follow my plan without rushing.','Psychology',TRUE,false,true,5,CURRENT_TIMESTAMP),
('library-general-v1-6','library-general-v1','I know when to reassess this trade.','Management',TRUE,false,true,6,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-psychology-v1','Psychology Checklist','Psychology','psychology',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-psychology-v1-0','library-psychology-v1','I feel calm and focused.','Psychology',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-psychology-v1-1','library-psychology-v1','I am not revenge trading.','Psychology',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-psychology-v1-2','library-psychology-v1','I am not chasing the market.','Psychology',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-psychology-v1-3','library-psychology-v1','I can accept the planned loss.','Psychology',TRUE,false,true,3,CURRENT_TIMESTAMP),
('library-psychology-v1-4','library-psychology-v1','This trade follows my trading plan.','Psychology',TRUE,false,true,4,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-risk-v1','Risk Management Checklist','Risk Management','risk',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-risk-v1-0','library-risk-v1','I have defined my stop loss.','Risk',TRUE,true,false,0,CURRENT_TIMESTAMP),
('library-risk-v1-1','library-risk-v1','My position size matches my risk limit.','Risk',TRUE,true,false,1,CURRENT_TIMESTAMP),
('library-risk-v1-2','library-risk-v1','My planned risk/reward meets my strategy.','Risk',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-risk-v1-3','library-risk-v1','I have checked my daily loss limit.','Risk',TRUE,false,true,3,CURRENT_TIMESTAMP),
('library-risk-v1-4','library-risk-v1','I have reviewed my existing exposure.','Risk',TRUE,false,true,4,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-smc-v1','SMC Checklist','Pre Trade','smc',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-smc-v1-0','library-smc-v1','I have marked the higher timeframe structure.','Market Context',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-smc-v1-1','library-smc-v1','I have identified the liquidity area in my plan.','Market Context',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-smc-v1-2','library-smc-v1','I can describe the shift in structure.','Setup',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-smc-v1-3','library-smc-v1','I have confirmed my entry criteria.','Entry',TRUE,false,true,3,CURRENT_TIMESTAMP),
('library-smc-v1-4','library-smc-v1','I have marked where my idea becomes invalid.','Risk',TRUE,true,false,4,CURRENT_TIMESTAMP),
('library-smc-v1-5','library-smc-v1','I have recorded my exit plan.','Management',TRUE,false,true,5,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-scalping-v1','Scalping Checklist','Entry Confirmation','scalping',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-scalping-v1-0','library-scalping-v1','I have checked the current spread.','Market Context',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-scalping-v1-1','library-scalping-v1','My execution conditions match my plan.','Entry',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-scalping-v1-2','library-scalping-v1','I have checked upcoming announcements.','News',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-scalping-v1-3','library-scalping-v1','My planned loss is within my limit.','Risk',TRUE,true,false,3,CURRENT_TIMESTAMP),
('library-scalping-v1-4','library-scalping-v1','I have set a time limit for this setup.','Management',TRUE,false,true,4,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-day-v1','Day Trading Checklist','Pre Trade','day',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-day-v1-0','library-day-v1','I have marked the key levels for today.','Market Context',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-day-v1-1','library-day-v1','This setup fits my trading session.','Setup',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-day-v1-2','library-day-v1','My entry trigger is clear.','Entry',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-day-v1-3','library-day-v1','I have checked my remaining daily risk budget.','Risk',TRUE,true,false,3,CURRENT_TIMESTAMP),
('library-day-v1-4','library-day-v1','I have planned when to close for the day.','Management',TRUE,false,true,4,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-news-v1','News Trading Checklist','Pre Trade','news',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-news-v1-0','library-news-v1','I verified the release time and time zone.','News',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-news-v1-1','library-news-v1','I have checked which instruments are affected.','News',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-news-v1-2','library-news-v1','My plan accounts for execution delays.','Entry',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-news-v1-3','library-news-v1','I have allowed for slippage in my risk estimate.','Risk',TRUE,true,false,3,CURRENT_TIMESTAMP),
('library-news-v1-4','library-news-v1','I am comfortable skipping this event.','Psychology',TRUE,false,true,4,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-prop-v1','Prop Firm Checklist','Risk Management','prop',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-prop-v1-0','library-prop-v1','I checked my daily loss allowance.','Risk',TRUE,true,false,0,CURRENT_TIMESTAMP),
('library-prop-v1-1','library-prop-v1','I checked my total drawdown limit.','Risk',TRUE,true,false,1,CURRENT_TIMESTAMP),
('library-prop-v1-2','library-prop-v1','This setup follows my account’s news rules.','News',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-prop-v1-3','library-prop-v1','I checked holding restrictions.','Management',TRUE,false,true,3,CURRENT_TIMESTAMP),
('library-prop-v1-4','library-prop-v1','My combined exposure respects the account rules.','Risk',TRUE,false,true,4,CURRENT_TIMESTAMP);
INSERT INTO "ChecklistTemplate" (id,title,category,"libraryKey","updatedAt") VALUES ('library-post-v1','Post-Trade Review','Exit Review','post',CURRENT_TIMESTAMP);
INSERT INTO "ChecklistItem" (id,"checklistId",title,section,"isRequired","isCritical","allowNA","sortOrder","updatedAt") VALUES
('library-post-v1-0','library-post-v1','I recorded the actual entry and exit.','Exit',TRUE,false,true,0,CURRENT_TIMESTAMP),
('library-post-v1-1','library-post-v1','I followed my exit criteria.','Exit',TRUE,false,true,1,CURRENT_TIMESTAMP),
('library-post-v1-2','library-post-v1','I compared actual loss or gain with planned risk.','Risk',TRUE,false,true,2,CURRENT_TIMESTAMP),
('library-post-v1-3','library-post-v1','I documented my emotional state.','Psychology',TRUE,false,true,3,CURRENT_TIMESTAMP),
('library-post-v1-4','library-post-v1','I captured a lesson for my next review.','Exit',TRUE,false,true,4,CURRENT_TIMESTAMP);
COMMIT;
