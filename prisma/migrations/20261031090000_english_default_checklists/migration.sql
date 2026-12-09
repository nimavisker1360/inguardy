-- Canonical starter content is English. Translate only known built-in copy.
BEGIN;

CREATE TEMP TABLE "_ChecklistEnglishCopy" ("source" TEXT PRIMARY KEY, "target" TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO "_ChecklistEnglishCopy" ("source", "target") VALUES
  ('چک‌لیست قبل از معامله', 'Pre Trade Checklist'),
  ('چک‌لیست مدیریت ریسک', 'Risk Management Checklist'),
  ('چک‌لیست روانشناسی', 'Psychology Checklist'),
  ('بررسی‌های اصلی قبل از ورود به معامله', 'Core checks before entering a trade.'),
  ('بررسی حجم پوزیشن و محافظت از حساب', 'Position sizing and account protection checks.'),
  ('بررسی وضعیت ذهنی قبل و حین اجرا', 'Mental state review before and during execution.'),
  ('جهت روند مشخص است', 'Trend direction is clear'),
  ('ستاپ با استراتژی من هماهنگ است', 'Setup matches my strategy'),
  ('سطح ورود معتبر است', 'Entry level is valid'),
  ('حد ضرر مشخص است', 'Stop Loss is defined'),
  ('حد سود مشخص است', 'Take Profit is defined'),
  ('ریسک به ریوارد حداقل ۱:۲ است', 'Risk/Reward is at least 1:2'),
  ('حجم معامله درست محاسبه شده است', 'Lot size is calculated correctly'),
  ('خبر مهم نزدیک معامله وجود ندارد', 'No high-impact news nearby'),
  ('به خاطر ترس از جا ماندن وارد نمی‌شوم', 'I am not entering because of FOMO'),
  ('قبل از ورود، ریسک معامله را پذیرفته‌ام', 'I accept the risk before entering'),
  ('ریسک هر معامله داخل حد مجاز من است', 'Risk per trade is within my limit'),
  ('حد ضرر روزانه پر نشده است', 'Daily loss limit is not reached'),
  ('اهرم بیش از حد استفاده نشده است', 'No over-leveraging'),
  ('حد ضرر قبل از ورود ثبت شده است', 'Stop Loss is placed before entry'),
  ('معامله خلاف پلن من نیست', 'Trade does not violate my plan'),
  ('آرام هستم', 'I feel calm'),
  ('در حال معامله انتقامی نیستم', 'I am not revenge trading'),
  ('بازار را تعقیب نمی‌کنم', 'I am not chasing the market'),
  ('می‌توانم ضرر این معامله را بپذیرم', 'I can accept a loss'),
  ('این معامله مطابق پلن من است', 'This trade follows my plan');

UPDATE "ChecklistTemplate" AS t
SET "title" = copy."target", "updatedAt" = CURRENT_TIMESTAMP
FROM "_ChecklistEnglishCopy" AS copy
WHERE t."title" = copy."source"
  AND ((t."category" = 'Pre Trade' AND copy."target" = 'Pre Trade Checklist')
    OR (t."category" = 'Risk Management' AND copy."target" = 'Risk Management Checklist')
    OR (t."category" = 'Psychology' AND copy."target" = 'Psychology Checklist'));

UPDATE "ChecklistTemplate" AS t
SET "description" = copy."target", "updatedAt" = CURRENT_TIMESTAMP
FROM "_ChecklistEnglishCopy" AS copy
WHERE t."description" = copy."source" AND ((t."category" = 'Pre Trade' AND t."title" = 'Pre Trade Checklist')
    OR (t."category" = 'Risk Management' AND t."title" = 'Risk Management Checklist')
    OR (t."category" = 'Psychology' AND t."title" = 'Psychology Checklist'));

UPDATE "ChecklistItem" AS item
SET "title" = copy."target", "updatedAt" = CURRENT_TIMESTAMP
FROM "_ChecklistEnglishCopy" AS copy, "ChecklistTemplate" AS t
WHERE item."checklistId" = t."id" AND item."title" = copy."source"
  AND ((t."category" = 'Pre Trade' AND t."title" = 'Pre Trade Checklist')
    OR (t."category" = 'Risk Management' AND t."title" = 'Risk Management Checklist')
    OR (t."category" = 'Psychology' AND t."title" = 'Psychology Checklist'));

-- Preserve saved answers and progress while translating built-in snapshots.
UPDATE "TradeChecklist" AS t
SET "titleSnapshot" = copy."target"
FROM "_ChecklistEnglishCopy" AS copy
WHERE t."titleSnapshot" = copy."source"
  AND ((t."categorySnapshot" = 'Pre Trade' AND copy."target" = 'Pre Trade Checklist')
    OR (t."categorySnapshot" = 'Risk Management' AND copy."target" = 'Risk Management Checklist')
    OR (t."categorySnapshot" = 'Psychology' AND copy."target" = 'Psychology Checklist'));

UPDATE "TradeChecklistAnswer" AS answer
SET "titleSnapshot" = copy."target"
FROM "_ChecklistEnglishCopy" AS copy, "TradeChecklist" AS t
WHERE answer."tradeChecklistId" = t."id" AND answer."titleSnapshot" = copy."source"
  AND ((t."categorySnapshot" = 'Pre Trade' AND t."titleSnapshot" = 'Pre Trade Checklist')
    OR (t."categorySnapshot" = 'Risk Management' AND t."titleSnapshot" = 'Risk Management Checklist')
    OR (t."categorySnapshot" = 'Psychology' AND t."titleSnapshot" = 'Psychology Checklist'));

-- Use Psychology if there is no active default; preserve existing user choices.
UPDATE "ChecklistTemplate"
SET "isDefault" = true, "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = (
  SELECT "id" FROM "ChecklistTemplate"
  WHERE "category" = 'Psychology' AND "title" = 'Psychology Checklist' AND "isActive" = true
    AND NOT EXISTS (SELECT 1 FROM "ChecklistTemplate" WHERE "isDefault" = true AND "isActive" = true)
  ORDER BY "createdAt", "id"
  LIMIT 1
);

COMMIT;
