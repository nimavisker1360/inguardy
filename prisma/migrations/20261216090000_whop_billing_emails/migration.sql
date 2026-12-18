BEGIN;
ALTER TABLE "CheckoutAttempt"
  ADD COLUMN "accountEmail" TEXT,
  ADD COLUMN "whopEmail" TEXT,
  ADD COLUMN "whopReceiptId" TEXT;

-- Existing attempts only have the linked account. Never infer the payer from it.
UPDATE "CheckoutAttempt" AS a SET "accountEmail" = u.email
FROM "CheckoutOrder" AS o JOIN "User" AS u ON u.id = o."userId"
WHERE a."orderId" = o.id AND a.provider = 'whop';
COMMIT;
