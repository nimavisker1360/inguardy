BEGIN;

UPDATE "Plan"
SET "priceUSDT" = 15.00,
    "description" = 'Full Pro access for 15 USD per month, paid with USDT.',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'pro-monthly';

UPDATE "Plan"
SET "priceUSDT" = 144.00,
    "description" = 'Full Pro access for 144 USD per year (12 USD/month), paid with USDT.',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'pro-yearly';

COMMIT;
